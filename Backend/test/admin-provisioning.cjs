'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const OTPAuth = require('otpauth');
const { nuevaBase, sql } = require('./email-schema.cjs');
const { provision } = require('../maintenance/admin-access.cjs');
const { crearCifradoTotp } = require('../totp-crypto');

test('017 conserva credenciales existentes y aprovisiona 2FA y código fuera del panel', async t => {
    const { pool, connection } = await nuevaBase('admin_access');
    t.after(() => pool.end());
    await pool.query(sql('init.sql'));
    const password = 'FixtureAdmin919';
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = ['scrypt', salt, crypto.scryptSync(password, salt, 64).toString('hex')].join('$');
    const { rows: [admin] } = await pool.query(`INSERT INTO usuarios (correo,clave_hash,rol)
        VALUES ('admin-test@example.invalid',$1,'admin') RETURNING id_usuario`, [hash]);
    for (let i = 0; i < 2; i++) await pool.query(sql('migrations/017_acceso_administrativo.sql'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-admin-provision-'));
    const env = { HM_ADMIN_ID: String(admin.id_usuario), HM_ADMIN_DATABASE: connection.database,
        DATABASE_URL: 'postgresql://127.0.0.1/fixture', TOTP_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64') };
    const qr = path.join(dir, 'enrollment.png'), recovery = path.join(dir, 'recovery.txt'), code = path.join(dir, 'code.txt');
    await assert.rejects(provision(pool, {}, 'codigo', code), /Identifica/);
    await assert.rejects(provision(pool, { ...env, HM_ADMIN_DATABASE: 'otra' }, 'codigo', code), /inesperados/);
    await assert.rejects(provision(pool, env, 'codigo', code), /2FA activo/);
    await assert.rejects(provision(pool, env, 'preparar', path.join(dir, 'rechazo.png'), 'contraseña equivocada'), /inválido/);
    await provision(pool, env, 'preparar', qr, password);
    assert.equal(fs.readFileSync(qr).subarray(1,4).toString(), 'PNG');
    const { rows: [pending] } = await pool.query('SELECT pendiente_secreto FROM usuario_2fa WHERE id_usuario=$1', [admin.id_usuario]);
    const secret = crearCifradoTotp(env).decrypt(pending.pendiente_secreto, admin.id_usuario);
    await provision(pool, env, 'confirmar', recovery, new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate());
    assert.equal(fs.readFileSync(recovery, 'utf8').trim().split('\n').length, 10);
    await assert.rejects(provision(pool, env, 'preparar', qr, password), /ya tiene 2FA/);
    await assert.rejects(provision(pool, env, 'codigo', qr), { code: 'EEXIST' });
    await provision(pool, env, 'codigo', code);
    for (const file of [qr, recovery, code]) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const token = fs.readFileSync(code, 'utf8').trim();
    const { rows: [saved] } = await pool.query('SELECT clave_hash,codigo_admin_hash FROM usuarios WHERE id_usuario=$1', [admin.id_usuario]);
    assert.match(token, /^[a-f0-9]{24}$/);
    assert.equal(saved.clave_hash, hash);
    assert.deepEqual(saved.codigo_admin_hash, crypto.createHash('sha256').update(token).digest());
    await assert.rejects(provision(pool, env, 'codigo', code), /aún sin asignar/);
});
