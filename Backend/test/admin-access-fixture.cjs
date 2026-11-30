'use strict';
const crypto = require('node:crypto');
const OTPAuth = require('otpauth');
const { crearCifradoTotp } = require('../totp-crypto');
const sha = value => crypto.createHash('sha256').update(value);

async function adminAccess(pool, id, env = process.env) {
    const codigo_admin = crypto.randomBytes(12).toString('hex');
    const secret = new OTPAuth.Secret({ size: 20 });
    const totp = new OTPAuth.TOTP({ secret });
    const codes = Array.from({ length: 10 }, () => crypto.randomBytes(16).toString('hex').toUpperCase().match(/.{8}/g).join('-'));
    await pool.query("UPDATE usuarios SET rol='admin',codigo_admin_hash=$2 WHERE id_usuario=$1", [id, sha(codigo_admin).digest()]);
    await pool.query(`INSERT INTO usuario_2fa(id_usuario,activo,secreto,version) VALUES($1,true,$2,1)
        ON CONFLICT(id_usuario) DO UPDATE SET activo=true,secreto=EXCLUDED.secreto,version=usuario_2fa.version+1`,
    [id, crearCifradoTotp(env).encrypt(secret.base32, id)]);
    for (const codigo of codes) await pool.query('INSERT INTO usuario_2fa_recuperacion(id_usuario,codigo_hash) VALUES($1,$2)',
        [id, sha('hidro-recovery-v1:' + id + ':' + codigo).digest('hex')]);
    return { codigo_admin, totp, codes };
}

async function loginAdmin(request, access, password) {
    const { data } = await request('admin/login', { codigo_admin: access.codigo_admin, password }, 202);
    return (await request('2fa/login', { desafio: data.desafio, codigo: access.codes.shift() }, 200)).data;
}

module.exports = { adminAccess, loginAdmin };
