'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const { adminAccess } = require('./admin-access-fixture.cjs');
const { nuevaBase, sql } = require('./email-schema.cjs');
const { fixtureEnv, authorizeSupply, dniFor } = require('./supply-ownership-fixture.cjs');
const { crearProcesadorOutbox } = require('../email-outbox');
const { createRecoveryWorker } = require('../password-recovery-worker');
const { createSupplyOwnership } = require('../supply-ownership');

const key = () => crypto.randomBytes(32).toString('base64');
const secret = () => crypto.randomBytes(32).toString('hex');
const password = 'FixtureTitularidad79';
const replacement = 'FixtureActualizada85';
const fixture = { ...fixtureEnv, AUTH_TOKEN_SECRET: secret(), EMAIL_OTP_SECRET: secret(),
    EMAIL_OUTBOX_KEY: key(), PASSWORD_RECOVERY_SECRET: secret(), PASSWORD_RECOVERY_OUTBOX_KEY: key(),
    TOTP_ENCRYPTION_KEY: key(), AUTH_INTERNAL_SECRET: secret(), EMAIL_REGISTRATION_ENABLED: '1',
    RESEND_FROM: 'correo@example.invalid', EMAIL_PROVIDER: 'resend', TOTP_ADMIN_ENROLLMENT_ENABLED: '1',
    PASSWORD_RECOVERY_ENABLED: '1', TOTP_ENROLLMENT_ENABLED: '1' };

for (const target of ['monolito', 'auth']) test('Padrón, OTP, sesión, recuperación y administración sobre ' + target, async t => {
    const { pool, connection } = await nuevaBase('titularidad');
    t.after(async () => pool.end());
    await pool.query(sql('init.sql'));
    for (const migration of ['011_recuperacion_clave.sql', '016_padron_titularidad.sql', '016_padron_titularidad.sql', '017_acceso_administrativo.sql', '018_correo_autogestionado.sql']) {
        await pool.query(sql('migrations/' + migration));
    }
    const env = { ...fixture, DATABASE_URL: '', DB_HOST: connection.host, DB_PORT: String(connection.port),
        POSTGRES_DB: connection.database, POSTGRES_USER: connection.user, POSTGRES_PASSWORD: connection.password };
    const backend = target === 'monolito'
        ? (() => { Object.assign(process.env, env); return require('../server'); })()
        : null;
    const server = backend?.httpServer || http.createServer(require('../services/auth/server.cjs').createService({ pool, env }).app);
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    t.after(async () => {
        if (backend) { await new Promise(resolve => backend.io.close(resolve)); await backend.pool.end(); }
        else await new Promise(resolve => server.close(resolve));
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    let client = 0;
    const malformed = await fetch(base + '/api/auth/login', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: '{"dni":"11223344",error}' });
    assert.equal(malformed.status, 400);
    assert.ok(!(await malformed.text()).includes('11223344'));

    async function request(path, expected, body, token, method = body ? 'POST' : 'GET') {
        const res = await fetch(base + '/api/' + path, { method, headers: {
            'X-Forwarded-For': '192.0.2.' + (++client),
            'X-Hidro-Auth-Contract': 'otp-outbox-v1',
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: 'Bearer ' + token } : {})
        }, body: body ? JSON.stringify(body) : undefined });
        const data = await res.json();
        if (expected !== undefined) assert.equal(res.status, expected, path + ' ' + (data.mensaje || ''));
        assert.ok(!Object.hasOwn(data, 'dni') && !Object.hasOwn(data, 'dni_hmac'));
        return { data, status: res.status };
    }
    const outgoing = [];
    const deliver = async ({ mensaje }) => {
        outgoing.push(typeof mensaje === 'string' ? JSON.parse(mensaje) : mensaje);
        return { id: crypto.randomUUID() };
    };
    const otpWorker = crearProcesadorOutbox({ pool, key: Buffer.from(env.EMAIL_OUTBOX_KEY, 'base64'), enviarCodigo: deliver });
    const recoveryWorker = createRecoveryWorker({ pool, env, enviarCodigo: deliver });
    const supply = '987100123';
    const dni = dniFor(supply);
    const allowed = { numero_suministro: supply, dni: dni, password, password_confirmacion: password,
        correo: 'participante@example.invalid' };
    const register = (status, values = {}) => request('auth/otp/register', status,
        { ...allowed, solicitud_id: crypto.randomUUID(), ...values });
    const login = (status, overrides) => request('auth/login', status,
        { numero_suministro: supply, dni: dni, password, ...overrides });
    await authorizeSupply(pool, supply);
    await pool.query('INSERT INTO suministros(numero_suministro,distrito,zona) VALUES($1,$2,$3)', [supply, 'Ate', 'Fixture']);
    await register(400, { dni: '' });
    await register(400, { password_confirmacion: 'NoCoincide1' });
    await register(409, { dni: '00000001' });
    await register(409, { numero_suministro: '198765432' });
    const real = '987100124';
    await authorizeSupply(pool, real, fixtureEnv, { synthetic: false, email: 'autorizado@example.invalid' });
    await register(409, { numero_suministro: real, dni: dniFor(real) });
    await register(202, { numero_suministro: real, dni: dniFor(real), correo: 'autorizado@example.invalid' });
    assert.equal((await otpWorker.procesarUno()).estado, 'aceptado');
    assert.equal(outgoing.at(-1).to[0], 'autorizado@example.invalid');

    const response = await register(202);
    const id = response.data.registro_id;
    assert.equal((await pool.query('SELECT count(*)::int AS total FROM usuarios')).rows[0].total, 0);
    assert.equal((await pool.query('SELECT dni_hmac FROM padron_suministros WHERE numero_suministro=$1', [supply])).rows[0].dni_hmac.length, 32);
    assert.equal((await otpWorker.procesarUno()).estado, 'aceptado');
    assert.equal(outgoing.at(-1).to[0], allowed.correo);
    const code = outgoing.at(-1).text.match(/: (\d{6})/)[1];
    const otp = { registro_id: id, codigo: code };
    await request('auth/verify-email', 400, { ...otp, codigo: code === '000000' ? '000001' : '000000' });
    const confirmations = await Promise.all([request('auth/verify-email', undefined, otp), request('auth/verify-email', undefined, otp)]);
    assert.deepEqual(confirmations.map(r => r.status).sort(), [201, 400]);
    const verified = confirmations.find(r => r.status === 201).data;
    const { token } = verified;
    const linked = await pool.query('SELECT id_usuario,distrito FROM suministros WHERE numero_suministro=$1', [supply]);
    assert.equal(linked.rows[0].id_usuario, verified.usuario.id_usuario);
    assert.equal(linked.rows[0].distrito, 'Ate');
    await register(409, { correo: 'otra-cuenta@example.invalid' });
    await login(401, { dni: '00000001' });
    await login(401, { dni: undefined });
    await login(401, { password: 'NoCoincide1' });
    const session = (await login(200)).data.token;
    await request('auth/session', 200, null, session);
    await request('admin/padron', 403, null, session);
    await request('admin/padron', 401);

    const recovery = body => request('auth/password-recovery/request', 202, { solicitud_id: crypto.randomUUID(),
        numero_suministro: supply, dni: dni, ...body });
    await recovery({ dni: '00000001' });
    await recovery({ numero_suministro: '100000000' });
    await recovery({ tipo: 'admin', correo: allowed.correo });
    assert.equal((await recoveryWorker.procesarUno()).estado, 'vacio');
    const expired = (await recovery({ correo: 'suplantado@example.invalid' })).data.solicitud_id;
    assert.equal((await recoveryWorker.procesarUno()).estado, 'aceptado');
    assert.equal(outgoing.at(-1).to[0], allowed.correo);
    const expirationCode = outgoing.at(-1).text.match(/: (\d{8})/)[1];
    await pool.query("UPDATE recuperaciones_clave SET vence_en=clock_timestamp()-INTERVAL '1 second' WHERE id=$1", [expired]);
    const verifyRecovery = (id, codigo, status) => request('auth/password-recovery/verify', status, { solicitud_id: id, codigo });
    await verifyRecovery(expired, expirationCode, 400);
    await pool.query("UPDATE recuperacion_clave_limites SET ultimo_envio_en=clock_timestamp()-INTERVAL '61 seconds'");
    const recoveryId = (await recovery()).data.solicitud_id;
    assert.equal((await recoveryWorker.procesarUno()).estado, 'aceptado');
    const recoveryCode = outgoing.at(-1).text.match(/: (\d{8})/)[1];
    const { data: grant } = await verifyRecovery(recoveryId, recoveryCode, 200);
    await verifyRecovery(recoveryId, recoveryCode, 400);
    const complete = { solicitud_id: recoveryId, permiso: grant.permiso,
        password_nueva: replacement, password_confirmacion: replacement };
    await request('auth/password-recovery/complete', 200, complete);
    await request('auth/password-recovery/complete', 400, complete);
    await request('auth/session', 401, null, session);
    await request('auth/session', 401, null, token);
    await login(401);
    const former = (await login(200, { password: replacement })).data.token;

    const salt = crypto.randomBytes(16).toString('hex');
    const adminHash = 'scrypt$' + salt + '$' + crypto.scryptSync(password, salt, 64).toString('hex');
    const { rows: [admin] } = await pool.query(`WITH u AS (
        INSERT INTO usuarios(correo,rol,clave_hash) VALUES('admin-demo@example.invalid','admin',$1) RETURNING id_usuario
        ) INSERT INTO suministros(numero_suministro,id_usuario) SELECT '988888888',id_usuario FROM u RETURNING id_usuario`, [adminHash]);
    await request('auth/login', 401, { numero_suministro: '988888888', password });
    await request('auth/admin/login', 401, { codigo_admin: supply, password });
    const fakeCode = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    await assert.rejects(pool.query('UPDATE usuarios SET codigo_admin_hash=decode($1, $2) WHERE id_usuario=$3',
        [fakeCode.repeat(3).slice(0,64), 'hex', verified.usuario.id_usuario]), { code: '23514' });
    const oldJwt = jwt.sign({ id_usuario: admin.id_usuario, rol: 'admin', token_use: 'access', mfa_version: 0, amr: ['pwd'] }, env.AUTH_TOKEN_SECRET);
    await request('admin/padron', 401, null, oldJwt);
    const digest = crypto.createHash('sha256').update(fakeCode).digest();
    await pool.query('UPDATE usuarios SET codigo_admin_hash=$1 WHERE id_usuario=$2', [digest, admin.id_usuario]);
    await request('auth/admin/login', 401, { codigo_admin: fakeCode, password });
    const access = await adminAccess(pool, admin.id_usuario, env);
    const credentials = { codigo_admin: access.codigo_admin.toUpperCase(), password };
    await pool.query('UPDATE suministros SET id_usuario=NULL WHERE id_usuario=$1', [admin.id_usuario]);
    await request('auth/admin/login', 401, { ...credentials, password: 'NoCoincide1' });
    await request('auth/admin/login', 401, { codigo_admin: fakeCode, password });
    const { data: challenge } = await request('auth/admin/login', 202, credentials);
    assert.equal(challenge.token, undefined);
    assert.equal(challenge.rol, 'admin');
    await request('admin/padron', 401, null, challenge.desafio);
    const firstCode = access.codes.shift();
    const { data: strong } = await request('auth/2fa/login', 200, { desafio: challenge.desafio, codigo: firstCode });
    assert.equal(strong.usuario.rol, 'admin');
    assert.equal(strong.suministro.numero_suministro, null);
    await request('auth/2fa/login', 401, { desafio: challenge.desafio, codigo: firstCode });
    const protectedToken = strong.token;
    await request('auth/2fa/disable', 403, { password, codigo: access.codes.shift() }, protectedToken);
    const list = await request('admin/padron?suministro=' + supply, 200, null, protectedToken);
    assert.equal(list.data.items[0].dni_mascarado, '••••••••');
    assert.equal(list.data.items[0].registrado, true);
    assert.ok(!JSON.stringify(list.data).includes(JSON.stringify(dni)));
    const editPath = 'admin/padron/' + supply;
    const another = '987100125';
    const anotherDni = '33445566';
    const holder = { numero_suministro: another, titular: 'Eva Prado',
        distrito: 'Ate', zona: 'Sector de prueba', dni: anotherDni };
    const newAccount = { numero_suministro: another, dni: anotherDni, correo: 'autorizado2@example.invalid' };
    await request(editPath, 200, { titular: 'Titular corregido' }, protectedToken, 'PATCH');
    await request(editPath, 409, { dni: '00000001' }, protectedToken, 'PATCH');
    await request('admin/padron', 201, holder, protectedToken);
    await request('admin/padron', 409, holder, protectedToken);
    const { rows: [stored] } = await pool.query(`SELECT p.dni_hmac,p.contacto_autorizado,p.sintetico,
        p.correo_autogestionado,s.id_usuario FROM padron_suministros p JOIN suministros s USING(numero_suministro)
        WHERE p.numero_suministro=$1`, [another]);
    assert.equal(stored.contacto_autorizado, null);
    assert.equal(stored.sintetico, false);
    assert.equal(stored.correo_autogestionado, true);
    assert.equal(stored.id_usuario, null);
    assert.ok(createSupplyOwnership(env).matches(another, anotherDni, stored.dni_hmac));
    const checkPair = (numero_suministro, dni, status) =>
        request('auth/registration-eligibility', status, { numero_suministro, dni });
    const wrong = await checkPair(another, '00000001', 409);
    assert.deepEqual((await checkPair('123000123', anotherDni, 409)).data, wrong.data);
    assert.deepEqual((await checkPair(another, anotherDni, 200)).data, { estado: 'ok' });
    await register(409, { ...newAccount, dni: '00000001' });
    assert.equal((await otpWorker.procesarUno()).estado, 'vacio');
    const contenders = await Promise.all([register(undefined, newAccount),
        register(undefined, { ...newAccount, correo: 'paralelo@example.invalid' })]);
    assert.deepEqual(contenders.map(result => result.status).sort(), [202, 429]);
    const pending = contenders.find(result => result.status === 202);
    const winningEmail = contenders[0].status === 202 ? newAccount.correo : 'paralelo@example.invalid';
    await request('auth/login', 401, { numero_suministro: another, dni: anotherDni, password });
    assert.equal((await otpWorker.procesarUno()).estado, 'aceptado');
    assert.equal(outgoing.at(-1).to[0], winningEmail);
    const newCode = outgoing.at(-1).text.match(/: (\d{6})/)[1];
    await request('auth/verify-email', 201, { registro_id: pending.data.registro_id, codigo: newCode });
    const newLogin = await request('auth/login', 200, { numero_suministro: another, dni: anotherDni, password });
    await request('auth/session', 200, null, newLogin.data.token);
    const { data: newRegistry } = await request('admin/padron?suministro=' + another, 200, null, protectedToken);
    assert.equal(newRegistry.items[0].titular, holder.titular);
    assert.equal(newRegistry.items[0].registrado, true);
    assert.equal(newRegistry.items[0].dni_mascarado, '••••••••');
    assert.equal(newRegistry.items[0].correo_cuenta, winningEmail);
    await checkPair(another, anotherDni, 409);
    await request('admin/padron/buscar', 403, { dni: anotherDni }, newLogin.data.token);
    const anotherHolder = { ...holder, numero_suministro: '987100127' };
    await request('admin/padron', 201, anotherHolder, protectedToken);
    const byDni = await request('admin/padron/buscar', 200, { dni: anotherDni }, protectedToken);
    assert.deepEqual(byDni.data.items.map(item => item.numero_suministro), [another, anotherHolder.numero_suministro]);
    const byEmail = await request('admin/padron/buscar', 200, { correo: winningEmail.toUpperCase() }, protectedToken);
    assert.deepEqual(byEmail.data.items, [newRegistry.items[0]]);
    assert.ok(!JSON.stringify(byDni.data).includes(anotherDni));
    const statePath = 'admin/usuarios/' + newLogin.data.usuario.id_usuario + '/estado';
    await request(statePath, 403, { activo: false }, newLogin.data.token, 'PATCH');
    await request(statePath, 200, { activo: false }, protectedToken, 'PATCH');
    await request('auth/session', 403, null, newLogin.data.token);
    await request('auth/login', 403, { numero_suministro: another, dni: anotherDni, password });
    const suspended = await request('admin/padron?suministro=' + another, 200, null, protectedToken);
    assert.equal(suspended.data.items[0].registrado, true);
    assert.equal(suspended.data.items[0].cuenta_activa, false);
    await request(statePath, 200, { activo: true }, protectedToken, 'PATCH');
    await request('auth/session', 401, null, newLogin.data.token);
    await request('auth/login', 200, { numero_suministro: another, dni: anotherDni, password });
    const { data: newHistory } = await request('admin/padron/' + another + '/auditoria', 200, null, protectedToken);
    assert.ok(newHistory.items.some(event => event.accion === 'alta'));
    assert.ok(newHistory.items.some(event => event.accion === 'vinculacion'));
    for (const result of [newRegistry, newHistory]) assert.ok(!JSON.stringify(result).includes(anotherDni));

    const changed = { ...newAccount, numero_suministro: '987100126', dni: '55443322', correo: 'cambio@example.invalid' };
    await request('admin/padron', 201, {
        ...holder, numero_suministro: changed.numero_suministro, dni: changed.dni, contacto_autorizado: changed.correo
    }, protectedToken);
    const beforeChange = await register(202, changed);
    assert.equal((await otpWorker.procesarUno()).estado, 'aceptado');
    const previous = outgoing.at(-1).text.match(/: (\d{6})/)[1];
    await request('admin/padron/' + changed.numero_suministro, 200, { dni: '66554433' }, protectedToken, 'PATCH');
    await request('auth/verify-email', 400, { registro_id: beforeChange.data.registro_id, codigo: previous });

    await pool.query('UPDATE padron_suministros SET habilitado=false WHERE numero_suministro=$1', [supply]);
    await request(editPath, 200, { desvincular: true }, protectedToken, 'PATCH');
    await request('auth/session', 403, null, former);
    await login(401, { password: replacement });
    const history = await request(editPath + '/auditoria', 200, null, protectedToken);
    assert.ok(history.data.items.some(event => event.accion === 'vinculacion'));
    assert.ok(history.data.items.some(event => event.cambios.includes('desvincular')));
    assert.ok(!JSON.stringify(history.data).includes(JSON.stringify(dni)));
    const denied = await register(409, { correo: 'nueva-persona@example.invalid' });
    assert.equal(denied.data.estado, 'error');
});

test('Producción exige el contacto si existe y permite correo nuevo solo por suministro', async () => {
    const production = createSupplyOwnership({ ...fixture, NODE_ENV: 'production' });
    const supply = '987100123';
    const dni = dniFor(supply);
    const email = 'autorizado@example.invalid';
    const entry = { habilitado: true, sintetico: true, contacto_autorizado: null, dni_hmac: production.digest(supply, dni) };
    const client = { query: async () => ({ rows: [entry] }) };
    assert.equal(production.demo, false);
    assert.equal(await production.claimable(client, supply, email, { dni }), null);
    entry.correo_autogestionado = true;
    assert.equal(await production.claimable(client, supply, email, { dni }), entry);
    entry.contacto_autorizado = email;
    assert.equal(await production.claimable(client, supply, 'otro@example.invalid', { dni }), null);
    assert.equal(await production.claimable(client, supply, email, { dni }), entry);
    assert.equal(createSupplyOwnership({}).matches(supply, dni, entry.dni_hmac), false);
});
