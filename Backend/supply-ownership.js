'use strict';

const crypto = require('node:crypto');
const isDni = value => typeof value === 'string' && /^[0-9]{8}$/.test(value);
const isSupply = value => typeof value === 'string' && /^[0-9]{9}$/.test(value);
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const isEmail = value => value.length <= 120 && /^[^\s<>@]+@[^\s<>@.]+(?:\.[^\s<>@.]+)+$/.test(value);

function createSupplyOwnership(env = process.env) {
    const encoded = env.SUPPLY_OWNERSHIP_KEY || '';
    const key = Buffer.from(encoded, 'base64');
    const enabled = key.length === 32 && key.toString('base64') === encoded;
    const demo = env.NODE_ENV !== 'production' && env.SUPPLY_OWNERSHIP_DEMO === '1';

    function digest(supply, dni) {
        if (!enabled || !isSupply(supply) || !isDni(dni)) return null;
        return crypto.createHmac('sha256', key).update('hidro-padron-v1:' + supply + ':' + dni).digest();
    }

    function matches(supply, dni, stored) {
        const candidate = digest(supply, dni);
        return !!candidate && Buffer.isBuffer(stored) && stored.length === candidate.length &&
            crypto.timingSafeEqual(candidate, stored);
    }

    function acceptsNewEmail(entry) {
        return (entry.sintetico && demo) || (!entry.contacto_autorizado && entry.correo_autogestionado);
    }

    async function checkPair(client, supply, dni) {
        const { rows: [entry] } = await client.query(`
            SELECT p.dni_hmac, p.sintetico, p.contacto_autorizado, p.correo_autogestionado
            FROM padron_suministros p LEFT JOIN suministros s USING (numero_suministro)
            WHERE p.numero_suministro=$1 AND p.habilitado AND s.id_usuario IS NULL`, [supply]);
        return !!entry && matches(supply, dni, entry.dni_hmac) &&
            (!!entry.contacto_autorizado || acceptsNewEmail(entry));
    }

    async function claimable(client, supply, email, proof) {
        const { rows: [entry] } = await client.query(`
            SELECT p.*, s.id_usuario,
                EXISTS (SELECT 1 FROM usuarios WHERE lower(correo)=$2) AS correo_ocupado
            FROM padron_suministros p LEFT JOIN suministros s USING (numero_suministro)
            WHERE p.numero_suministro=$1 FOR UPDATE OF p`, [supply, email]);
        if (!entry?.habilitado || entry.id_usuario || entry.correo_ocupado) return null;
        if (!acceptsNewEmail(entry) && entry.contacto_autorizado !== email) return null;
        if (Object.hasOwn(proof, 'dni') && !matches(supply, proof.dni, entry.dni_hmac)) return null;
        if (Object.hasOwn(proof, 'revision') && entry.revision !== proof.revision) return null;
        return entry;
    }

    async function verifiedContact(client, supply, dni) {
        if (!enabled) return null;
        const { rows: [row] } = await client.query(`
            SELECT u.correo, p.dni_hmac FROM suministros s
            JOIN usuarios u USING (id_usuario) JOIN padron_suministros p USING (numero_suministro)
            WHERE s.numero_suministro=$1 AND u.rol='usuario' AND u.activo
              AND u.correo_verificado_en IS NOT NULL AND p.habilitado FOR SHARE OF p`, [supply]);
        return row && matches(supply, dni, row.dni_hmac) ? normalizeEmail(row.correo) : null;
    }

    return { enabled, demo, digest, matches, checkPair, claimable, verifiedContact };
}

// El parser puede incluir fragmentos del cuerpo inválido dentro del error.
function protectAuthJson(error, req, res, next) {
    if (!error) return next();
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    return res.set('Cache-Control', 'no-store').status(status).json({ estado: 'error', mensaje: 'No se pudo leer la solicitud.' });
}

module.exports = { createSupplyOwnership, isDni, isSupply, normalizeEmail, isEmail, protectAuthJson };
