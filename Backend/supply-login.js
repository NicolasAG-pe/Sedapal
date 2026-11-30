'use strict';

const crypto = require('node:crypto');
const { isSupply } = require('./supply-ownership');

// Ejecutar scrypt también si el suministro no tiene cuenta.
const dummyHash = 'scrypt$' + crypto.randomBytes(16).toString('hex') + '$' + crypto.randomBytes(64).toString('hex');

function registerSupplyLogin(app, { pool, ownership, limit, adminLimit, verifyPassword, twoFactor, session }) {
    const error = (res, status, mensaje) => res.status(status).json({ estado: 'error', mensaje });
    const badCredentials = res => error(res, 401, 'Datos de acceso incorrectos.');
    async function respondChallenge(res, row) {
        const challenge = await twoFactor.challenge(row);
        if (challenge.error) return error(res, challenge.error.status, challenge.error.mensaje);
        return res.status(202).json(challenge);
    }
    app.post('/api/auth/login', limit, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const { numero_suministro: supply, dni, password } = req.body || {};
        if (!isSupply(supply)) return error(res, 400, 'El número de suministro debe contener 9 dígitos.');
        if (typeof password !== 'string' || password.length < 4 || password.length > 128) return badCredentials(res);

        try {
            const { rows: [row] } = await pool.query(`
                SELECT u.id_usuario,u.correo,u.clave_hash,u.rol,u.activo,
                    COALESCE(m.version,0) AS mfa_version, COALESCE(m.activo,FALSE) AS mfa_activo,
                    s.id_suministro,s.numero_suministro,p.dni_hmac,p.habilitado
                FROM suministros s JOIN usuarios u USING (id_usuario)
                LEFT JOIN usuario_2fa m USING (id_usuario)
                LEFT JOIN padron_suministros p USING (numero_suministro)
                WHERE s.numero_suministro=$1 AND u.rol='usuario'`, [supply]);
            const passwordMatches = verifyPassword(password, row?.clave_hash || dummyHash);
            if (!row || !passwordMatches || !row.habilitado || !ownership.matches(supply, dni, row.dni_hmac)) {
                return badCredentials(res);
            }
            if (!row.activo) return error(res, 403, 'Esta cuenta no se encuentra habilitada.');
            if (row.mfa_activo) return await respondChallenge(res, row);
            return res.json({ estado: 'ok', ...session(row) });
        } catch (_) {
            return error(res, 500, 'Error interno del servidor.');
        }
    });

    app.post('/api/auth/admin/login', adminLimit, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const { codigo_admin: code, password } = req.body || {};
        if (typeof code !== 'string' || !/^[a-fA-F0-9]{24}$/.test(code) ||
            typeof password !== 'string' || password.length < 4 || password.length > 128) return badCredentials(res);
        try {
            const digest = crypto.createHash('sha256').update(code.toLowerCase()).digest();
            const { rows: [row] } = await pool.query(`
                SELECT u.id_usuario,u.clave_hash,u.rol,u.activo,m.version AS mfa_version,m.activo AS mfa_activo
                FROM usuarios u LEFT JOIN usuario_2fa m USING(id_usuario)
                WHERE u.codigo_admin_hash=$1 AND u.rol='admin'`, [digest]);
            const passwordMatches = verifyPassword(password, row?.clave_hash || dummyHash);
            if (!row || !passwordMatches || !row.activo || !row.mfa_activo) return badCredentials(res);
            return await respondChallenge(res, row);
        } catch (_) {
            return error(res, 500, 'Error interno del servidor.');
        }
    });
}

module.exports = { registerSupplyLogin };
