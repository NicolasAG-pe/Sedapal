# Arquitectura

Hidro-Mejora 1.3.0 R12 tiene dos topologías con el mismo código. **Producción** ejecuta la API como un monolito Node.js. El **laboratorio** separa esa API en seis servicios y tres workers para Docker Compose y Kubernetes. Ambas comparten clientes, contratos REST, Socket.IO y esquema PostgreSQL.

## Producción

```mermaid
flowchart LR
  APK[APK Android<br/>Capacitor 7] -->|HTTPS REST + Socket.IO| API
  ADM[Panel Admin<br/>Vercel] -->|HTTPS REST + Socket.IO| API
  subgraph Render
    API[API Node.js 22<br/>Express 5 + Socket.IO] --- W[Workers de correo,<br/>recuperación y push]
  end
  API --> DB[(PostgreSQL 18<br/>Neon)]
  W --> DB
  W -->|OTP y recuperación| GM[Gmail API]
  W -->|Notificaciones| FCM[Firebase Cloud Messaging]
  API -.->|HidroBot opcional| GQ[GroqCloud]
```

| Componente | Despliegue | Fuente |
|---|---|---|
| API | Servicio Docker en Render (`hidro-mejora-api.onrender.com`), raíz `Backend/` | [server.js](../Backend/server.js), [start.cjs](../Backend/start.cjs) |
| Workers | Mismo contenedor. `start.cjs` arranca cada worker si su variable de activación lo permite. | [Backend/workers/](../Backend/workers/) |
| Panel administrativo | Estático en Vercel (`hidro-mehora-admin.vercel.app`), generado con `node scripts/build-web.js admin` | [Admin/](../Admin/), [vercel.json](../vercel.json) |
| Aplicación de usuario | APK firmada y publicada en GitHub Releases. El WebView usa el origen `https://localhost`. | [Frontend/](../Frontend/), [android/](../android/) |
| Datos | PostgreSQL 18 en Neon, con migraciones hasta 018 | [Base-de-Datos/](../Base-de-Datos/) |

El panel y la APK solo contienen la URL pública de la API. Las claves JWT, OTP, TOTP, de titularidad, de Gmail, de Firebase y de Groq solo existen en Render. Los pagos son simulados y no se conectan a ninguna pasarela.

## Laboratorio de servicios

[compose.services.yaml](../compose.services.yaml) construye tres imágenes (`hidromejora/api`, `web` y `admin`) y ejecuta cada dominio en su propio proceso con credenciales de base separadas.

```mermaid
flowchart LR
  subgraph edge[red edge]
    WEB[web · Nginx<br/>127.0.0.1:8280]
    ADMN[admin · Nginx<br/>127.0.0.1:8281]
  end
  subgraph lab[red lab]
    GW[gateway :3000]
    AU[auth :3100]
    BI[billing :3101]
    OP[operations :3102]
    RT[realtime :3103]
    NO[notifications :3104]
    EW[email-worker]
    RW[recovery-worker]
    PW[push-worker]
    DB[(PostgreSQL 18<br/>volumen datos)]
    INIT[db-init<br/>migraciones]
  end
  WEB --> GW
  ADMN --> GW
  GW --> AU & BI & OP & NO
  GW -->|/socket.io| RT
  BI & OP & NO & RT -->|introspección de sesión| AU
  AU & BI & OP & NO & RT --> DB
  EW & RW & PW --> DB
  EW -->|entrega interna| NO
  INIT --> DB
```

| Servicio | Responsabilidad | Rutas públicas |
|---|---|---|
| `gateway` | Entrada única. Enruta por prefijo y solo reenvía una lista permitida de cabeceras. | `/api/health` |
| `auth` | Registro, OTP, login, 2FA, recuperación, sesión, perfil, padrón y cuentas | 34 |
| `billing` | Recibos, pagos simulados y operaciones de pago | 21 |
| `operations` | Incidencias y fotografías, seguimiento, cortes y atención | 20 |
| `notifications` | Bandeja, dispositivos push y transporte interno de correo | 6 |
| `realtime` | Socket.IO con salas asignadas por el servidor | `/socket.io/` |
| `email-worker`, `recovery-worker`, `push-worker` | Outbox de OTP, recuperación de contraseña y entregas push | — |

Los servicios validan la sesión llamando a `POST /internal/v1/auth/introspect`, firmado con HMAC. La respuesta no se cachea y, ante cualquier duda, se rechaza la petición. Las rutas internas no pasan por el Gateway. El contrato de paridad ([services-routing.test.cjs](../Backend/test/services-routing.test.cjs)) comprueba que las 82 combinaciones de método y ruta del monolito tienen un único propietario detrás del Gateway.

En el laboratorio, el correo (direcciones `@example.invalid`) y el push son simulados. Solo `web` y `admin` publican puertos, y únicamente en loopback.

[compose.conversation.yaml](../compose.conversation.yaml) añade el servicio opcional `conversation` para [HidroBot](HIDROBOT.md).

### Kubernetes

[k8s/servicios/render.py](../k8s/servicios/render.py) transforma la salida de `docker compose config` en Deployments, Services, ConfigMaps, Secrets, un PVC `datos` y el Job `db-init`. Así Compose y Kubernetes usan el mismo perfil. La guía de [Ubuntu Server](UBUNTU.md#4-desplegar-los-seis-servicios-en-un-clúster-kind-nuevo) describe el clúster kind.

## Monolito local

[compose.yaml](../compose.yaml) ejecuta la topología de producción en local: `web` y `admin` (Nginx), `backend` (API y workers) y `db` (PostgreSQL 18). Usa las redes `edge` y `data`, esta última interna. Solo los puertos de `web` y `admin` (8080 y 8081 por defecto) se publican. Ver [DEPLOYMENT](DEPLOYMENT.md#monolito-con-docker-compose).

## Flujos principales

### Registro de cliente con titularidad

```mermaid
sequenceDiagram
  actor C as Cliente
  participant A as App
  participant API as API (Auth)
  participant DB as PostgreSQL
  participant W as Worker de correo
  C->>A: Suministro y DNI
  A->>API: POST /api/auth/registration-eligibility
  API->>DB: Padrón (DNI con huella HMAC)
  API-->>A: Disponible o 409 genérico
  C->>A: Correo y contraseña
  A->>API: POST /api/auth/otp/register
  API->>DB: Solicitud y outbox cifrada
  W->>DB: Reclama el envío
  W-->>C: OTP por Gmail
  C->>A: Código de 6 dígitos
  A->>API: POST /api/auth/verify-email
  API->>DB: Crea la cuenta y vincula el suministro
  API-->>A: Sesión JWT
```

Si el padrón tiene un contacto autorizado, el OTP solo se envía a ese correo. La migración 018 permite que un suministro admita un correo elegido por el titular. Ver [TITULARIDAD](TITULARIDAD.md).

### Acceso administrativo

```mermaid
sequenceDiagram
  actor U as Administrador
  participant P as Panel
  participant API as API (Auth)
  U->>P: Código administrativo y contraseña
  P->>API: POST /api/auth/admin/login
  API-->>P: Desafío 2FA
  U->>P: Código TOTP de 6 dígitos
  P->>API: POST /api/auth/2fa/login
  API-->>P: Sesión de administrador
```

## Código por carpeta

| Carpeta | Contenido |
|---|---|
| [Frontend/](../Frontend/) | Cliente de usuario (HTML, CSS y JavaScript), empaquetado en Android |
| [Admin/](../Admin/) | Panel administrativo |
| [Shared/](../Shared/) | API, sesión, interfaz, 2FA, recuperación, tiempo real y estilos compartidos |
| [Backend/](../Backend/) | Monolito, servicios del laboratorio (`services/`), workers, mantenimiento y pruebas |
| [Base-de-Datos/](../Base-de-Datos/) | `init.sql`, migraciones 001–018, roles y comprobaciones |
| [android/](../android/) | Proyecto nativo Capacitor y plugins Java propios |
| [k8s/](../k8s/) | Generador para kind y perfiles Kubernetes anteriores, usados por las pruebas |
| [scripts/](../scripts/) | Compilación, configuración, semilla, catálogo de pruebas y utilidades ([índice](../scripts/README.md)) |
| [config/](../config/) | Plantillas de configuración pública del cliente web, del panel y de Android |

[scripts/build-web.js](../scripts/build-web.js) genera el cliente web, el panel o el runtime de Android a partir de una lista explícita de módulos. [verify-client-runtime.js](../scripts/verify-client-runtime.js) rechaza un runtime de cliente que esté incompleto o que contenga código del panel.

Los diagramas UML editables (casos de uso, clases, estados del recibo, actividades y flujos AS-IS/TO-BE) están en [diagramas/](diagramas/).
