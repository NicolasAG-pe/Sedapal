'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { iniciar } = require('./email-api.cjs');
const { adminAccess } = require('./admin-access-fixture.cjs');

test('Administrador: código único, 2FA obligatorio y límite de peticiones', async t => {
    const ctx = await iniciar();
    t.after(() => ctx.close());
    const account = ctx.registro(9912);
    const pending = (await ctx.request('register', account, 202)).data;
    const user = (await ctx.request('verify-email',
        ctx.verificar(pending.registro_id, ctx.codigo(account.correo)), 201)).data;
    const access = await adminAccess(ctx.db, user.usuario.id_usuario);
    const second = (await ctx.db.query("INSERT INTO usuarios(correo,clave_hash,rol) VALUES ('admin2@example.invalid','fixture','admin') RETURNING id_usuario")).rows[0];
    await assert.rejects(ctx.db.query(`UPDATE usuarios SET codigo_admin_hash=
        (SELECT codigo_admin_hash FROM usuarios WHERE id_usuario=$1) WHERE id_usuario=$2`,
        [user.usuario.id_usuario, second.id_usuario]), { code: '23505' });

    await ctx.request('login', account, 401);
    const credentials = { codigo_admin: access.codigo_admin, password: account.password };
    const { data: challenge } = await ctx.request('admin/login', credentials, 202);
    assert.equal(challenge.token, undefined);
    assert.equal(challenge.rol, 'admin');
    const factor = await ctx.request('2fa/login', { desafio: challenge.desafio, codigo: access.totp.generate() }, 200);
    assert.equal(factor.data.usuario.rol, 'admin');
    const fixedIP = '198.51.100.29';
    for (let n = 0; n < 10; n++) await ctx.request('admin/login', credentials, 202, fixedIP);
    const limited = await ctx.request('admin/login', credentials, 429, fixedIP);
    assert.ok(Number(limited.res.headers.get('retry-after')) > 0);
});
