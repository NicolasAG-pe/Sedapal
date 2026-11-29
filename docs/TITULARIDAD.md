# Titularidad y entorno de demostración

La migración `016_padron_titularidad.sql` incorpora un padrón independiente. Los diez suministros de la exposición están disponibles para que cada participante elija su correo y contraseña. Fuera del modo de demostración el correo debe coincidir con el contacto autorizado del padrón y superar el OTP existente. El modo de demostración requiere `SUPPLY_OWNERSHIP_DEMO=1`, un entorno distinto de `production` y una fila marcada como sintética.

## Contrato

| Operación | Entrada y efecto |
|---|---|
| `POST /api/auth/otp/register` | `solicitud_id` UUID v4, `numero_suministro`, `dni`, `correo`, `password`, `password_confirmacion`. Mantiene `X-Hidro-Auth-Contract: otp-outbox-v1`. Un par inválido, suministro ocupado o contacto no autorizado devuelve 409 genérico. |
| `POST /api/auth/verify-email` | `registro_id` y OTP de seis dígitos. Vincula la cuenta y emite la sesión existente. Estado, reenvío y límites conservan el contrato de la outbox. |
| `POST /api/auth/login` | Suministro, DNI y contraseña para usuarios. El panel usa las credenciales administrativas existentes y solicita el segundo factor cuando está activo. |
| `POST /api/auth/password-recovery/request` | Usuario con `solicitud_id`, suministro y DNI. El correo verificado se resuelve internamente. El panel envía `tipo: "admin"` con correo y UUID para la recuperación administrativa. |
| `POST /api/auth/password-recovery/verify` y `complete` | Código de ocho dígitos y 2FA si corresponde, seguidos de permiso de uso único y nueva contraseña confirmada. PostgreSQL invalida los JWT anteriores al cambiar la contraseña. |
| `GET/POST /api/admin/padron`, `PATCH /api/admin/padron/:suministro`, `GET /api/admin/padron/:suministro/auditoria` | Búsqueda, paginación, alta, actualización y auditoría. Al desvincular se bloquea el suministro y se revoca el acceso de la cuenta. El alta y los cambios requieren 2FA administrativo. |

## Datos de la exposición

El padrón preparado para Software I conserva los diez pares del respaldo verificado. La estabilización actualizó solo los nombres ficticios. La auditoría registra la edición de cada titular. El respaldo, la tabla de pares y el acceso administrativo siguen en su carpeta privada. Los identificadores técnicos del Compose anterior se conservan para que ese entorno siga apuntando a la misma base y al mismo volumen.

La guía de [Ubuntu Server limpio](UBUNTU.md) explica cómo generar la configuración del servidor, construir las imágenes y crear una **base nueva de demostración**. La semilla funciona con pares nuevos o con la tabla privada transferida. El procedimiento de exposición utiliza correo y push simulados. La instalación real mantiene el proveedor de correo ya configurado.

### Actualizar una instalación existente

Aplica este procedimiento solo tras autorización del destino. El reinicio de demostración queda excluido del procedimiento. Haz y restaura primero un respaldo del destino en un entorno autorizado. Revisa las migraciones existentes, especialmente 006, 007, 011 y 013, y ejecuta 016 con el rol migrador durante la ventana acordada.

```bash
psql --dbname=service=hidro_migracion -v ON_ERROR_STOP=1 \
  -f Base-de-Datos/migrations/016_padron_titularidad.sql
```

Configura `NODE_ENV=production`, `SUPPLY_OWNERSHIP_DEMO=0` y una clave independiente custodiada. Conserva las claves JWT, OTP, outbox y TOTP vigentes si conservas usuarios y colas. Carga el padrón real con el DNI por el canal de alta protegido y los contactos autorizados establecidos por el operador. Para cuentas existentes, la migración conserva el vínculo y las credenciales. Completa el padrón de esas cuentas antes de abrir el login nuevo. Los registros OTP anteriores a 016 requieren iniciar otra solicitud. Coordina la sustitución de clientes y API durante la ventana, porque el cliente anterior no envía DNI.

Si usas Auth separado, ejecuta 016 después de provisionar `hm_auth` y aplicar 015 en el perfil que lo requiere. Mantén las rutas de padrón en Gateway y el secreto de titularidad exclusivamente en Auth. Comprueba `/ready`, registro, login, 2FA y recuperación a través de la entrada pública. Usa roles de ejecución sin privilegios de migración. Ante un fallo, pausa nuevas altas, recupera las versiones compatibles de API y clientes y verifica el acceso sobre la base restaurada antes de reabrir el tráfico.

## Pruebas de titularidad

```bash
npm ci
npm --prefix Backend ci
npx playwright install chromium
npm test
HIDRO_TEST_ISOLATED_DB=1 HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:integration
HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:password-recovery
HIDRO_EMAIL_TEST_DB_PORT=55483 npm run test:password-recovery:e2e
```

El puerto de la integración requiere un PostgreSQL aislado con los datos de fixture del repositorio. La prueba de navegador admite `HIDRO_CHROMIUM_EXECUTABLE` para seleccionar un binario local. [Pruebas y requisitos](TESTING.md) · [Resultados de estabilización](ESTABILIZACION.md) · [SDD de titularidad](../specs/009-titularidad-suministros/spec.md).
