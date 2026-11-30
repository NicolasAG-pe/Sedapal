'use strict';
// Rutas de cuenta que comparten el monolito y el servicio Auth con el mismo contrato:
// restauración de sesión Android y verificación en dos pasos.

// Restauración Android: verifica JWT y estado/rol actuales mediante requiereAuth.
// No emite tokens nuevos ni amplía sus ocho horas de vigencia.
function registerSessionRestore(app, { pool, requiereAuth }) {
    app.get('/api/auth/session', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); },
        requiereAuth, async (req, res) => {
            if (req.user.rol !== 'usuario' || !req.user.numero_suministro) {
                return res.status(403).json({ estado: 'error', mensaje: 'Acceso denegado.' });
            }
            try {
                const result = await pool.query('SELECT correo FROM usuarios WHERE id_usuario=$1', [req.user.id_usuario]);
                if (!result.rowCount) return res.status(403).json({ estado: 'error', mensaje: 'Acceso denegado.' });
                return res.json({ estado: 'ok', usuario: { id_usuario: req.user.id_usuario, rol: req.user.rol, correo: result.rows[0].correo },
                    suministro: { id_suministro: req.user.id_suministro, numero_suministro: req.user.numero_suministro } });
            } catch (_) {
                return res.status(500).json({ estado: 'error', mensaje: 'No se pudo comprobar la sesión.' });
            }
        });
}

// 2FA: desafíos opacos sin acceso a rutas JWT; operaciones de perfil autenticadas.
function registerTwoFactorRoutes(app, { requiereAuth, limitadorGenerico, dosFactores }) {
    for (const [ruta, action, autenticada] of [
        ['login', 'login', false], ['setup', 'setup', true], ['confirm', 'confirm', true],
        ['disable', 'disable', true], ['recovery', 'regenerate', true]
    ]) {
        const handlers = [limitadorGenerico(20, 15)];
        if (autenticada) handlers.push(requiereAuth);
        app.post('/api/auth/2fa/' + ruta, ...handlers, async (req, res) => {
            res.set('Cache-Control', 'no-store');
            if (autenticada && !['usuario', 'admin'].includes(req.user.rol)) return res.status(403).json({ estado: 'error', mensaje: 'Acceso denegado.' });
            try {
                const result = autenticada ? await dosFactores[action](req.user.id_usuario, req.body || {}, req.user) : await dosFactores[action](req.body || {});
                if (result.error) return res.status(result.error.status).json({ estado: 'error', mensaje: result.error.mensaje, ...(result.error.codigo ? { codigo: result.error.codigo } : {}) });
                return res.json(result);
            } catch (_) { return res.status(503).json({ estado: 'error', mensaje: 'No se pudo completar la operación de seguridad. Reintenta más tarde.' }); }
        });
    }
    app.get('/api/auth/2fa', requiereAuth, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!['usuario', 'admin'].includes(req.user.rol)) return res.status(403).json({ estado: 'error', mensaje: 'Acceso denegado.' });
        try { return res.json(await dosFactores.status(req.user.id_usuario)); }
        catch (_) { return res.status(503).json({ estado: 'error', mensaje: 'No se pudo consultar la seguridad de la cuenta.' }); }
    });
}

// Sesión emitida tras verificar el correo: solo titulares activos con el suministro indicado.
function sessionIssuer(pool, generarTokenAcceso) {
    return async ({ id_usuario, numero_suministro }) => {
        const { rows: [fila] } = await pool.query(`SELECT u.id_usuario,u.correo,u.rol,u.activo,s.id_suministro,s.numero_suministro
            FROM usuarios u JOIN suministros s ON s.id_usuario=u.id_usuario
            WHERE u.id_usuario=$1 AND s.numero_suministro=$2`, [id_usuario, numero_suministro]);
        if (!fila || fila.activo !== true || fila.rol !== 'usuario') return null;
        return { token: generarTokenAcceso(fila),
            usuario: { id_usuario: fila.id_usuario, correo: fila.correo, rol: fila.rol },
            suministro: { id_suministro: fila.id_suministro, numero_suministro: fila.numero_suministro } };
    };
}

// Administración: corrige distrito y zona de un suministro y avisa al titular para refrescar su perfil.
// Los cortes se calculan por distrito y zona en cada consulta: no se copian.
function registerSupplyLocation(app, { pool, requiereAdmin, notificarCambio }) {
    const normalizar = (valor, max) => {
        if (valor === null || valor === undefined) return null;
        const texto = String(valor).trim();
        if (texto === '') return null;
        return texto.length > max ? { error: true } : texto;
    };
    app.patch('/api/admin/suministros/:id/ubicacion', requiereAdmin, async (req, res) => {
        try {
            const idSuministro = Number(req.params.id);
            if (!Number.isInteger(idSuministro) || idSuministro <= 0) {
                return res.status(404).json({ estado: 'error', mensaje: 'Suministro no encontrado.' });
            }
            const { distrito, zona } = req.body || {};
            const dNorm = normalizar(distrito, 100);
            const zNorm = normalizar(zona, 150);
            if (dNorm?.error || zNorm?.error) {
                return res.status(400).json({ estado: 'error', mensaje: 'Distrito (máx. 100) o zona (máx. 150) demasiado largos.' });
            }
            const resultado = await pool.query(
                `UPDATE suministros SET distrito = $1, zona = $2 WHERE id_suministro = $3
                 RETURNING id_suministro, numero_suministro, distrito, zona;`, [dNorm, zNorm, idSuministro]);
            if (resultado.rowCount === 0) {
                return res.status(404).json({ estado: 'error', mensaje: 'Suministro no encontrado.' });
            }
            await notificarCambio(idSuministro);
            return res.json({ estado: 'ok', suministro: resultado.rows[0] });
        } catch (error) {
            console.error('Error ejecutando la ruta.', { codigo: error.code || 'desconocido' });
            return res.status(500).json({ estado: 'error', mensaje: 'Error interno del servidor.' });
        }
    });
}

module.exports = { registerSessionRestore, registerTwoFactorRoutes, sessionIssuer, registerSupplyLocation };
