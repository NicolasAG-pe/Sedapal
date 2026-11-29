'use strict';

const { transaction } = require('./password-recovery');
const { cancelarEventos } = require('./email-outbox');
const { isDni, isEmail, isSupply, normalizeEmail } = require('./supply-ownership');

const path = '/api/admin/padron';
const fields = { titular: 150, distrito: 100, zona: 150 };
const publicColumns = `p.numero_suministro,p.titular,p.distrito,p.zona,p.habilitado,p.sintetico,
    p.contacto_autorizado IS NOT NULL AS tiene_contacto_autorizado,'••••••••' AS dni_mascarado,
    s.id_usuario IS NOT NULL AS registrado,p.consumo_referencial_m3,p.facturacion_referencial`;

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
    if (Object.hasOwn(body, 'habilitado')) {
        if (typeof body.habilitado !== 'boolean') return null;
        data.habilitado = body.habilitado;
    }
    if (Object.hasOwn(body, 'desvincular')) {
        if (body.desvincular !== true || Object.keys(data).length) return null;
        data.desvincular = true;
    }
    return Object.keys(data).length ? data : null;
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
    app.get(path, authorize, limit, use(async (req, res) => {
        const { suministro, desde } = req.query;
        if ([suministro, desde].some(value => value !== undefined && !isSupply(value))) {
            return fail(res, 400, 'Ingresa un suministro de 9 dígitos.');
        }
        const { rows } = await pool.query(`SELECT ${publicColumns} FROM padron_suministros p
            LEFT JOIN suministros s USING (numero_suministro)
            WHERE ($1::text IS NULL OR p.numero_suministro=$1)
                AND ($2::text IS NULL OR p.numero_suministro>$2)
            ORDER BY p.numero_suministro LIMIT 101`, [suministro, desde]);
        const items = rows.slice(0, 100);
        return res.json({ items, siguiente: rows.length > 100 ? items.at(-1).numero_suministro : null });
    }));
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
                const { rows: [actor] } = await client.query(`SELECT 1 FROM usuarios u JOIN usuario_2fa m USING (id_usuario)
                    WHERE u.id_usuario=$1 AND u.rol='admin' AND u.activo AND m.activo AND m.version=$2 FOR SHARE OF u,m`,
                [req.user.id_usuario, req.user.mfa_version]);
                if (!actor) return { status: 403, message: 'Inicia sesión de nuevo con verificación en dos pasos.' };

                const { desvincular, dni, ...values } = data;
                let revoked;
                if (desvincular) {
                    if (entry.rol !== 'usuario') return { status: 409, message: 'El suministro no tiene una cuenta vinculada.' };
                    const deactivated = await client.query("UPDATE usuarios SET activo=false WHERE id_usuario=$1 AND rol='usuario'", [entry.id_usuario]);
                    if (deactivated.rowCount !== 1) return { status: 409, message: 'La cuenta vinculada cambió. Actualiza el padrón.' };
                    await client.query(`INSERT INTO usuario_2fa(id_usuario,version,cambio_seguridad_en)
                        VALUES($1,1,clock_timestamp()) ON CONFLICT (id_usuario) DO UPDATE
                        SET version=usuario_2fa.version+1,cambio_seguridad_en=clock_timestamp()`, [entry.id_usuario]);
                    await client.query('UPDATE suministros SET id_usuario=NULL WHERE numero_suministro=$1', [supply]);
                    values.habilitado = false;
                    values.contacto_autorizado = null;
                    revoked = entry.id_usuario;
                }
                if (dni && (!entry || !ownership.matches(supply, dni, entry.dni_hmac))) {
                    values.dni_hmac = ownership.digest(supply, dni);
                }
                if (entry) {
                    for (const key of Object.keys(values)) if (entry[key] === values[key]) delete values[key];
                }
                const securityChanged = desvincular || ['dni_hmac', 'contacto_autorizado', 'habilitado'].some(key => Object.hasOwn(values, key));
                if (entry?.id_usuario && !desvincular && securityChanged) {
                    return { status: 409, message: 'Desvincula y bloquea la cuenta antes de cambiar la titularidad.' };
                }
                if (!create && !securityChanged && Object.keys(values).length === 0) return {};
                if (create) {
                    await client.query(`INSERT INTO padron_suministros(numero_suministro,dni_hmac,titular,distrito,zona,contacto_autorizado,habilitado)
                        VALUES($1,$2,$3,$4,$5,$6,$7)`, [supply, values.dni_hmac, values.titular, values.distrito, values.zona,
                        values.contacto_autorizado || null, values.habilitado ?? true]);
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

module.exports = { registerSupplyAdmin };
