'use strict';
// Integración del runtime común de los microservicios (createDomain): sesión por introspección
// firmada contra un Auth mínimo, salud, avisos mediante el contrato hm_contract y límites.
// PostgreSQL 18 aislado con fixtures sintéticos; ningún proveedor externo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { nuevaBase, sql } = require('./email-schema.cjs');
const { PATH, signature, identidad } = require('../services/auth/internal-transport.cjs');
const runtime = require('../services/runtime.cjs');
const operations = require('../services/operations/routes.cjs');

const ROLES = ['hm_auth', 'hm_billing', 'hm_notifications', 'hm_operations', 'hm_realtime'];
const listenOn = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const closeServer = server => new Promise(resolve => server.close(resolve));

function fakeAuth(secret, identities) {
    const seen = { firmadas: 0, rechazadas: 0 };
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            const expected = Buffer.from(signature(secret, req.headers['x-hidro-time'], req.headers['x-hidro-nonce'], body), 'hex');
            const received = Buffer.from(String(req.headers['x-hidro-signature'] || ''), 'hex');
            if (req.url !== PATH || received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
                seen.rechazadas++;
                res.writeHead(401).end();
                return;
            }
            seen.firmadas++;
            const answer = identities[JSON.parse(body).token];
            if (answer === 'caido') { res.writeHead(503).end(); return; }
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer || { version: 1, vigente: false, motivo: 'invalido' }));
        });
    });
    return { server, seen };
}

test('runtime de dominio: introspección firmada, salud y avisos por contrato', async t => {
    const { pool, connection } = await nuevaBase('runtime');
    t.after(() => pool.end());
    await pool.query(sql('init.sql'));
    await pool.query(sql('migrations/016_padron_titularidad.sql'));
    for (const role of ROLES) {
        await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    for (const migration of ['011_recuperacion_clave', '012_notificaciones_push', '013_seguimiento_incidencias', '015_contratos_microservicios']) {
        await pool.query(sql('migrations/' + migration + '.sql'));
    }
    const { rows: [admin] } = await pool.query(`INSERT INTO usuarios(correo,clave_hash,rol) VALUES('admin@example.invalid','scrypt$x$y','admin') RETURNING id_usuario`);
    const { rows: [ana] } = await pool.query(`INSERT INTO usuarios(correo,clave_hash,rol) VALUES('ana@example.invalid','scrypt$x$y','usuario') RETURNING id_usuario`);
    const { rows: [supply] } = await pool.query(`INSERT INTO suministros(numero_suministro,id_usuario,distrito,zona)
        VALUES('900000002',$1,'Ate','Sector 1') RETURNING id_suministro`, [ana.id_usuario]);
    await pool.query(`INSERT INTO incidencias(id_suministro,tipo,descripcion,referencia) VALUES($1,'Fuga','Fuga visible en vereda','Parque')`, [supply.id_suministro]);

    const vigente = row => ({ version: 1, vigente: true, identidad: identidad(row) });
    const secret = crypto.randomBytes(32).toString('hex');
    const auth = fakeAuth(secret, {
        'token-ana': vigente({ id_usuario: ana.id_usuario, id_suministro: supply.id_suministro, numero_suministro: '900000002', rol: 'usuario' }),
        'token-admin': vigente({ id_usuario: admin.id_usuario, id_suministro: null, numero_suministro: null, rol: 'admin' }),
        'token-inactivo': { version: 1, vigente: false, motivo: 'inactivo' },
        'token-sesion': { version: 1, vigente: false, motivo: 'sesion' },
        'token-caido': 'caido'
    });
    const authPort = await listenOn(auth.server);
    t.after(() => closeServer(auth.server));
    const env = { NODE_ENV: 'test', AUTH_INTROSPECTION_URL: 'http://127.0.0.1:' + authPort + '/', AUTH_INTERNAL_SECRET: secret,
        DATABASE_URL: `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${connection.database}` };
    const silenced = t.mock.method(console, 'error', () => {});

    const domain = runtime.createDomain('operations', operations.registerRoutes, ['incidencias', 'cortes_servicio'], env);
    t.after(() => domain.pool.end());
    const server = http.createServer(domain.app);
    const base = 'http://127.0.0.1:' + await listenOn(server);
    t.after(() => closeServer(server));
    const call = async (method, path, token, body) => {
        const response = await fetch(base + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
            ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
        return { status: response.status, body: await response.json(), headers: response.headers };
    };

    await t.test('salud: vivo, listo y degradado sin las tablas declaradas', async () => {
        assert.deepEqual((await call('GET', '/live')).body, { service: 'operations', status: 'ok' });
        assert.deepEqual((await call('GET', '/ready')).body, { service: 'operations', status: 'ok' });
        const broken = runtime.createDomain('billing', () => {}, ['tabla_inexistente'], env);
        const brokenServer = http.createServer(broken.app);
        const port = await listenOn(brokenServer);
        try {
            const response = await fetch('http://127.0.0.1:' + port + '/ready');
            assert.equal(response.status, 503);
            assert.deepEqual(await response.json(), { service: 'billing', status: 'degraded' });
            assert.equal(response.headers.get('x-powered-by'), null);
        } finally { await closeServer(brokenServer); await broken.pool.end(); }
    });

    await t.test('sesión: cada motivo de Auth se traduce sin filtrar detalles', async () => {
        const anonymous = await call('GET', '/api/me/incidencias');
        assert.equal(anonymous.status, 401);
        assert.equal(anonymous.body.codigo, 'SESSION_REAUTH_REQUIRED');
        const down = await call('GET', '/api/me/incidencias', 'token-caido');
        assert.equal(down.status, 503);
        assert.equal(down.body.codigo, 'AUTH_UNAVAILABLE');
        assert.equal((await call('GET', '/api/me/incidencias', 'token-inactivo')).status, 403);
        const stale = await call('GET', '/api/me/incidencias', 'token-sesion');
        assert.equal(stale.status, 401);
        assert.match(stale.body.mensaje, /verificar tu cuenta/);
        assert.equal((await call('GET', '/api/me/incidencias', 'token-desconocido')).status, 401);
        const own = await call('GET', '/api/me/incidencias', 'token-ana');
        assert.equal(own.status, 200);
        assert.equal(own.body.incidencias.length, 1);
        assert.equal((await call('GET', '/api/admin/cortes', 'token-ana')).status, 403);
        assert.equal((await call('GET', '/api/admin/cortes', 'token-admin')).status, 200);
        assert.equal(auth.seen.rechazadas, 0, 'Todas las introspecciones llevan una firma HMAC válida.');
        assert.equal(auth.seen.firmadas, 7, 'La petición anónima no consulta a Auth.');
    });

    await t.test('avisos: un corte general publica la notificación mediante hm_contract', async () => {
        const created = await call('POST', '/api/admin/cortes', 'token-admin', { alcance: 'General', motivo: 'Mantenimiento general nocturno',
            fecha_inicio: new Date(Date.now() + 3600e3).toISOString(), fecha_fin: new Date(Date.now() + 7200e3).toISOString() });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const { rows } = await pool.query("SELECT alcance, titulo, mensaje FROM notificaciones WHERE tipo='corte'");
        assert.equal(rows.length, 1);
        assert.equal(rows[0].alcance, 'General');
        assert.match(rows[0].mensaje, /Mantenimiento general nocturno/);
    });

    await t.test('límite de operaciones sensibles responde 429 con mensaje estable', async () => {
        const statuses = [];
        for (let i = 0; i < 61; i++) statuses.push((await call('POST', '/api/atencion', 'token-ana', { categoria: '' })).status);
        assert.deepEqual([...new Set(statuses.slice(0, 60))], [400], 'Las 60 primeras llegan a la validación.');
        const limited = await call('POST', '/api/atencion', 'token-ana', { categoria: '' });
        assert.equal(limited.status, 429);
        assert.match(limited.body.mensaje, /Demasiadas solicitudes/);
        assert.ok(limited.headers.get('ratelimit-limit') || limited.headers.get('ratelimit-policy'), 'Cabeceras estándar de límite.');
    });

    await t.test('registro: errores del pool y cierre ordenado solo con códigos', async () => {
        const pool = runtime.poolFor('gateway', env);
        pool.emit('error', Object.assign(new Error('detalle interno'), { code: '57P01' }));
        await pool.end();
        const logged = silenced.mock.calls.map(c => c.arguments.join(' '));
        assert.ok(logged.includes(JSON.stringify({ service: 'gateway', event: 'pool_error', code: '57P01' })));
        assert.ok(!logged.some(line => line.includes('detalle interno')));

        const before = new Set(process.listeners('SIGTERM')), beforeInt = new Set(process.listeners('SIGINT'));
        const target = http.createServer((_req, res) => res.end('ok'));
        let disposed = 0;
        const printed = t.mock.method(console, 'log', () => {});
        runtime.listen('realtime', target, 0, async () => { disposed++; await closeServer(target); });
        await new Promise(resolve => target.once('listening', resolve));
        assert.equal(target.requestTimeout, 30000);
        assert.ok(printed.mock.calls.some(c => c.arguments[0] === JSON.stringify({ service: 'realtime', event: 'ready' })));
        const stop = process.listeners('SIGTERM').find(listener => !before.has(listener));
        process.removeListener('SIGTERM', stop);
        for (const listener of process.listeners('SIGINT')) if (!beforeInt.has(listener)) process.removeListener('SIGINT', listener);
        stop();
        stop();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(disposed, 1, 'El cierre se ejecuta una sola vez.');
        assert.equal(target.listening, false);
    });
});
