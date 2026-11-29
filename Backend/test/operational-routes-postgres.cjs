'use strict';
// Integración en proceso de las rutas que comparten el monolito y los microservicios
// (operations, billing, notifications y reporting) sobre PostgreSQL 18 aislado y sintético.
// La autenticación es un fixture: cada petición elige su identidad con x-fixture-user.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { nuevaBase, sql } = require('./email-schema.cjs');
const { sessionIssuer, registerSupplyLocation } = require('../services/auth/account-routes.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00]);
const dataUrl = (mime, bytes) => 'data:' + mime + ';base64,' + bytes.toString('base64');
const MODULES = ['billing/routes.cjs', 'operations/routes.cjs', 'notifications/routes.cjs', 'auth/reporting.cjs'];

function fixtureApp(pool, users) {
    const events = [], notifications = [];
    const app = express();
    app.use(express.json({ limit: '6mb' }));
    const requiereAuth = async (req, res, next) => {
        const user = users[req.get('x-fixture-user')];
        if (!user) return res.status(401).json({ estado: 'error', mensaje: 'Autenticación requerida.' });
        req.user = user;
        return next();
    };
    const requiereAdmin = (req, res, next) => requiereAuth(req, res, () => req.user.rol === 'admin'
        ? next() : res.status(403).json({ estado: 'error', mensaje: 'Acceso denegado.' }));
    const pass = (req, res, next) => next();
    const context = {
        pool, requiereAuth, requiereAdmin, limitadorGenerico: () => pass, limiteOperacionesSensibles: pass,
        puedeVerSuministro: (req, numero) => req.user.rol === 'admin' || String(req.user.numero_suministro || '') === String(numero || ''),
        emitirASuministro: (id, event, data) => events.push({ to: 'suministro:' + id, event, data }),
        emitirAAdmins: (event, data) => events.push({ to: 'admins', event, data }),
        emitirAAutenticados: (event, data) => events.push({ to: 'todos', event, data }),
        crearNotificacion: async data => { notifications.push(data); return { id_notificacion: notifications.length }; }
    };
    for (const name of MODULES) require('../services/' + name).registerRoutes(app, context);
    registerSupplyLocation(app, { pool, requiereAdmin, notificarCambio: id => context.emitirASuministro(id, 'perfil:actualizado', { id }) });
    return { app, events, notifications };
}

async function serve(t, app) {
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = 'http://127.0.0.1:' + server.address().port;
    return async (method, path, user, body) => {
        const headers = {};
        if (user) headers['x-fixture-user'] = user;
        if (body !== undefined) headers['content-type'] = 'application/json';
        const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        const type = response.headers.get('content-type') || '';
        return { status: response.status, type, body: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()) };
    };
}

async function seed(pool) {
    const one = async (query, values) => (await pool.query(query, values)).rows[0];
    const user = async (correo, rol) => (await one(`INSERT INTO usuarios(correo,clave_hash,rol,correo_verificado_en)
        VALUES($1,'scrypt$fixture$fixture',$2,now()) RETURNING id_usuario`, [correo, rol])).id_usuario;
    const supply = async (numero, idUsuario, distrito, zona) => (await one(`INSERT INTO suministros(numero_suministro,id_usuario,distrito,zona)
        VALUES($1,$2,$3,$4) RETURNING id_suministro`, [numero, idUsuario, distrito, zona])).id_suministro;
    const ids = { admin: await user('admin@example.invalid', 'admin'), ana: await user('ana@example.invalid', 'usuario'),
        luis: await user('luis@example.invalid', 'usuario') };
    const supplies = { admin: await supply('900000001', ids.admin, 'Lima', 'Cercado'),
        ana: await supply('900000002', ids.ana, 'Ate', 'Sector 1'), luis: await supply('900000003', ids.luis, 'Comas', 'Sector 2') };
    const recibo = await one(`INSERT INTO recibos(id_suministro,periodo,fecha_emision,fecha_vencimiento,monto,consumo_m3,estado)
        VALUES($1,'2026-10','2026-10-01','2026-10-20',45.50,12,'Pagado') RETURNING id_recibo`, [supplies.ana]);
    await pool.query(`INSERT INTO pagos(id_recibo,monto,metodo,codigo_operacion) VALUES($1,45.50,'Yape','OP-FIXTURE-1')`, [recibo.id_recibo]);
    const users = {
        admin: { id_usuario: ids.admin, rol: 'admin', id_suministro: supplies.admin, numero_suministro: '900000001', mfa_version: 0 },
        adminObsoleto: { id_usuario: ids.admin, rol: 'admin', id_suministro: supplies.admin, numero_suministro: '900000001', mfa_version: 3 },
        ana: { id_usuario: ids.ana, rol: 'usuario', id_suministro: supplies.ana, numero_suministro: '900000002' },
        luis: { id_usuario: ids.luis, rol: 'usuario', id_suministro: supplies.luis, numero_suministro: '900000003' },
        sinSuministro: { id_usuario: ids.ana, rol: 'usuario', id_suministro: null, numero_suministro: null }
    };
    return { ids, supplies, users, recibo: recibo.id_recibo };
}

test('rutas operativas compartidas sobre PostgreSQL aislado', async t => {
    const { pool } = await nuevaBase('routes');
    t.after(() => pool.end());
    await pool.query(sql('init.sql'));
    await pool.query(sql('migrations/016_padron_titularidad.sql'));
    const data = await seed(pool);
    const { app, events, notifications } = fixtureApp(pool, data.users);
    const call = await serve(t, app);

    await t.test('incidencias: validación, fotografía protegida y seguimiento', async () => {
        const base = { tipo: 'Fuga de agua', descripcion: 'Fuga visible en la vereda del pasaje', referencia: 'Frente al parque' };
        const rejected = [
            [{ ...base, tipo: '' }, 400, /tipo de incidencia/],
            [{ ...base, descripcion: 'corta' }, 400, /al menos 10/],
            [{ ...base, descripcion: 'x'.repeat(2001) }, 400, /límite permitido/],
            [{ ...base, referencia: '' }, 400, /referencia es obligatoria/],
            [{ ...base, foto_base64: 'x'.repeat(4 * 1024 * 1024 + 1) }, 413, /2 MB/],
            [{ ...base, foto_base64: 'no-es-una-imagen' }, 400, /inválido/],
            [{ ...base, foto_base64: dataUrl('image/gif', PNG) }, 400, /no permitido/],
            [{ ...base, foto_base64: dataUrl('image/png', PNG), foto_mime: 'image/jpeg' }, 400, /no permitido/],
            [{ ...base, foto_base64: dataUrl('image/jpeg', PNG) }, 400, /inválido/],
            [{ ...base, foto_base64: 'data:image/png;base64,' }, 400, /inválido/]
        ];
        for (const [body, status, message] of rejected) {
            const response = await call('POST', '/api/incidencias', 'ana', body);
            assert.equal(response.status, status, JSON.stringify(response.body));
            assert.match(response.body.mensaje, message);
        }
        assert.equal((await call('POST', '/api/incidencias', 'sinSuministro', base)).status, 401);
        assert.equal(Number((await pool.query('SELECT count(*) FROM incidencias')).rows[0].count), 0, 'Ningún rechazo persiste filas.');

        const created = await call('POST', '/api/incidencias', 'ana', { ...base, latitud: '-12.05', longitud: '-77.04',
            foto_base64: dataUrl('image/png', PNG), foto_mime: 'image/png' });
        assert.equal(created.status, 201);
        const incidencia = created.body.incidencia;
        assert.equal(incidencia.tiene_foto, true);
        assert.equal(Number(incidencia.latitud), -12.05);
        assert.ok(events.some(e => e.to === 'admins' && e.event === 'incidencia:nueva' && e.data.id === incidencia.id_incidencia));
        const sinFoto = await call('POST', '/api/incidencias', 'luis', { ...base, tipo: 'Baja presión', latitud: '', longitud: 'no-numero' });
        assert.equal(sinFoto.status, 201);
        assert.equal(sinFoto.body.incidencia.latitud, null);
        assert.equal(sinFoto.body.incidencia.longitud, null);
        const jpeg = await call('POST', '/api/incidencias', 'luis', { ...base, foto_base64: dataUrl('image/jpeg', JPEG) });
        assert.equal(jpeg.status, 201);

        const own = await call('GET', '/api/incidencias/900000002', 'ana');
        assert.equal(own.status, 200);
        assert.deepEqual(own.body.incidencias.map(i => i.id_incidencia), [incidencia.id_incidencia]);
        assert.equal((await call('GET', '/api/incidencias/900000003', 'ana')).status, 403);
        assert.equal((await call('GET', '/api/me/incidencias', 'luis')).body.incidencias.length, 2);

        const photo = await call('GET', '/api/incidencias/' + incidencia.id_incidencia + '/foto', 'ana');
        assert.equal(photo.status, 200);
        assert.equal(photo.type, 'image/png');
        assert.deepEqual(photo.body, PNG);
        for (const [path, user] of [['/api/incidencias/abc/foto', 'ana'], ['/api/incidencias/' + incidencia.id_incidencia + '/foto', 'luis'],
            ['/api/incidencias/' + sinFoto.body.incidencia.id_incidencia + '/foto', 'luis'], ['/api/admin/incidencias/0/foto', 'admin'],
            ['/api/admin/incidencias/' + sinFoto.body.incidencia.id_incidencia + '/foto', 'admin']]) {
            assert.equal((await call('GET', path, user)).status, 404, path);
        }
        await pool.query("UPDATE incidencias SET foto_mime='image/svg+xml' WHERE id_incidencia=$1", [jpeg.body.incidencia.id_incidencia]);
        assert.equal((await call('GET', '/api/incidencias/' + jpeg.body.incidencia.id_incidencia + '/foto', 'luis')).status, 404, 'Un MIME almacenado no permitido no se sirve.');
        assert.equal((await call('GET', '/api/admin/incidencias/' + jpeg.body.incidencia.id_incidencia + '/foto', 'admin')).status, 404);
        const adminPhoto = await call('GET', '/api/admin/incidencias/' + incidencia.id_incidencia + '/foto', 'admin');
        assert.deepEqual(adminPhoto.body, PNG);
        assert.equal((await call('GET', '/api/admin/incidencias/' + incidencia.id_incidencia + '/foto', 'ana')).status, 403);

        const list = await call('GET', '/api/admin/incidencias', 'admin');
        assert.equal(list.status, 200);
        assert.equal(list.body.incidencias.length, 3);
        assert.equal((await call('PATCH', '/api/admin/incidencias/' + incidencia.id_incidencia + '/estado', 'admin', { estado: 'Cerrada' })).status, 400);
        const stale = await call('PATCH', '/api/admin/incidencias/' + incidencia.id_incidencia + '/estado', 'adminObsoleto', { estado: 'Resuelta' });
        assert.equal(stale.status, 401, 'Una sesión con versión de 2FA anterior no cambia estados.');
        const changed = await call('PATCH', '/api/admin/incidencias/' + incidencia.id_incidencia + '/estado', 'admin',
            { estado: 'En revisión', comentario_publico: 'Cuadrilla asignada' });
        assert.equal(changed.status, 200, JSON.stringify(changed.body));
        assert.equal(changed.body.incidencia.estado, 'En revisión');
        assert.ok(events.some(e => e.to === 'suministro:' + data.supplies.ana && e.event === 'incidencia:actualizada'));
    });

    await t.test('cortes: alta, estados calculados, edición, cancelación y alcance', async () => {
        const day = 24 * 3600 * 1000, now = Date.now();
        const iso = offset => new Date(now + offset).toISOString();
        const invalid = await call('POST', '/api/admin/cortes', 'admin', { alcance: 'Barrio', motivo: 'x', fecha_inicio: iso(day), fecha_fin: iso(2 * day) });
        assert.equal(invalid.status, 400);
        assert.match(invalid.body.mensaje, /Alcance inválido/);
        assert.equal((await call('POST', '/api/admin/cortes', 'ana', { alcance: 'General' })).status, 403);
        const create = body => call('POST', '/api/admin/cortes', 'admin', body);
        const zona = await create({ alcance: 'Zona', distrito: 'Ate', zona: 'Sector 1', motivo: 'Mantenimiento de matriz', fecha_inicio: iso(-day), fecha_fin: iso(day) });
        assert.equal(zona.status, 201);
        const futuro = await create({ alcance: 'Zona', distrito: 'Ate', zona: 'Sector 1', motivo: 'Limpieza de reservorio', fecha_inicio: iso(3 * day), fecha_fin: iso(4 * day) });
        const pasado = await create({ alcance: 'Zona', distrito: 'Ate', zona: 'Sector 1', motivo: 'Cambio de válvula', fecha_inicio: iso(-4 * day), fecha_fin: iso(-3 * day) });
        const general = await create({ alcance: 'General', motivo: 'Corte programado general', fecha_inicio: iso(day), fecha_fin: iso(2 * day) });
        const otraZona = await create({ alcance: 'Zona', distrito: 'Comas', zona: 'Sector 2', motivo: 'Reparación de tubería', fecha_inicio: iso(day), fecha_fin: iso(2 * day) });
        for (const response of [futuro, pasado, general, otraZona]) assert.equal(response.status, 201, JSON.stringify(response.body));
        assert.ok(notifications.some(n => n.alcance === 'General' && /Corte programado general/.test(n.mensaje)), 'Un corte general avisa a todos.');
        assert.ok(events.some(e => e.to === 'todos' && e.event === 'corte:actualizado' && e.data.accion === 'creado'));

        const idOf = response => response.body.corte.id_corte;
        const cancelled = await call('PATCH', '/api/admin/cortes/' + idOf(futuro) + '/cancelar', 'admin');
        assert.equal(cancelled.status, 200);
        assert.equal((await call('PATCH', '/api/admin/cortes/' + idOf(futuro), 'admin', { alcance: 'General', motivo: 'Editado', fecha_inicio: iso(day), fecha_fin: iso(2 * day) })).status, 409);
        for (const path of ['/api/admin/cortes/x/cancelar', '/api/admin/cortes/999999/cancelar']) assert.equal((await call('PATCH', path, 'admin')).status, 404);
        for (const path of ['/api/admin/cortes/0', '/api/admin/cortes/999999']) assert.equal((await call('PATCH', path, 'admin', { alcance: 'General' })).status, 404);
        assert.equal((await call('PATCH', '/api/admin/cortes/' + idOf(general), 'admin', { alcance: 'Zona', motivo: 'Sin zona', fecha_inicio: iso(day), fecha_fin: iso(2 * day) })).status, 400);
        const edited = await call('PATCH', '/api/admin/cortes/' + idOf(general), 'admin', { alcance: 'General', motivo: 'Corte general reprogramado', fecha_inicio: iso(2 * day), fecha_fin: iso(3 * day) });
        assert.equal(edited.status, 200, JSON.stringify(edited.body));
        assert.equal(edited.body.corte.motivo, 'Corte general reprogramado');

        const publicList = await call('GET', '/api/cortes');
        assert.equal(publicList.status, 200);
        assert.deepEqual(publicList.body.cortes.map(c => c.motivo).sort((a, b) => a.localeCompare(b)),
            ['Corte general reprogramado', 'Mantenimiento de matriz', 'Reparación de tubería'], 'El listado público omite cancelados y finalizados.');
        assert.equal((await call('GET', '/api/cortes/12345', 'ana')).status, 400);
        assert.equal((await call('GET', '/api/cortes/900000003', 'ana')).status, 403);
        const mine = await call('GET', '/api/cortes/900000002', 'ana');
        assert.equal(mine.status, 200, JSON.stringify(mine.body));
        assert.deepEqual(mine.body.ubicacion, { distrito: 'Ate', zona: 'Sector 1' });
        assert.deepEqual(mine.body.cortes.map(c => c.motivo).sort((a, b) => a.localeCompare(b)),
            ['Corte general reprogramado', 'Mantenimiento de matriz'], 'El titular ve solo cortes vigentes de su zona y generales.');
        const admin = await call('GET', '/api/admin/cortes', 'admin');
        const estados = Object.fromEntries(admin.body.cortes.map(c => [c.motivo, c.estado]));
        assert.deepEqual(estados, { 'Mantenimiento de matriz': 'En proceso', 'Limpieza de reservorio': 'Cancelado',
            'Cambio de válvula': 'Finalizado', 'Corte general reprogramado': 'Programado', 'Reparación de tubería': 'Programado' });
        const meCuts = await call('GET', '/api/me/cortes', 'luis');
        assert.equal(meCuts.status, 200);
        assert.ok(meCuts.body.cortes.some(c => c.motivo === 'Reparación de tubería'));
        assert.ok(!meCuts.body.cortes.some(c => c.motivo === 'Mantenimiento de matriz'));
    });

    await t.test('atención al cliente: solicitud, filtros y respuesta notificada', async () => {
        const body = { categoria: 'Facturación', asunto: 'Consulta de recibo', descripcion: 'El monto de octubre parece alto.' };
        for (const [changes, message] of [[{ categoria: '' }, /categoría/], [{ asunto: '' }, /asunto/], [{ descripcion: 'corta' }, /al menos 10/],
            [{ descripcion: 'x'.repeat(2001) }, /demasiado larga/]]) {
            const response = await call('POST', '/api/atencion', 'ana', { ...body, ...changes });
            assert.equal(response.status, 400);
            assert.match(response.body.mensaje, message);
        }
        assert.equal((await call('POST', '/api/atencion', 'sinSuministro', body)).status, 401);
        const created = await call('POST', '/api/atencion', 'ana', body);
        assert.equal(created.status, 201);
        const id = created.body.solicitud.id_solicitud;
        await call('POST', '/api/atencion', 'luis', { ...body, categoria: 'Servicio', asunto: 'Baja presión' });
        assert.deepEqual((await call('GET', '/api/atencion', 'ana')).body.solicitudes.map(s => s.id_solicitud), [id]);

        assert.equal((await call('GET', '/api/admin/atencion?estado=Perdida', 'admin')).status, 400);
        assert.equal((await call('GET', '/api/admin/atencion?suministro=abc', 'admin')).status, 400);
        const filtered = await call('GET', '/api/admin/atencion?estado=Registrada&categoria=Facturación&suministro=90000000', 'admin');
        assert.equal(filtered.status, 200);
        assert.deepEqual(filtered.body.solicitudes.map(s => s.id_solicitud), [id]);
        assert.equal((await call('GET', '/api/admin/atencion?estado=Todos&categoria=Todos', 'admin')).body.solicitudes.length, 2);

        for (const [path, payload, status] of [['/api/admin/atencion/x', { estado: 'Cerrada' }, 404],
            ['/api/admin/atencion/' + id, { estado: 'Archivada' }, 400], ['/api/admin/atencion/' + id, { respuesta: 'x'.repeat(2001) }, 400],
            ['/api/admin/atencion/' + id, {}, 400], ['/api/admin/atencion/999999', { estado: 'Cerrada' }, 404]]) {
            assert.equal((await call('PATCH', path, 'admin', payload)).status, status, path + ' ' + JSON.stringify(payload));
        }
        const answered = await call('PATCH', '/api/admin/atencion/' + id, 'admin', { estado: 'Respondida', respuesta: 'Revisamos la lectura y es correcta.' });
        assert.equal(answered.status, 200, JSON.stringify(answered.body));
        assert.equal(answered.body.solicitud.estado, 'Respondida');
        assert.ok(notifications.some(n => n.id_suministro === data.supplies.ana && n.tipo === 'atencion'), 'La respuesta notifica al titular.');
        assert.ok(events.some(e => e.event === 'atencion:actualizada' && e.data.id === id));
    });

    await t.test('reportes administrativos y notificaciones visibles por titular', async () => {
        const users = await call('GET', '/api/admin/usuarios', 'admin');
        assert.equal(users.status, 200);
        const ana = users.body.usuarios.find(u => u.correo === 'ana@example.invalid');
        assert.equal(Number(ana.cantidad_recibos), 1);
        assert.equal(Number(ana.cantidad_pagos), 1);
        assert.equal((await call('GET', '/api/admin/usuarios', 'ana')).status, 403);
        for (const path of ['/api/admin/usuarios/x', '/api/admin/usuarios/999999']) assert.equal((await call('GET', path, 'admin')).status, 404);
        const detail = await call('GET', '/api/admin/usuarios/' + data.ids.ana, 'admin');
        assert.equal(detail.status, 200);
        assert.equal(detail.body.ultimos_recibos.length, 1);
        assert.equal(detail.body.ultimos_pagos[0].codigo_operacion, 'OP-FIXTURE-1');
        assert.equal(detail.body.ultimas_incidencias.length, 1);
        const summary = await call('GET', '/api/admin/resumen', 'admin');
        assert.equal(summary.status, 200);
        assert.equal(Number(summary.body.usuarios.total), 3);
        assert.equal(Number(summary.body.cortes.total), 5);
        assert.equal(summary.body.solicitudes.total, 2);
        assert.equal(summary.body.incidencias.revision, 1);

        const own = await pool.query(`INSERT INTO notificaciones(id_suministro,alcance,titulo,mensaje,tipo) VALUES
            ($1,'Usuario','Recibo emitido','Tu recibo de octubre está disponible.','recibo'),
            (NULL,'General','Aviso general','Corte programado en Lima.','corte'),
            ($2,'Usuario','Privada de Luis','No visible para Ana.','recibo') RETURNING id_notificacion`, [data.supplies.ana, data.supplies.luis]);
        const [mine, general, ajena] = own.rows.map(r => r.id_notificacion);
        const listed = await call('GET', '/api/notificaciones', 'ana');
        assert.equal(listed.status, 200);
        const ids = listed.body.notificaciones.map(n => n.id_notificacion);
        assert.ok(ids.includes(mine) && ids.includes(general) && !ids.includes(ajena));
        for (const id of ['x', ajena]) assert.equal((await call('PATCH', '/api/notificaciones/' + id + '/leida', 'ana')).status, 404);
        assert.equal((await call('PATCH', '/api/notificaciones/' + general + '/leida', 'ana')).status, 200);
        const after = await call('GET', '/api/notificaciones', 'ana');
        assert.equal(after.body.notificaciones.find(n => n.id_notificacion === general).leida, true);
        assert.equal((await call('GET', '/api/notificaciones', 'luis')).body.notificaciones.find(n => n.id_notificacion === general).leida, false,
            'Leer un aviso general no lo marca para otros titulares.');
    });

    await t.test('recibos y pagos: alcance del titular y filtros administrativos', async () => {
        assert.equal((await call('GET', '/api/pagos/900000003', 'ana')).status, 403);
        const payments = await call('GET', '/api/pagos/900000002', 'ana');
        assert.equal(payments.status, 200);
        assert.equal(payments.body.pagos[0].codigo_operacion, 'OP-FIXTURE-1');
        assert.equal((await call('GET', '/api/me/recibos', 'ana')).body.recibos.length, 1);
        assert.equal((await call('GET', '/api/me/pagos', 'ana')).body.pagos.length, 1);
        assert.equal((await call('GET', '/api/me/pagos', 'luis')).body.pagos.length, 0);
        assert.equal((await call('GET', '/api/admin/pagos?suministro=12a', 'admin')).status, 400);
        const filtered = await call('GET', '/api/admin/pagos?suministro=900000002&periodo=2026-10&metodo=Yape', 'admin');
        assert.equal(filtered.status, 200);
        assert.equal(filtered.body.pagos.length, 1);
        assert.equal((await call('GET', '/api/admin/pagos?metodo=Tarjeta', 'admin')).body.pagos.length, 0);

        const invalid = await call('POST', '/api/admin/recibos', 'admin', { numero_suministro: '9000', periodo: '2026-11' });
        assert.equal(invalid.status, 400);
        const created = await call('POST', '/api/admin/recibos', 'admin', { numero_suministro: '900000003', periodo: '2026-11',
            fecha_emision: '2026-11-01', fecha_vencimiento: '2026-11-20', monto: 38.2, consumo_m3: 10 });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const id = created.body.recibo.id_recibo;
        assert.ok(notifications.some(n => n.id_suministro === data.supplies.luis && n.tipo === 'recibo'));
        const edited = await call('PATCH', '/api/admin/recibos/' + id, 'admin', { numero_suministro: '900000003', periodo: '2026-11',
            fecha_emision: '2026-11-01', fecha_vencimiento: '2026-11-25', monto: 40, consumo_m3: 11 });
        assert.equal(edited.status, 200, JSON.stringify(edited.body));
        assert.equal(Number(edited.body.recibo.monto), 40);
        const annulled = await call('PATCH', '/api/admin/recibos/' + id + '/anular', 'admin');
        assert.equal(annulled.status, 200, JSON.stringify(annulled.body));
        assert.equal(annulled.body.recibo.estado, 'Anulado');
        assert.ok(events.some(e => e.to === 'suministro:' + data.supplies.luis && e.event === 'recibo:actualizado' && e.data.estado === 'Anulado'));
    });
});

test('cuenta compartida: ubicación administrada y sesión emitida tras verificar el correo', async t => {
    const { pool } = await nuevaBase('cuenta');
    t.after(() => pool.end());
    await pool.query(sql('init.sql'));
    await pool.query(sql('migrations/016_padron_titularidad.sql'));
    const data = await seed(pool);
    const { app, events } = fixtureApp(pool, data.users);
    const call = await serve(t, app);
    const path = '/api/admin/suministros/' + data.supplies.ana + '/ubicacion';
    assert.equal((await call('PATCH', path, 'ana', { distrito: 'Ate' })).status, 403);
    for (const [url, body, status] of [['/api/admin/suministros/x/ubicacion', {}, 404], [path, { distrito: 'x'.repeat(101) }, 400],
        [path, { zona: 'x'.repeat(151) }, 400], ['/api/admin/suministros/999999/ubicacion', { distrito: 'Lince' }, 404]]) {
        assert.equal((await call('PATCH', url, 'admin', body)).status, status, url);
    }
    await pool.query(`INSERT INTO cortes_servicio(alcance,distrito,zona,motivo,fecha_inicio,fecha_fin)
        VALUES('Zona','Lince','Sector 9','Renovación de redes',now(),now()+interval '1 day')`);
    const moved = await call('PATCH', path, 'admin', { distrito: '  Lince ', zona: 'Sector 9' });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.body.suministro, { id_suministro: data.supplies.ana, numero_suministro: '900000002', distrito: 'Lince', zona: 'Sector 9' });
    assert.ok(events.some(e => e.to === 'suministro:' + data.supplies.ana && e.event === 'perfil:actualizado'));
    const cuts = await call('GET', '/api/cortes/900000002', 'ana');
    assert.deepEqual(cuts.body.cortes.map(c => c.motivo), ['Renovación de redes'], 'Los cortes se recalculan con la nueva zona.');
    const cleared = await call('PATCH', path, 'admin', { distrito: '', zona: null });
    assert.deepEqual([cleared.body.suministro.distrito, cleared.body.suministro.zona], [null, null]);

    const issued = [];
    const issue = sessionIssuer(pool, fila => { issued.push(fila.id_usuario); return 'token-' + fila.id_usuario; });
    const session = await issue({ id_usuario: data.ids.ana, numero_suministro: '900000002' });
    assert.equal(session.token, 'token-' + data.ids.ana);
    assert.deepEqual(session.usuario, { id_usuario: data.ids.ana, correo: 'ana@example.invalid', rol: 'usuario' });
    assert.equal(await issue({ id_usuario: data.ids.ana, numero_suministro: '900000003' }), null, 'El suministro debe pertenecer a la cuenta.');
    assert.equal(await issue({ id_usuario: data.ids.admin, numero_suministro: '900000001' }), null, 'Un administrador no recibe sesión de titular.');
    await pool.query('UPDATE usuarios SET activo=false WHERE id_usuario=$1', [data.ids.luis]);
    assert.equal(await issue({ id_usuario: data.ids.luis, numero_suministro: '900000003' }), null, 'Una cuenta inactiva no recibe sesión.');
    assert.deepEqual(issued, [data.ids.ana]);
});

test('un fallo de PostgreSQL responde 500 genérico sin filtrar el error', async t => {
    const failing = { query: async () => { throw Object.assign(new Error('relación secreta inexistente'), { code: '42P01' }); },
        connect: async () => { throw Object.assign(new Error('sin conexión'), { code: '08006' }); } };
    const users = { admin: { id_usuario: 1, rol: 'admin', id_suministro: 1, numero_suministro: '900000001' },
        ana: { id_usuario: 2, rol: 'usuario', id_suministro: 2, numero_suministro: '900000002' } };
    const { app } = fixtureApp(failing, users);
    const call = await serve(t, app);
    const silenced = t.mock.method(console, 'error', () => {});
    const incidencia = { tipo: 'Fuga', descripcion: 'Descripción suficientemente larga', referencia: 'Esquina' };
    const corte = { alcance: 'General', motivo: 'Mantenimiento', fecha_inicio: '2026-12-01T08:00:00Z', fecha_fin: '2026-12-01T12:00:00Z' };
    const routes = [['GET', '/api/incidencias/900000002', 'ana'], ['GET', '/api/incidencias/1/foto', 'ana'],
        ['POST', '/api/incidencias', 'ana', incidencia], ['GET', '/api/cortes'], ['GET', '/api/cortes/900000002', 'ana'],
        ['GET', '/api/admin/cortes', 'admin'], ['POST', '/api/admin/cortes', 'admin', corte], ['PATCH', '/api/admin/cortes/1/cancelar', 'admin'],
        ['PATCH', '/api/admin/cortes/1', 'admin', corte], ['GET', '/api/admin/incidencias', 'admin'], ['GET', '/api/admin/incidencias/1/foto', 'admin'],
        ['POST', '/api/atencion', 'ana', { categoria: 'Servicio', asunto: 'Consulta', descripcion: 'Descripción suficiente' }],
        ['GET', '/api/atencion', 'ana'], ['GET', '/api/admin/atencion', 'admin'], ['PATCH', '/api/admin/atencion/1', 'admin', { estado: 'Cerrada' }],
        ['GET', '/api/me/incidencias', 'ana'], ['GET', '/api/me/cortes', 'ana'], ['GET', '/api/admin/usuarios', 'admin'],
        ['GET', '/api/admin/usuarios/1', 'admin'], ['GET', '/api/admin/resumen', 'admin'], ['GET', '/api/notificaciones', 'ana'],
        ['PATCH', '/api/notificaciones/1/leida', 'ana'], ['GET', '/api/recibos/900000002', 'ana'], ['GET', '/api/pagos/900000002', 'ana'],
        ['GET', '/api/admin/pagos', 'admin'], ['GET', '/api/me/recibos', 'ana'], ['GET', '/api/me/pagos', 'ana'],
        ['PATCH', '/api/admin/suministros/1/ubicacion', 'admin', { distrito: 'Ate' }]];
    for (const [method, path, user, body] of routes) {
        const response = await call(method, path, user, body);
        assert.equal(response.status, 500, method + ' ' + path);
        assert.doesNotMatch(JSON.stringify(response.body), /secreta|42P01|sin conexión/, 'El cliente no recibe detalles internos: ' + path);
    }
    assert.ok(silenced.mock.calls.length >= routes.length - 4, 'Cada fallo deja un registro de servidor.');
    for (const call of silenced.mock.calls) assert.doesNotMatch(JSON.stringify(call.arguments), /relación secreta/, 'El registro solo incluye el código.');
});
