'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseEnv } = require('node:util');
const { createSupplyOwnership, isEmail } = require('../Backend/supply-ownership');

const container = 'hidro-feria-titularidad-db-2026';
const database = 'hm_feria_titularidad_2026';
const user = 'hm_feria';
const purposes = ['hidro-feria-titularidad-2026', 'titularidad-feria-local-2026'];
const migration = '016_padron_titularidad.sql';
const tables = [
    'correo_outbox', 'registros_correo_envios', 'registros_correo_pendientes',
    'desafios_2fa', 'usuario_2fa_recuperacion', 'usuario_2fa', 'recuperacion_clave_outbox',
    'recuperaciones_clave', 'recuperacion_clave_limites', 'eventos_pago_proveedor',
    'operaciones_pago_historial', 'operaciones_pago', 'control_piloto_yape', 'pagos',
    'push_entregas', 'push_dispositivos', 'notificaciones_lecturas', 'notificaciones',
    'incidencia_cambios', 'incidencia_eventos', 'incidencias', 'cortes_suministros',
    'cortes_servicio', 'solicitudes_atencion', 'recibos', 'padron_auditoria',
    'padron_suministros', 'suministros', 'usuarios'
].map(table => 'public.' + table);
const idOfEnv = env => env.HIDRO_FERIA_RESET_ID;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const quoted = value => "'" + String(value).replaceAll("'", "''") + "'";

// Binario de Docker en una ruta fija del sistema: no depende del PATH heredado.
function dockerBinary() {
    const found = ['/usr/bin/docker', '/usr/local/bin/docker'].find(file => fs.existsSync(file));
    if (!found) throw Error('No se encontró Docker en /usr/bin ni /usr/local/bin.');
    return found;
}

function docker(args, { input, output = 'pipe' } = {}) {
    const result = spawnSync(dockerBinary(), ['--host', 'unix:///var/run/docker.sock', ...args],
        { stdio: [input === undefined ? 'ignore' : 'pipe', output, 'pipe'], input, maxBuffer: 8 * 1024 * 1024 });
    if (result.status !== 0) {
        const detail = result.stderr?.toString() || result.error?.code || '';
        if (detail.includes('permission denied')) throw Error('Docker local requiere acceso al socket.');
        throw Error('Falló la operación PostgreSQL/Docker local: ' + args.slice(0, 3).join(' '));
    }
    return result.stdout?.toString().trim();
}

function runSql(sql, target = database) {
    return docker(['exec', '-i', container, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', user, '-d', target], { input: sql });
}

function privateConfig(dir) {
    assert.equal(process.env.NODE_ENV === 'production', false, 'El entorno es de producción.');
    for (const [location, expected] of [[dir, 0o700], [path.join(dir, '.env.feria'), 0o600]]) {
        const state = fs.lstatSync(location);
        assert.equal(state.uid, process.getuid(), 'La configuración debe pertenecer al operador.');
        assert.equal(state.mode & 0o777, expected, 'Protege los permisos del directorio y del archivo privado.');
        assert.ok(!state.isSymbolicLink(), 'Usa rutas directas a la configuración.');
    }
    const env = parseEnv(fs.readFileSync(path.join(dir, '.env.feria'), 'utf8'));
    assert.match(idOfEnv(env), uuid, 'Identificador privado de demostración inválido.');
    assert.equal(env.SUPPLY_OWNERSHIP_DEMO, '1');
    assert.ok(createSupplyOwnership(env).enabled, 'Falta la clave independiente del padrón.');
    assert.ok(env.HIDRO_FERIA_ADMIN_PASSWORD?.length >= 16, 'Falta contraseña administrativa privada.');
    assert.ok(isEmail(env.HIDRO_FERIA_ADMIN_EMAIL || ''), 'Falta el correo administrativo.');
    return env;
}

function checkTarget() {
    const info = docker(['inspect', '--format',
        '{{.State.Running}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "pe.hidromejora.purpose"}}|{{range (index .NetworkSettings.Ports "5432/tcp")}}{{.HostIp}}:{{.HostPort}}{{end}}',
        container]);
    assert.equal(info, ['true', ...purposes, '127.0.0.1:55483'].join('|'), 'Contenedor local inesperado.');
    assert.equal(runSql('SELECT current_database()'), database, 'Base inesperada.');
}

function guard(env) {
    return `DO $guard$ BEGIN
        IF current_database() <> '${database}' OR
           NOT EXISTS (SELECT 1 FROM feria_local.destino WHERE id=${quoted(idOfEnv(env))})
        THEN RAISE EXCEPTION 'Destino local no autorizado'; END IF;
    END $guard$;`;
}

const admin = '989999999';
function prepare(env) {
    if (runSql("SELECT to_regclass('public.padron_suministros')") === '') {
        runSql(fs.readFileSync(path.join(__dirname, '../Base-de-Datos/migrations', migration), 'utf8'));
    }
    if (runSql("SELECT to_regclass('feria_local.destino')")) {
        runSql(guard(env));
        console.log('Marcador privado de demostración confirmado.');
        return;
    }
    runSql(`BEGIN;
        LOCK TABLE public.usuarios,public.suministros,public.registros_correo_pendientes IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM public.usuarios) OR EXISTS (SELECT 1 FROM public.suministros)
                OR EXISTS (SELECT 1 FROM public.registros_correo_pendientes) THEN
                RAISE EXCEPTION 'Solo se inicializa una base de demostración nueva';
            END IF;
        END $$;
        CREATE SCHEMA feria_local;
        REVOKE ALL ON SCHEMA feria_local FROM PUBLIC;
        CREATE TABLE feria_local.destino (id uuid PRIMARY KEY);
        INSERT INTO feria_local.destino VALUES (${quoted(idOfEnv(env))});
        WITH u AS (
            INSERT INTO public.usuarios(correo,clave_hash) VALUES ('fixture-anterior@example.invalid','no-utilizable') RETURNING id_usuario
        ) INSERT INTO public.suministros(numero_suministro,id_usuario) SELECT '100000001',id_usuario FROM u;
        INSERT INTO public.recibos(id_suministro,periodo,fecha_emision,fecha_vencimiento,monto,consumo_m3,estado)
            SELECT id_suministro,'2026-08','2026-08-01','2026-08-28',38.00,10,'Vencido' FROM public.suministros;
        INSERT INTO public.incidencias(id_suministro,tipo,descripcion)
            SELECT id_suministro,'Fuga de agua','Fixture sintético previo al reinicio' FROM public.suministros;
        INSERT INTO public.registros_correo_pendientes(id,correo,numero_suministro,clave_hash,codigo_hash,codigo_vence_en)
            VALUES (gen_random_uuid(),'pendiente-anterior@example.invalid','100000002','no-utilizable',repeat('0',64),now());
        COMMIT;`);
    console.log('Base de uso exclusivo identificada y carga anterior de ensayo preparada.');
}

function prepareTests(env) {
    runSql(guard(env));
    runSql(`REVOKE CONNECT ON DATABASE ${database} FROM PUBLIC;
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='hm_fixture') THEN
                CREATE ROLE hm_fixture LOGIN CREATEDB PASSWORD 'fixture-only-not-production';
            END IF;
        END $$;
        ALTER ROLE hm_fixture CREATEROLE;`);
    if (runSql("SELECT 1 FROM pg_database WHERE datname='hm_email_test'") !== '1') {
        runSql('CREATE DATABASE hm_email_test OWNER hm_fixture');
    }
    console.log('Base matriz de pruebas separada lista en el clúster local.');
}

function counts(target = database) {
    return runSql(tables.map(table => `SELECT '${table}' || '=' || count(*) FROM ${table};`).join('\n'), target);
}

function backup(dir, env) {
    runSql(guard(env));
    const filename = path.join(dir, 'antes-reinicio.dump');
    const fd = fs.openSync(filename, 'wx', 0o600);
    try {
        docker(['exec', container, 'pg_dump', '-Fc', '-U', user, '-d', database], { output: fd });
    } finally {
        fs.closeSync(fd);
    }
    const dump = fs.readFileSync(filename);
    const sha256 = crypto.createHash('sha256').update(dump).digest('hex');
    const toc = docker(['exec', '-i', container, 'pg_restore', '--list'], { input: dump });
    assert.ok(toc.includes('TABLE DATA public usuarios'), 'Respaldo incompleto.');
    const verificationDb = 'hm_feria_verifica_' + crypto.randomBytes(6).toString('hex');
    docker(['exec', container, 'createdb', '-U', user, verificationDb]);
    docker(['exec', '-i', container, 'pg_restore', '--exit-on-error', '--single-transaction', '-U', user, '-d', verificationDb], { input: dump });
    assert.ok(runSql('SELECT id FROM feria_local.destino', verificationDb) === idOfEnv(env), 'La marca restaurada no coincide.');
    const restored = counts(verificationDb);
    assert.equal(counts(), restored, 'Recuentos del respaldo distintos tras restaurar.');
    return { sha256, bytes: dump.length, verificationDb, restored };
}

const owners = ['Juan Pérez', 'María López', 'Carlos Ruiz', 'Ana Torres', 'Luis García',
    'Rosa Díaz', 'Pedro Castro', 'Elena Ramos', 'Miguel Vega', 'Lucía Rojas'];

function updateOwners(env, pairsFile) {
    const info = fs.lstatSync(pairsFile);
    assert.ok(info.isFile() && info.uid === process.getuid() && (info.mode & 0o077) === 0,
        'La tabla de pares debe ser un archivo privado del operador.');
    const [header, ...rows] = fs.readFileSync(pairsFile, 'utf8').trimEnd().split('\n');
    assert.ok(header === 'suministro\tdni' && rows.length === owners.length &&
        rows.every(row => /^[0-9]{9}\t[0-9]{8}$/.test(row)), 'La tabla no contiene los diez pares esperados.');
    assert.equal(new Set(rows.map(row => row.slice(0, 9))).size, owners.length);
    const ownership = createSupplyOwnership(env);
    const changes = rows.map((row, index) => {
        const [supply, dni] = row.split('\t');
        const digest = ownership.digest(supply, dni).toString('hex');
        return '(' + [quoted(supply), "decode('" + digest + "', 'hex')", quoted(owners[index])].join(',') + ')';
    });
    const count = runSql(`BEGIN;
        SET LOCAL lock_timeout='3s';
        ${guard(env)}
        CREATE TEMP TABLE nombres (suministro text PRIMARY KEY, dni_hmac bytea, titular text) ON COMMIT DROP;
        INSERT INTO nombres VALUES ${changes.join(',')};
        LOCK TABLE public.padron_suministros IN SHARE ROW EXCLUSIVE MODE;
        DO $$ BEGIN
            IF (SELECT count(*) FROM public.padron_suministros p JOIN nombres n
                ON p.numero_suministro=n.suministro AND p.dni_hmac=n.dni_hmac WHERE p.sintetico) <> 10
            THEN RAISE EXCEPTION 'El padrón no coincide con los diez pares privados'; END IF;
        END $$;
        WITH cambios AS (
            UPDATE public.padron_suministros p SET titular=n.titular FROM nombres n
            WHERE p.numero_suministro=n.suministro AND p.titular IS DISTINCT FROM n.titular
            RETURNING p.numero_suministro
        ), auditoria AS (
            INSERT INTO public.padron_auditoria(numero_suministro,accion,cambios)
            SELECT numero_suministro,'edicion',ARRAY['titular'] FROM cambios
            RETURNING 1
        ) SELECT count(*) FROM auditoria;
        COMMIT;`);
    console.log('Diez pares comprobados. Titulares actualizados: ' + count + '.');
}

function generate() {
    const districts = ['Ate', 'Comas', 'Rímac', 'Independencia', 'Los Olivos', 'San Luis',
        'El Agustino', 'Chorrillos', 'Breña', 'Pueblo Libre'];
    const numbers = new Set([admin, '100000001', '100000002']);
    const ids = new Set();
    function unique(set, min, max) {
        let value;
        do { value = String(crypto.randomInt(min, max)); } while (set.has(value));
        set.add(value);
        return value;
    }

    return districts.map((district, i) => ({
        supply: unique(numbers, 100000000, 1000000000),
        dni: unique(ids, 10000000, 100000000),
        owner: owners[i],
        district,
        zone: 'Sector demostrativo ' + (i + 1),
        consumption: 9 + i
    }));
}

function reset(dir, env) {
    checkTarget();
    const runDir = fs.mkdtempSync(path.join(dir, 'ejecucion-'));
    const evidence = backup(runDir, env);
    const ownership = createSupplyOwnership(env);
    const entries = generate();
    const pairs = 'suministro\tdni\n' + entries.map(({ supply, dni }) => supply + '\t' + dni).join('\n') + '\n';
    fs.writeFileSync(path.join(runDir, 'pares-exposicion.tsv'), pairs, { flag: 'wx', mode: 0o600 });

    const statements = entries.flatMap(({ supply, dni, owner, district, zone, consumption }, i) => {
        const hash = "decode('" + ownership.digest(supply, dni).toString('hex') + "','hex')";
        const number = quoted(supply);
        const location = [district, zone].map(quoted).join(',');
        return [
            `INSERT INTO public.padron_suministros(numero_suministro,dni_hmac,titular,distrito,zona,sintetico,consumo_referencial_m3,facturacion_referencial)
                VALUES (${number},${hash},${quoted(owner)},${location},true,${consumption},${(12 + 2.6 * consumption).toFixed(2)});`,
            `INSERT INTO public.padron_auditoria(numero_suministro,accion) VALUES (${number},'carga_demo');`,
            `INSERT INTO public.suministros(numero_suministro,distrito,zona) VALUES (${number},${location});`,
            `INSERT INTO public.recibos(id_suministro,periodo,fecha_emision,fecha_vencimiento,monto,consumo_m3,estado)
                SELECT s.id_suministro,to_char(m.mes,'YYYY-MM'),m.mes,m.mes+26,
                    round(12+2.6*(${consumption}+m.ajuste),2),${consumption}+m.ajuste,
                    CASE WHEN m.ajuste=0 THEN 'Pendiente' ELSE 'Pagado' END
                FROM public.suministros s CROSS JOIN (VALUES (DATE '2026-09-01',-2),(DATE '2026-10-01',1),
                    (DATE '2026-11-01',0)) m(mes,ajuste) WHERE s.numero_suministro=${number};`,
            `INSERT INTO public.incidencias(id_suministro,tipo,descripcion,estado,fecha_registro)
                SELECT id_suministro,${quoted(['Fuga de agua', 'Baja presión', 'Falta de agua'][i % 3])},
                    'Incidencia de práctica sin dirección ni persona real',${quoted(['Registrada', 'En revisión', 'Resuelta'][i % 3])},
                    DATE '2026-11-02'+${i} FROM public.suministros WHERE numero_suministro=${number};`
        ];
    });
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = 'scrypt$' + salt + '$' + crypto.scryptSync(env.HIDRO_FERIA_ADMIN_PASSWORD, salt, 64).toString('hex');
    runSql(`BEGIN;
        SET LOCAL lock_timeout='3s';
        ${guard(env)}
        ALTER TABLE public.incidencia_eventos DISABLE TRIGGER proteger_evento_incidencia_truncate;
        ALTER TABLE public.incidencia_cambios DISABLE TRIGGER proteger_cambio_incidencia_truncate;
        TRUNCATE ${tables.join(',')};
        ALTER TABLE public.incidencia_eventos ENABLE TRIGGER proteger_evento_incidencia_truncate;
        ALTER TABLE public.incidencia_cambios ENABLE TRIGGER proteger_cambio_incidencia_truncate;
        WITH u AS (
            INSERT INTO public.usuarios(correo,clave_hash,rol)
            VALUES (${quoted(env.HIDRO_FERIA_ADMIN_EMAIL)},${quoted(passwordHash)},'admin') RETURNING id_usuario
        ) INSERT INTO public.suministros(numero_suministro,id_usuario) SELECT '${admin}',id_usuario FROM u;
        ${statements.join('\n')}
        INSERT INTO public.pagos(id_recibo,monto,metodo,codigo_operacion,fecha_pago)
            SELECT id_recibo,monto,'Ventanilla','DEMO-'||id_recibo,fecha_vencimiento-2
            FROM public.recibos WHERE estado='Pagado';
        DO $$ BEGIN
            IF (SELECT count(*) FROM public.padron_suministros WHERE sintetico AND habilitado AND contacto_autorizado IS NULL)<>10
            OR (SELECT count(*) FROM public.suministros WHERE id_usuario IS NULL)<>10
            OR (SELECT count(*) FROM public.usuarios WHERE rol='admin')<>1
            OR (SELECT count(*) FROM public.recibos)<>30
            OR (SELECT count(*) FROM public.incidencias)<>10
            THEN RAISE EXCEPTION 'Carga de demostración incompleta'; END IF;
        END $$;
        COMMIT;`);
    const record = { ...evidence, database, container, after: counts(), completedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(runDir, 'verificacion-reinicio.json'), JSON.stringify(record, null, 2) + '\n',
        { flag: 'wx', mode: 0o600 });
    console.log('Directorio privado: ' + runDir);
    console.log('Respaldo restaurado y verificado. Reinicio confirmado: 10 suministros, 30 recibos, 10 incidencias y 1 administrador.');
}

try {
    const [command, privateDir, pairsFile] = process.argv.slice(2);
    assert.ok(['prepare', 'reset', 'prepare-tests', 'nombres'].includes(command) && privateDir && path.isAbsolute(privateDir),
        'Indica prepare, reset, prepare-tests o nombres y la ruta absoluta del directorio privado.');
    const env = privateConfig(privateDir);
    checkTarget();
    if (command === 'prepare') prepare(env);
    else if (command === 'prepare-tests') prepareTests(env);
    else if (command === 'nombres') {
        assert.ok(pairsFile && path.isAbsolute(pairsFile), 'Falta la ruta absoluta de la tabla privada.');
        updateOwners(env, pairsFile);
    } else reset(privateDir, env);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
