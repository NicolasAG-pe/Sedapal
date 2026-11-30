# Titularidad y entorno de demostración

La migración `016_padron_titularidad.sql` incorpora el padrón independiente. La migración `018_correo_autogestionado.sql` añade una política por suministro. Las altas nuevas sin contacto autorizado permiten elegir correo, salvo que el administrador desmarque esa opción. Si existe un contacto autorizado, en producción prevalece y el OTP solo se envía a ese contacto. Los titulares previamente cargados conservan su política. El administrador puede habilitar la elección de correo en filas disponibles usando el panel. El modo de demostración sigue limitado a filas sintéticas y entornos distintos de producción.

Si otra persona conoce el suministro y DNI de un titular habilitado para elegir correo, puede intentar registrar esa cuenta con un buzón propio. El OTP comprueba el acceso al buzón, no la identidad del titular. Mantén un contacto autorizado para suministros que requieran una verificación adicional.

## Contrato

| Operación | Entrada y efecto |
|---|---|
| `POST /api/auth/registration-eligibility` | Suministro y DNI en el cuerpo. Devuelve solo el estado y usa el mismo 409 ante combinaciones incorrectas o suministros indisponibles. |
| `POST /api/auth/otp/register` | `solicitud_id` UUID v4, `numero_suministro`, `dni`, `correo`, `password`, `password_confirmacion`. Mantiene `X-Hidro-Auth-Contract: otp-outbox-v1`. Un par inválido, suministro ocupado o contacto no autorizado devuelve 409 genérico. |
| `POST /api/auth/verify-email` | `registro_id` y OTP de seis dígitos. Vincula la cuenta y emite la sesión existente. Estado, reenvío y límites conservan el contrato de la outbox. |
| `POST /api/auth/login` | Suministro, DNI y contraseña para usuarios. Solo admite clientes. |
| `POST /api/auth/admin/login` | Código administrativo y contraseña. Devuelve un desafío obligatorio para completar el segundo factor. |
| `POST /api/auth/password-recovery/request` | Usuario con `solicitud_id`, suministro y DNI. El correo verificado se resuelve internamente. El panel envía `tipo: "admin"` con correo y UUID para la recuperación administrativa. |
| `POST /api/auth/password-recovery/verify` y `complete` | Código de ocho dígitos y 2FA si corresponde, seguidos de permiso de uso único y nueva contraseña confirmada. PostgreSQL invalida los JWT anteriores al cambiar la contraseña. |
| `GET/POST /api/admin/padron`, `POST /api/admin/padron/buscar`, `PATCH /api/admin/padron/:suministro`, `GET /api/admin/padron/:suministro/auditoria` | Búsqueda exacta por suministro, DNI o correo, paginación, alta, actualización y auditoría. DNI y correo de búsqueda viajan en el cuerpo. Se distingue el padrón de la cuenta vinculada y su estado. Al desvincular se bloquea el suministro y se revoca el acceso de la cuenta. El alta y los cambios requieren 2FA administrativo. |

`PATCH /api/admin/usuarios/:id/estado` suspende o reactiva cuentas cliente. La suspensión conserva el suministro, los pagos y las incidencias e invalida las sesiones previas. La reactivación exige iniciar sesión nuevamente.

## Datos de la exposición

El padrón preparado para Software I conserva los diez pares del respaldo verificado. La estabilización actualizó solo los nombres ficticios. La auditoría registra la edición de cada titular. El respaldo, la tabla de pares y el acceso administrativo siguen en su carpeta privada. Los identificadores técnicos del Compose anterior se conservan para que ese entorno siga apuntando a la misma base y al mismo volumen.

La guía de [Ubuntu Server limpio](UBUNTU.md) explica cómo generar la configuración del servidor, construir las imágenes y crear una **base nueva de demostración**. La semilla funciona con pares nuevos o con la tabla privada transferida. El procedimiento de exposición utiliza correo y push simulados. La instalación real mantiene el proveedor de correo ya configurado.

### Arrancar la base de demo existente

Este perfil conserva la identidad del contenedor y del volumen. Desde la raíz del repositorio y con Node.js 22, indica el directorio que contiene los archivos privados entregados. `.env.feria` configura PostgreSQL y `.env.runtime` apunta a la base de demo en `127.0.0.1:55483`. Mantén ambos con permisos `0600`.

```bash
DEMO_PRIVADO=/ruta/privada/de/demo
docker compose --env-file "$DEMO_PRIVADO/.env.feria" -f compose.demo.yaml config --quiet
docker compose --env-file "$DEMO_PRIVADO/.env.feria" -f compose.demo.yaml up -d --no-recreate --wait db
env -i PATH="$PATH" PORT=8893 HIDRO_API_BIND_HOST=127.0.0.1 \
  PGOPTIONS=-cdefault_transaction_read_only=on \
  EMAIL_WORKER_ENABLED=0 EMAIL_WORKER_SHARED_CONTAINER=0 \
  PASSWORD_RECOVERY_WORKER_ENABLED=0 PUSH_WORKER_ENABLED=0 \
  node --env-file="$DEMO_PRIVADO/.env.runtime" Backend/server.js
```

En otra terminal, comprueba `curl -fsS http://127.0.0.1:8893/api/health` y `curl -fsS http://127.0.0.1:8893/api/auth/capabilities`. El diagnóstico usa solo lectura y deja los workers desactivados. Para una demostración que cree cuentas con correo simulado, sigue la guía [Ubuntu Server](UBUNTU.md) y usa una base nueva de Compose. Si se autoriza el uso efectivo de la base y del correo ya configurado, arranca con `env -i PATH="$PATH" node --env-file="$DEMO_PRIVADO/.env.runtime" Backend/start.cjs` después de verificar los destinos y los puertos del archivo privado.

### Actualizar una instalación existente

Aplica este procedimiento solo tras autorización del destino. El reinicio de demostración queda excluido del procedimiento. Haz y restaura primero un respaldo del destino en un entorno autorizado. Revisa las migraciones existentes, especialmente 006, 007, 011 y 013, y ejecuta 016 y la [migración de acceso administrativo](ACCESO-ADMIN.md) con el rol migrador durante la ventana acordada.

```bash
psql --dbname=service=hidro_migracion -v ON_ERROR_STOP=1 \
  -f Base-de-Datos/migrations/016_padron_titularidad.sql
```

Para un destino que ya ejecuta 017, aplica solo 018 con el rol migrador. Despliega la API antes de distribuir Android 12, que usa la comprobación previa, y antes de publicar los recursos web y del panel.

```bash
psql --dbname=service=hidro_migracion -v ON_ERROR_STOP=1 \
  -f Base-de-Datos/migrations/018_correo_autogestionado.sql
```

Conserva el proveedor Gmail y la configuración de outbox. Comprueba que `EMAIL_REGISTRATION_ENABLED=1` y que no haya un destinatario canario en `EMAIL_REGISTRATION_ALLOWED_EMAIL` si se autorizó abrir el registro a correos nuevos. Aplica la política a los suministros existentes desde el panel solo cuando corresponda.

Configura `NODE_ENV=production`, `SUPPLY_OWNERSHIP_DEMO=0` y una clave independiente custodiada. Conserva las claves JWT, OTP, outbox y TOTP vigentes si conservas usuarios y colas. Carga el padrón real con el DNI por el canal de alta protegido y los contactos autorizados establecidos por el operador. Para cuentas existentes, la migración conserva el vínculo y las credenciales. Completa el padrón de esas cuentas antes de abrir el login nuevo. Los registros OTP anteriores a 016 requieren iniciar otra solicitud. Coordina la sustitución de clientes y API durante la ventana, porque el cliente anterior no envía DNI.

Si usas Auth separado, ejecuta 016 después de provisionar `hm_auth` y aplicar 015 en el perfil que lo requiere. Mantén las rutas de padrón en Gateway y el secreto de titularidad exclusivamente en Auth. Comprueba `/ready`, registro, login, 2FA y recuperación a través de la entrada pública. Usa roles de ejecución sin privilegios de migración. Ante un fallo, pausa nuevas altas, recupera las versiones compatibles de API y clientes y verifica el acceso sobre la base restaurada antes de reabrir el tráfico.

## Pruebas de titularidad

```bash
npm ci
npm --prefix Backend ci
npx playwright install chromium
npm test
HIDRO_EMAIL_TEST_DB_PORT=55493 node --test Backend/test/supply-ownership-postgres.cjs
```

El puerto `55493` corresponde a un PostgreSQL 18 de pruebas en la interfaz loopback, con base `hm_email_test` y rol `hm_fixture` con permiso de crear bases. Consulta [Pruebas](TESTING.md) para aprovisionar el fixture. El test crea una base nueva por implementación. La prueba de navegador admite `HIDRO_CHROMIUM_EXECUTABLE` para seleccionar un binario local. [Pruebas y requisitos](TESTING.md) · [Resultados de estabilización](ESTABILIZACION.md) · [SDD de titularidad](../specs/009-titularidad-suministros/spec.md).
