'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { Pool } = require('pg');
const { crearDosFactores } = require('../two-factor');
const { obtenerConfiguracion } = require('../config');

function passwordMatches(password, stored) {
    const [type, salt, value] = stored.split('$');
    if (type !== 'scrypt' || !salt || !/^[0-9a-f]{128}$/.test(value)) return false;
    return crypto.timingSafeEqual(Buffer.from(value, 'hex'), crypto.scryptSync(password, salt, 64));
}

async function provision(pool, env, action, output, input) {
    const id = env.HM_ADMIN_ID;
    if (!/^[1-9][0-9]{0,17}$/.test(id || '') || !env.HM_ADMIN_DATABASE || !env.DATABASE_URL) {
        throw new Error('Identifica el administrador y la base de destino en la configuración privada.');
    }
    const { rows: [admin] } = await pool.query(`
        SELECT current_database() AS db,u.codigo_admin_hash,COALESCE(m.activo,false) AS mfa_activo,
            COALESCE(m.version,0) AS mfa_version FROM usuarios u LEFT JOIN usuario_2fa m USING(id_usuario)
        WHERE u.id_usuario=$1 AND u.activo AND u.rol='admin'`, [id]);
    if (admin?.db !== env.HM_ADMIN_DATABASE) throw new Error('Administrador o base de destino inesperados.');
    const actor = { id_usuario: id, rol: 'admin', mfa_version: admin.mfa_version };
    const factor = crearDosFactores({ pool, env: { ...env, TOTP_ADMIN_ENROLLMENT_ENABLED: '1' },
        verificarClave: passwordMatches, emitirSesion: () => ({}) });
    if (action === 'codigo') {
        if (!admin.mfa_activo || admin.codigo_admin_hash) throw new Error('Se requiere 2FA activo y un código aún sin asignar.');
        const code = crypto.randomBytes(12).toString('hex');
        const digest = crypto.createHash('sha256').update(code).digest();
        fs.writeFileSync(output, code + '\n', { mode: 0o600, flag: 'wx' });
        const result = await pool.query(`UPDATE usuarios SET codigo_admin_hash=$1
            WHERE id_usuario=$2 AND rol='admin' AND activo AND codigo_admin_hash IS NULL
            AND EXISTS (SELECT 1 FROM usuario_2fa WHERE id_usuario=$2 AND activo)`, [digest, id]);
        if (result.rowCount !== 1) throw new Error('El código no se asignó. Conserva la evidencia privada y valida el destino.');
        return;
    }
    if (admin.mfa_activo) throw new Error('El administrador ya tiene 2FA activo.');
    // Reservar el destino privado antes de confirmar evita perder los códigos de recuperación.
    const fd = fs.openSync(output, 'wx', 0o600);
    try {
        const result = action === 'preparar' ? await factor.setup(id, { password: input }, actor)
            : await factor.confirm(id, { codigo: input }, actor);
        if (result.error) throw new Error(result.error.mensaje);
        if (action === 'preparar') fs.writeFileSync(fd, Buffer.from(result.qr.split(',')[1], 'base64'));
        else fs.writeFileSync(fd, result.codigos_recuperacion.join('\n') + '\n');
    } finally { fs.closeSync(fd); }
}

async function main() {
    const [action, output] = process.argv.slice(2);
    if (!['codigo', 'preparar', 'confirmar'].includes(action) || !output) throw new Error('Uso: admin-access.cjs preparar|confirmar|codigo ARCHIVO_PRIVADO_NUEVO');
    const env = process.env;
    if (!env.DATABASE_URL) throw new Error('Falta la conexión privada al destino.');
    const input = action === 'codigo' ? '' : fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
    const pool = new Pool(obtenerConfiguracion(env).database);
    try { await provision(pool, env, action, output, input); }
    finally { await pool.end(); }
}

if (require.main === module) main().catch(error => {
    console.error(error.code ? 'No se completó el aprovisionamiento.' : error.message);
    process.exitCode = 1;
});
module.exports = { provision };
