'use strict';

const { transaction } = require('./password-recovery');
const { cancelarEventos } = require('./email-outbox');
const { isDni, isEmail, isSupply, normalizeEmail } = require('./supply-ownership');

const path = '/api/admin/padron';
const fields = { titular: 150, distrito: 100, zona: 150 };
const publicColumns = `p.numero_suministro,p.titular,p.distrito,p.zona,p.habilitado,p.sintetico,
    p.contacto_autorizado IS NOT NULL AS tiene_contacto_autorizado,'••••••••' AS dni_mascarado,
    p.correo_autogestionado,s.id_usuario IS NOT NULL AS registrado,u.activo AS cuenta_activa,
    u.correo AS correo_cuenta,p.consumo_referencial_m3,p.facturacion_referencial`;

function changesFrom(body, required) {
    const data = {};
    for (const [field, max] of Object.entries(fields)) {
        if (!required && !Object.hasOwn(body, field)) continue;
        const value = typeof body[field] === 'string' ? body[field].trim() : '';
        if (!value || value.length > max || /[\p{Cc}]/u.test(value)) return null;
        data[field] = value;
    }
    if (required || Object.hasOwn(body, 'dni')) {
        if (!isDni(body.dni)) return null;
        data.dni = body.dni;
    }
    if (Object.hasOwn(body, 'contacto_autorizado')) {
        const value = normalizeEmail(body.contacto_autorizado);
        if (body.contacto_autorizado !== null && !isEmail(value)) return null;
        data.contacto_autorizado = value || null;
    }
    for (const field of ['habilitado', 'correo_autogestionado']) {
        if (!Object.hasOwn(body, field)) continue;
        if (typeof body[field] !== 'boolean') return null;
        data[field] = body[field];
    }
    if (Object.hasOwn(body, 'desvincular')) {
        if (body.desvincular !== true || Object.keys(data).length) return null;
        data.desvincular = true;
    }
    return Object.keys(data).length ? data : null;
}

async function verifyAdmin(client, user) {
    const { rowCount } = await client.query(`SELECT 1 FROM usuarios u JOIN usuario_2fa m USING (id_usuario)
        WHERE u.id_usuario=$1 AND u.rol='admin' AND u.activo AND m.activo AND m.version=$2 FOR SHARE OF u,m`,
    [user.id_usuario, user.mfa_version]);
    return rowCount === 1;
}

function registerSupplyAdmin(app, { pool, ownership, authorize, limit, closeSockets }) {
    const fail = (res, status, mensaje) => res.status(status).json({ estado: 'error', mensaje });
    const use = handler => async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try { return await handler(req, res); }
        catch (error) {
            if (error.code === '23505') return fail(res, 409, 'El suministro ya figura en el padrón.');
            return fail(res, 503, 'No se pudo completar la operación del padrón.');
        }
    };
    const list = async (res, { suministro, desde, dni, correo }) => {
        if ([suministro, desde].some(value => value !== undefined && !isSupply(value)) ||
            (dni !== undefined && !isDni(dni)) ||
            (correo !== undefined && !isEmail(normalizeEmail(correo)))) {
            return fail(res, 400, 'Revisa el dato de búsqueda.');
        }
        if (dni && !ownership.enabled) return fail(res, 503, 'El padrón no está configurado.');
        // El HMAC incluye el suministro y permanece en el servidor. Acotar el
        // trabajo por página permite buscar en padrones existentes sin guardar otro identificador.
        const max = dni ? 500 : 100;
        const { rows } = await pool.query(`SELECT ${publicColumns}${dni ? ',p.dni_hmac' : ''}
            FROM padron_suministros p LEFT JOIN suministros s USING (numero_suministro)
            LEFT JOIN usuarios u ON u.id_usuario=s.id_usuario AND u.rol='usuario'
            WHERE ($1::text IS NULL OR p.numero_suministro=$1)
                AND ($2::text IS NULL OR p.numero_suministro>$2)
                AND ($3::text IS NULL OR lower(u.correo)=$3 OR lower(p.contacto_autorizado)=$3)
            ORDER BY p.numero_suministro LIMIT $4`, [suministro, desde, correo ? normalizeEmail(correo) : null, max + 1]);
        const page = rows.slice(0, max);
        const items = [];
        let checked = 0;
        for (const { dni_hmac, ...entry } of page) {
            checked++;
            if (!dni || ownership.matches(entry.numero_suministro, dni, dni_hmac)) items.push(entry);
            if (items.length === 100) break;
        }
        return res.json({ items, siguiente: rows.length > checked ? page[checked - 1].numero_suministro : null });
    };
    app.get(path, authorize, limit, use((req, res) => list(res, {
        suministro: req.query.suministro, desde: req.query.desde
    })));
    // DNI y correo viajan en el cuerpo para que no aparezcan en URLs ni logs de acceso.
    app.post(path + '/buscar', authorize, limit, use((req, res) => list(res, req.body || {})));
    app.get(path + '/:suministro/auditoria', authorize, limit, use(async (req, res) => {
        const { suministro } = req.params;
        if (!isSupply(suministro)) return fail(res, 400, 'Ingresa un suministro de 9 dígitos.');
        const { rows } = await pool.query(`SELECT actor_id,accion,cambios,fecha FROM padron_auditoria
            WHERE numero_suministro=$1 ORDER BY fecha DESC,id DESC LIMIT 100`, [suministro]);
        return res.json({ items: rows });
    }));
    for (const create of [true, false]) {
        app[create ? 'post' : 'patch'](create ? path : path + '/:suministro', authorize, limit, use(async (req, res) => {
            if (!req.user.mfa_verified) return fail(res, 428, 'Activa la verificación en dos pasos en Mi cuenta.');
            if (!ownership.enabled) return fail(res, 503, 'El padrón no está configurado.');
            const body = req.body || {};
            const supply = create ? body.numero_suministro : req.params.suministro;
            const data = changesFrom(body, create);
            if (!isSupply(supply) || !data) return fail(res, 400, 'Revisa los datos de titularidad ingresados.');
            const result = await transaction(pool, async client => {
                await client.query('SELECT pg_advisory_xact_lock(7401,hashtext($1))', ['suministro:' + supply]);
                const { rows: [entry] } = await client.query(`SELECT p.*,s.id_usuario,u.rol
                    FROM padron_suministros p LEFT JOIN suministros s USING (numero_suministro)
                    LEFT JOIN usuarios u USING (id_usuario)
                    WHERE p.numero_suministro=$1 FOR UPDATE OF p`, [supply]);
                if (create && (await client.query(`SELECT 1 FROM suministros s JOIN usuarios u USING (id_usuario)
                    WHERE numero_suministro=$1 AND u.rol='admin'`, [supply])).rowCount) {
                    return { status: 409, message: 'Ese suministro está reservado para el panel.' };
                }
                if (create && entry) return { status: 409, message: 'El suministro ya figura en el padrón.' };
                if (!create && !entry) return { status: 404, message: 'Suministro ausente del padrón.' };
                if (!await verifyAdmin(client, req.user)) {
                    return { status: 403, message: 'Inicia sesión de nuevo con verificación en dos pasos.' };
                }

                const { desvincular, dni, ...values } = data;
                let revoked;
                if (desvincular) {
                    if (entry.rol !== 'usuario') return { status: 409, message: 'El suministro no tiene una cuenta vinculada.' };
                    const deactivated = await client.query("UPDATE usuarios SET activo=false WHERE id_usuario=$1 AND rol='usuario'", [entry.id_usuario]);
                    if (deactivated.rowCount !== 1) return { status: 409, message: 'La cuenta vinculada cambió. Actualiza el padrón.' };
                    await client.query('UPDATE suministros SET id_usuario=NULL WHERE numero_suministro=$1', [supply]);
                    values.habilitado = false;
                    values.contacto_autorizado = null;
                    values.correo_autogestionado = false;
                    revoked = entry.id_usuario;
                }
                if (dni && (!entry || !ownership.matches(supply, dni, entry.dni_hmac))) {
                    values.dni_hmac = ownership.digest(supply, dni);
                }
                if (entry) {
                    for (const key of Object.keys(values)) if (entry[key] === values[key]) delete values[key];
                }
                const securityChanged = desvincular || ['dni_hmac', 'contacto_autorizado', 'correo_autogestionado', 'habilitado'].some(key => Object.hasOwn(values, key));
                if (entry?.id_usuario && !desvincular && securityChanged) {
                    return { status: 409, message: 'Desvincula y bloquea la cuenta antes de cambiar la titularidad.' };
                }
                if (!create && !securityChanged && Object.keys(values).length === 0) return {};
                if (create) {
                    values.correo_autogestionado ??= !values.contacto_autorizado;
                    await client.query(`INSERT INTO padron_suministros
                        (numero_suministro,dni_hmac,titular,distrito,zona,contacto_autorizado,habilitado,correo_autogestionado)
                        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [supply, values.dni_hmac, values.titular, values.distrito, values.zona,
                        values.contacto_autorizado || null, values.habilitado ?? true, values.correo_autogestionado]);
                    await client.query(`INSERT INTO suministros(numero_suministro,distrito,zona)
                        VALUES($1,$2,$3) ON CONFLICT(numero_suministro) DO NOTHING`, [supply, values.distrito, values.zona]);
                } else {
                    const updates = Object.keys(values).map((key, i) => key + '=$' + (i + 2));
                    if (securityChanged) updates.push('revision=gen_random_uuid()');
                    await client.query('UPDATE padron_suministros SET ' + updates.join(',') + ' WHERE numero_suministro=$1',
                        [supply, ...Object.values(values)]);
                    if (securityChanged) {
                        const { rows } = await client.query(`UPDATE registros_correo_pendientes
                            SET invalidado=true,clave_hash='',codigo_hash=$2 WHERE numero_suministro=$1
                            AND consumido_en IS NULL AND NOT invalidado RETURNING id`, [supply, '0'.repeat(64)]);
                        for (const row of rows) await cancelarEventos(client, row.id);
                    }
                }
                const audited = Object.keys(values).map(key => key === 'dni_hmac' ? 'identidad' : key);
                if (desvincular) audited.push('desvincular');
                await client.query('INSERT INTO padron_auditoria(numero_suministro,actor_id,accion,cambios) VALUES ($1,$2,$3,$4)',
                    [supply, req.user.id_usuario, create ? 'alta' : 'edicion', audited]);
                return { revoked };
            });
            if (result.status) return fail(res, result.status, result.message);
            if (result.revoked) await closeSockets(result.revoked);
            return res.status(create ? 201 : 200).json({ estado: 'ok' });
        }));
    }
}

// Cambiar el estado conserva el historial e invalida las sesiones que
// existían antes de la suspensión, incluso si la cuenta vuelve a habilitarse.
function registerCustomerState(app, { pool, authorize, limit, closeSockets, closeSupplySockets }) {
    app.patch('/api/admin/usuarios/:id/estado', authorize, limit, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const id = Number(req.params.id);
        const { activo } = req.body || {};
        if (!req.user.mfa_verified) return res.status(403).json({ estado: 'error', mensaje: 'Inicia sesión con verificación en dos pasos.' });
        if (!Number.isSafeInteger(id) || id <= 0) return res.status(404).json({ estado: 'error', mensaje: 'Usuario no encontrado.' });
        if (typeof activo !== 'boolean') return res.status(400).json({ estado: 'error', mensaje: 'El campo activo debe ser true o false.' });
        if (Number(req.user.id_usuario) === id) {
            return res.status(409).json({ estado: 'error', mensaje: 'No puedes cambiar el estado de tu cuenta administrativa.' });
        }
        try {
            const result = await transaction(pool, async client => {
                if (!await verifyAdmin(client, req.user)) return { denied: true };
                const { rows: [user] } = await client.query(`SELECT id_usuario,correo,rol,fecha_registro,activo
                    FROM usuarios WHERE id_usuario=$1 AND rol='usuario' FOR UPDATE`, [id]);
                if (!user) return null;
                if (user.activo === activo) return { user };
                // revocar_2fa_cuenta (007) invalida los JWT desde el mismo UPDATE.
                await client.query('UPDATE usuarios SET activo=$2 WHERE id_usuario=$1', [id, activo]);
                if (activo) return { user: { ...user, activo } };
                const { rows: supplies } = await client.query('SELECT id_suministro FROM suministros WHERE id_usuario=$1', [id]);
                return { user: { ...user, activo }, revoked: true, supplies };
            });
            if (!result) return res.status(404).json({ estado: 'error', mensaje: 'Usuario no encontrado.' });
            if (result.denied) return res.status(403).json({ estado: 'error', mensaje: 'Inicia sesión con verificación en dos pasos.' });
            if (result.revoked) {
                await Promise.allSettled([closeSockets(id), ...result.supplies.map(s => closeSupplySockets(s.id_suministro))]);
            }
            return res.json({ estado: 'ok', usuario: result.user });
        } catch (_) {
            return res.status(503).json({ estado: 'error', mensaje: 'No se pudo actualizar el estado de la cuenta.' });
        }
    });
}

module.exports = { registerSupplyAdmin, registerCustomerState };
