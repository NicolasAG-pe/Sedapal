# API REST y tiempo real

Base de producción: `https://hidro-mejora-api.onrender.com`. En los laboratorios, el cliente y el panel llaman a la API por su propio origen (`/api` y `/socket.io/`), y Nginx la redirige al Gateway o al monolito.

La tabla se generó con el registro de Express de [Backend/server.js](../Backend/server.js) en R12: 82 combinaciones de método y ruta, incluida `GET /api/health`. La columna «Servicio» indica qué servicio del laboratorio atiende cada ruta, según [gateway/routes.cjs](../Backend/services/gateway/routes.cjs). «Sesión» exige un JWT de usuario o administrador. «Admin» exige además el rol `admin`, y las escrituras administrativas sensibles piden 2FA.

Además, `POST /api/chat` (HidroBot) se monta como router independiente. Ver [HIDROBOT](HIDROBOT.md).

## Convenciones

- Cuerpos de escritura: JSON, `Content-Type: application/json`; límite global de 3 MB.
- **JWT**: `Authorization: Bearer <token>`; no incluir un token real en ejemplos o documentación.
- Roles reales: `usuario` y `admin`. `requiereAuth` admite ambos y reconstruye el rol/estado actual desde la base. `requiereAdmin` exige además `admin`.
- **Propio**: suministro de la sesión, no del cuerpo. Las rutas heredadas con `:suministro` admiten el suministro propio; un admin puede consultar otro mediante `puedeVerSuministro`.
- `:id` es el identificador del recurso, no el número de suministro; los suministros son cadenas de nueve dígitos, conservando ceros iniciales.
- Los listados vacíos devuelven 200 con arreglo vacío. `cantidad` representa las filas devueltas, no necesariamente un total global.
- `NUMERIC` y `BIGINT` pueden llegar como cadenas por `pg`; convertir solo para presentación/cálculo controlado. Fechas SQL DATE se escriben como `YYYY-MM-DD`; timestamps requieren considerar su zona según [DATABASE](DATABASE.md).
- La mayoría de errores usa `estado: error` y `mensaje`; algunas rutas de recibos/incidencias solo incluyen `mensaje`. No asumir una envoltura uniforme en toda la API.

Códigos comunes: **401** sin JWT válido o expirado; **403** cuenta inexistente/inactiva o permiso insuficiente; **500** error del servidor/base. Estos códigos se aplican a todas las rutas protegidas, además de los específicos de las tablas. Las rutas públicas también pueden devolver 500. Las rutas con limitador pueden devolver 429. Un JSON inválido o un cuerpo excesivo puede ser rechazado antes del handler, sin su formato JSON particular.

Los registros y reenvíos de OTP usan la cabecera `X-Hidro-Auth-Contract: otp-outbox-v1` y un `solicitud_id` UUID. Responden 202 con `estado_envio: en_cola`. `POST /api/auth/verification-status` recupera el estado si se pierde una respuesta. El contrato de titularidad está en [TITULARIDAD](TITULARIDAD.md#contrato).

## Rutas

| Método | Ruta | Acceso | Servicio |
|---|---|---|---|
| GET | `/api/health` | Público | gateway / monolito |
| GET | `/api/admin/padron` | Admin | auth |
| POST | `/api/admin/padron` | Admin | auth |
| PATCH | `/api/admin/padron/:suministro` | Admin | auth |
| GET | `/api/admin/padron/:suministro/auditoria` | Admin | auth |
| POST | `/api/admin/padron/buscar` | Admin | auth |
| GET | `/api/admin/resumen` | Admin | auth |
| PATCH | `/api/admin/suministros/:id/ubicacion` | Admin | auth |
| GET | `/api/admin/usuarios` | Admin | auth |
| GET | `/api/admin/usuarios/:id` | Admin | auth |
| PATCH | `/api/admin/usuarios/:id/estado` | Admin | auth |
| GET | `/api/auth/2fa` | Sesión | auth |
| POST | `/api/auth/2fa/confirm` | Sesión | auth |
| POST | `/api/auth/2fa/disable` | Sesión | auth |
| POST | `/api/auth/2fa/login` | Público | auth |
| POST | `/api/auth/2fa/recovery` | Sesión | auth |
| POST | `/api/auth/2fa/setup` | Sesión | auth |
| POST | `/api/auth/admin/login` | Público | auth |
| GET | `/api/auth/capabilities` | Público | auth |
| POST | `/api/auth/change-password` | Sesión | auth |
| POST | `/api/auth/login` | Público | auth |
| POST | `/api/auth/otp/register` | Público | auth |
| POST | `/api/auth/otp/resend-verification` | Público | auth |
| GET | `/api/auth/password-recovery/capabilities` | Público | auth |
| POST | `/api/auth/password-recovery/complete` | Público | auth |
| POST | `/api/auth/password-recovery/request` | Público | auth |
| POST | `/api/auth/password-recovery/verify` | Público | auth |
| POST | `/api/auth/register` | Público | auth |
| POST | `/api/auth/registration-eligibility` | Público | auth |
| POST | `/api/auth/resend-verification` | Público | auth |
| GET | `/api/auth/session` | Sesión | auth |
| POST | `/api/auth/verification-status` | Público | auth |
| POST | `/api/auth/verify-email` | Público | auth |
| GET | `/api/me/perfil` | Sesión | auth |
| GET | `/api/perfil/:suministro` | Sesión | auth |
| GET | `/api/admin/operaciones-pago` | Admin | billing |
| GET | `/api/admin/operaciones-pago/:id` | Admin | billing |
| GET | `/api/admin/operaciones-pago/:id/comprobante` | Admin | billing |
| POST | `/api/admin/operaciones-pago/:id/revisar` | Admin | billing |
| GET | `/api/admin/pagos` | Admin | billing |
| GET | `/api/admin/recibos` | Admin | billing |
| POST | `/api/admin/recibos` | Admin | billing |
| PATCH | `/api/admin/recibos/:id` | Admin | billing |
| PATCH | `/api/admin/recibos/:id/anular` | Admin | billing |
| GET | `/api/me/operaciones-pago` | Sesión | billing |
| POST | `/api/me/operaciones-pago` | Sesión | billing |
| GET | `/api/me/operaciones-pago/:id` | Sesión | billing |
| POST | `/api/me/operaciones-pago/:id/cancelar` | Sesión | billing |
| GET | `/api/me/operaciones-pago/:id/comprobante` | Sesión | billing |
| GET | `/api/me/pagos` | Sesión | billing |
| GET | `/api/me/recibos` | Sesión | billing |
| POST | `/api/pagos` | Sesión | billing |
| GET | `/api/pagos/:suministro` | Sesión | billing |
| GET | `/api/pagos/config` | Sesión | billing |
| GET | `/api/pagos/yape/qr` | Sesión | billing |
| GET | `/api/recibos/:suministro` | Sesión | billing |
| GET | `/api/admin/atencion` | Admin | operations |
| PATCH | `/api/admin/atencion/:id` | Admin | operations |
| GET | `/api/admin/cortes` | Admin | operations |
| POST | `/api/admin/cortes` | Admin | operations |
| PATCH | `/api/admin/cortes/:id` | Admin | operations |
| PATCH | `/api/admin/cortes/:id/cancelar` | Admin | operations |
| GET | `/api/admin/incidencias` | Admin | operations |
| PATCH | `/api/admin/incidencias/:id/estado` | Admin | operations |
| GET | `/api/admin/incidencias/:id/foto` | Admin | operations |
| GET | `/api/admin/incidencias/:id/seguimiento` | Admin | operations |
| GET | `/api/atencion` | Sesión | operations |
| POST | `/api/atencion` | Sesión | operations |
| GET | `/api/cortes` | Público | operations |
| GET | `/api/cortes/:suministro` | Sesión | operations |
| POST | `/api/incidencias` | Sesión | operations |
| GET | `/api/incidencias/:id/foto` | Sesión | operations |
| GET | `/api/incidencias/:suministro` | Sesión | operations |
| GET | `/api/me/cortes` | Sesión | operations |
| GET | `/api/me/incidencias` | Sesión | operations |
| GET | `/api/me/incidencias/:id/seguimiento` | Sesión | operations |
| GET | `/api/notificaciones` | Sesión | notifications |
| PATCH | `/api/notificaciones/:id/leida` | Sesión | notifications |
| GET | `/api/push/capabilities` | Público | notifications |
| POST | `/api/push/devices` | Sesión | notifications |
| GET | `/api/push/events/:id` | Sesión | notifications |
| POST | `/api/push/revoke` | Público | notifications |

`GET /api/health` ejecuta `SELECT NOW()`. Una respuesta 200 confirma la conexión con PostgreSQL, no que todas las capacidades estén configuradas. `GET /api/auth/capabilities`, `/api/auth/password-recovery/capabilities` y `/api/push/capabilities` informan qué funciones opcionales están activas.

## Socket.IO: autenticación y salas

Servidor en el mismo origen de API, path `/socket.io/`. El cliente envía JWT mediante `auth.token` del handshake, no como URL pública. Verifica firma/expiración, usuario existente/activo y rol actual en PostgreSQL. Origin se controla para polling y upgrade WebSocket. Detalles en [SECURITY](SECURITY.md).

| Sala | Miembros y asignación |
|---|---|
| `authenticated` | Todos los sockets autenticados. |
| `usuario:<id_usuario>` | Sockets de esa cuenta, también para invalidación. |
| `admins` | Solo sockets cuyo rol vigente en el handshake es admin. |
| `suministro:<id_suministro>` | Cliente no admin asociado al suministro. |

El servidor asigna las salas; no existe handler cliente `join`. Un cliente no obtiene privilegios administrativos eligiendo una sala o modificando almacenamiento.

### Eventos emitidos realmente

| Evento | Destino | Payload relevante | Reconsulta REST recomendada |
|---|---|---|---|
| `incidencia:nueva` | Admins y suministro | `id` | Admin incidencias/resumen; cliente incidencias. |
| `incidencia:actualizada` | Suministro | `id`, `estado` | Incidencias y notificaciones del cliente. |
| `atencion:nueva` | Admins y suministro | `id` | Atención y resumen según rol. |
| `atencion:actualizada` | Suministro | `id`, `estado` | Atención y notificaciones. |
| `recibo:nuevo` | Suministro | `id`, `periodo` | Recibos, inicio y notificaciones. |
| `recibo:actualizado` | Suministro | `id`; al anular, `estado` | Recibos e inicio. |
| `pago:registrado` | Suministro | `id_pago`, `id_recibo` | Recibos, pagos e inicio. |
| `pago:nuevo` | Admins | `id_pago`, `id_recibo` | Pagos y resumen. |
| `corte:actualizado` | Todos los autenticados | `id`, `accion` creado/editado/cancelado | Catálogo y cortes propios; Admin cortes/resumen. |
| `perfil:actualizado` | Suministro | `id` del suministro | Perfil y cortes propios. |
| `notificacion:nueva` | Todos si General; suministro si Usuario | `id`, `alcance`, `tipo` | Notificaciones e inicio. |
| `sesion:invalidada` | Cuenta y suministro al desactivar | `motivo: desactivada` | Cerrar sesión y limpiar datos; servidor desconecta sockets. |

No todos los eventos llegan a admins: la tabla refleja emisores reales, aunque el panel tenga listeners adicionales. Cambios de usuarios no emiten un evento administrativo global de refresco. Las operaciones completadas persisten por REST/SQL; el pago emite después del COMMIT. La generación de determinadas notificaciones se intenta adicionalmente y su fallo no siempre revierte la operación principal.

### Reconexión y ciclo de vida

Los clientes mantienen una conexión por sesión, permiten polling y WebSocket y reconectan con demora de 1 a 8 segundos. No interpretan el evento como sustituto de datos completos: vuelven a consultar el módulo visible; el cliente también refresca notificaciones. Al cerrar sesión, cancelan peticiones, limpian listeners/timers y desconectan el socket.

No hay cola persistente de eventos ni recuperación automática de cada mensaje perdido. La reconsulta REST recupera el estado. Las salas viven en una instancia; la expiración JWT se valida al conectar/reconectar, sin un temporizador servidor que desconecte al llegar `exp`.
