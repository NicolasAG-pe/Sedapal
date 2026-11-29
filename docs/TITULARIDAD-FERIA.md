# Titularidad y entorno de la feria

La migración `016_padron_titularidad.sql` incorpora un padrón independiente. Los diez suministros de la feria están disponibles para que cada participante elija su correo y contraseña. Fuera del modo de demostración el correo debe coincidir con el contacto autorizado del padrón y superar el OTP existente. El modo de demostración requiere `SUPPLY_OWNERSHIP_DEMO=1`, un entorno distinto de `production` y una fila marcada como sintética.

## Contrato

| Operación | Entrada y efecto |
|---|---|
| `POST /api/auth/otp/register` | `solicitud_id` UUID v4, `numero_suministro`, `dni`, `correo`, `password`, `password_confirmacion`. Mantiene `X-Hidro-Auth-Contract: otp-outbox-v1`. Un par inválido, suministro ocupado o contacto no autorizado devuelve 409 genérico. |
| `POST /api/auth/verify-email` | `registro_id` y OTP de seis dígitos. Vincula la cuenta y emite la sesión existente. Estado, reenvío y límites conservan el contrato de la outbox. |
| `POST /api/auth/login` | Suministro, DNI y contraseña para usuarios. El panel usa las credenciales administrativas existentes y solicita el segundo factor cuando está activo. |
| `POST /api/auth/password-recovery/request` | Usuario con `solicitud_id`, suministro y DNI. El correo verificado se resuelve internamente. El panel envía `tipo: "admin"` con correo y UUID para la recuperación administrativa. |
| `POST /api/auth/password-recovery/verify` y `complete` | Código de ocho dígitos y 2FA si corresponde, seguidos de permiso de uso único y nueva contraseña confirmada. PostgreSQL invalida los JWT anteriores al cambiar la contraseña. |
| `GET/POST /api/admin/padron`, `PATCH /api/admin/padron/:suministro`, `GET /api/admin/padron/:suministro/auditoria` | Búsqueda, paginación, alta, actualización y auditoría. Al desvincular se bloquea el suministro y se revoca el acceso de la cuenta. El alta y los cambios requieren 2FA administrativo. |

## Base local, respaldo y reinicio

El único destino del comando de reinicio es `hm_feria_titularidad_2026` en el contenedor `hidro-feria-titularidad-db-2026`, puerto `127.0.0.1:55483`. Comprueba etiquetas de Docker, puerto, nombre de base y marcador privado. Detén solo los procesos de esta demostración antes de reiniciar su base.

Prepara un directorio fuera del repositorio con permisos 0700 y su archivo `.env.feria` con permisos 0600. Incluye `HIDRO_FERIA_DB_PASSWORD`, `HIDRO_FERIA_RESET_ID` (UUID independiente), `SUPPLY_OWNERSHIP_KEY` (32 bytes Base64), `SUPPLY_OWNERSHIP_DEMO=1`, `HIDRO_FERIA_ADMIN_EMAIL` y `HIDRO_FERIA_ADMIN_PASSWORD` (al menos 16 caracteres). El reinicio aprovisiona la cuenta del panel con suministro administrativo `989999999`.

```bash
docker compose --env-file "$FERIA_DIR/.env.feria" -f compose.feria.yaml up -d --wait
node scripts/feria-titularidad.cjs prepare "$FERIA_DIR"
node scripts/feria-titularidad.cjs reset "$FERIA_DIR"
```

`prepare` instala el marcador en un clúster dedicado nuevo y carga un antecedente sintético para ensayar la restauración. `reset` escribe un archivo `pg_dump -Fc`, verifica su índice y SHA-256, lo restaura a una segunda base y compara el marcador y los recuentos. Después limpia las dependencias en una sola transacción. Reactiva los disparadores de historial antes de sembrar las nuevas incidencias y conserva las secuencias. Cada intento deja una carpeta privada con sus propios archivos. Usa los pares de un intento que contenga `verificacion-reinicio.json`.

La carga final contiene un administrador, diez suministros sin cuenta y 30 recibos con consumo, veinte pagos sintéticos y diez incidencias. Los recibos con estado pagado tienen un pago asociado. La contraseña administrativa, las claves y los pares quedan fuera de Git.

## Abrir la demostración en esta máquina

Con PostgreSQL iniciado y el archivo privado `.env.runtime` de esta ejecución, inicia la API y el trabajador de recuperación con los comandos del apartado Ubuntu. Si vas a ensayar en loopback sin Nginx, construye ambos clientes para el puerto de la API y sirve cada raíz en un proceso independiente.

```bash
API_BASE_URL=http://127.0.0.1:8286 npm run build:web
API_BASE_URL=http://127.0.0.1:8286 npm run build:admin
python3 -m http.server 8287 --bind 127.0.0.1 --directory artifacts/web/client
python3 -m http.server 8288 --bind 127.0.0.1 --directory artifacts/web/admin
```

Abre el cliente en `http://127.0.0.1:8287` y el panel en `http://127.0.0.1:8288`. La configuración de la feria acepta esos dos orígenes.

## Ubuntu Server

### Ejecutar la demostración en un servidor autorizado

1. Usa PostgreSQL 18 y Node.js 22. Confirma los puertos libres, identifica la máquina y el Docker local. Para una instalación nueva del laboratorio, descarga previamente la imagen `postgres:18`. Lleva el checkout local y la configuración fuera del árbol Git. Repón el entorno con el bloque anterior si se requiere una carga nueva. Si trasladas la base existente, restaura su copia en un destino exclusivo, verifica los pares y conserva la misma clave de titularidad.
2. Instala las dependencias de este checkout con `npm ci` y `npm --prefix Backend ci`. Prepara `.env.runtime` privada con `NODE_ENV=development`, `HIDRO_API_BIND_HOST=127.0.0.1`, `PORT=8286`, `DATABASE_URL` local, `SUPPLY_OWNERSHIP_KEY` igual a la de la carga y `SUPPLY_OWNERSHIP_DEMO=1`. Usa claves independientes para JWT, OTP, outbox, TOTP y recuperación. Conserva la configuración autorizada de Gmail o Resend. Para el panel activa `TOTP_ADMIN_ENROLLMENT_ENABLED=1` y configura `TOTP_ENCRYPTION_KEY`.
3. Configura `EMAIL_REGISTRATION_ENABLED=1`, `EMAIL_WORKER_ENABLED=1` y `EMAIL_WORKER_SHARED_CONTAINER=1` para el supervisor de correo de registro. Configura el URL y nombre esperado del worker en la base de feria. El worker de recuperación es un proceso aparte y requiere `PASSWORD_RECOVERY_ENABLED=1`, `PASSWORD_RECOVERY_WORKER_ENABLED=1`, su URL/base esperada y las claves de recuperación. Ambos conservan el proveedor y el formato de la outbox.
4. Inicia ambos servicios como unidades distintas de systemd, bajo el usuario operativo, con `WorkingDirectory` en este checkout. Cada unidad debe usar `Restart=on-failure` y un `ExecStart` con rutas absolutas equivalente a estos comandos.

   ```bash
   node --env-file="$FERIA_DIR/.env.runtime" Backend/start.cjs
   node --env-file="$FERIA_DIR/.env.runtime" Backend/workers/password-recovery.cjs --run
   ```

5. Genera las dos raíces estáticas y configura Nginx con hosts HTTPS separados para cliente y panel. El frontend y panel usan el mismo origen que su proxy a la API. Incluye los orígenes autorizados de cliente, panel y Capacitor en `CORS_ALLOWED_ORIGINS`.

   ```bash
   API_BASE_URL= npm run build:web
   API_BASE_URL= npm run build:admin
   ```

   Sirve `artifacts/web/client` y `artifacts/web/admin` en sus respectivos hosts. En cada bloque TLS conserva estos destinos y el fallback SPA. Ajusta el certificado y los nombres de host al servidor autorizado.

   ```nginx
   location / { try_files $uri $uri/ /index.html; }
   location = /index.html { add_header Cache-Control "no-store"; }
   location /api/ {
       client_max_body_size 3m;
       proxy_pass http://127.0.0.1:8286;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   location /socket.io/ {
       proxy_pass http://127.0.0.1:8286;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header X-Forwarded-For $remote_addr;
   }
   ```

6. Comprueba `nginx -t`, `/api/health`, `/api/auth/capabilities` y el listado protegido del padrón. En una instalación nueva, configura 2FA en **Mi cuenta** del panel y conserva sus códigos de recuperación privadamente. La cuenta de la feria ya tiene 2FA activado. Su material de incorporación está en el directorio privado. Android requiere el origen HTTPS de la feria en `API_BASE_URL` al ejecutar `npm run cap:sync`. Un emulador local de desarrollo puede usar `http://10.0.2.2:8286` con una API accesible para el emulador. Conviene reservar los diez pares para la exposición y ensayar el primer envío real con un suministro adicional en otra base autorizada.

### Actualizar una instalación existente

Aplica este procedimiento solo tras autorización del destino. El reinicio de feria queda excluido del procedimiento. Haz y restaura primero un respaldo del destino en un entorno autorizado. Revisa las migraciones existentes, especialmente 006, 007, 011 y 013, y ejecuta 016 con el rol migrador durante la ventana acordada.

```bash
psql --dbname=service=hidro_migracion -v ON_ERROR_STOP=1 \
  -f Base-de-Datos/migrations/016_padron_titularidad.sql
```

Configura `NODE_ENV=production`, `SUPPLY_OWNERSHIP_DEMO=0` y una clave independiente custodiada. Conserva las claves JWT, OTP, outbox y TOTP vigentes si conservas usuarios y colas. Carga el padrón real con el DNI por el canal de alta protegido y los contactos autorizados establecidos por el operador. Para cuentas existentes, la migración conserva el vínculo y las credenciales. Completa el padrón de esas cuentas antes de abrir el login nuevo. Los registros OTP anteriores a 016 requieren iniciar otra solicitud. Coordina la sustitución de clientes y API durante la ventana, porque el cliente anterior no envía DNI.

Si usas Auth separado, ejecuta 016 después de provisionar `hm_auth` y aplicar 015 en el perfil que lo requiere. Mantén las rutas de padrón en Gateway y el secreto de titularidad exclusivamente en Auth. Comprueba `/ready`, registro, login, 2FA y recuperación a través de la entrada pública. Usa roles de ejecución sin privilegios de migración. Ante un fallo, pausa nuevas altas, recupera las versiones compatibles de API y clientes y verifica el acceso sobre la base restaurada antes de reabrir el tráfico.

## Reproducir pruebas

```bash
npm test
HIDRO_TEST_ISOLATED_DB=1 HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:integration
HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:password-recovery
HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:password-recovery:e2e
API_BASE_URL=http://10.0.2.2:8286 npm run cap:sync
npm run android:gradle -- --offline :app:assembleDebug :app:testDebugUnitTest
```

El puerto de pruebas se provisiona con `node scripts/feria-titularidad.cjs prepare-tests "$FERIA_DIR"`. El usuario de fixture trabaja en bases hijas y no puede conectarse a la base de demostración. Para Chromium se puede indicar un Playwright ya instalado en `HIDRO_PLAYWRIGHT_MODULE` y su binario en `HIDRO_CHROMIUM_EXECUTABLE`. Las pruebas usan correo simulado.

[SDD de titularidad](../specs/009-titularidad-suministros/spec.md)

## Evidencia de la ejecución local

La base de feria se creó con un antecedente sintético para ensayar el reinicio. La copia de 117 016 bytes se restauró a una segunda base del mismo clúster y se compararon el marcador y los recuentos de las 29 tablas operativas y de seguridad. El SHA-256 de la copia verificada es `7e2a07e8f587394180b792b66d4ce4ac009f8eef40b4b5dff430b6015a890e49`. La prueba de arranque confirmó diez suministros disponibles, una cuenta administrativa con 2FA y colas vacías.

| Comprobación | Resultado |
|---|---|
| Unidad y contrato | 221 pasaron |
| Integración PostgreSQL 18 | 97 pasaron, 1 escenario histórico de recibos omitido por la suite |
| Recuperación y esquema | 17 pasaron |
| Chromium | Registro, OTP, login y cierre, recuperación y padrón con 2FA. Flujos ejecutados con proveedor simulado |
| Android | Runtime Capacitor verificado, APK debug compilada y 4 pruebas Java pasaron |

La prueba en dispositivo y la entrega real del OTP quedan fuera de la evidencia local. La APK debug usa un origen de emulador. El informe de reinicio, los pares, el acceso administrativo y la configuración ejecutable están en el directorio privado de la feria.
