# Hidro-Mejora

[![Release](https://img.shields.io/github/v/release/NicolasAG-pe/Sedapal?label=release)](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12)
[![CI](https://github.com/NicolasAG-pe/Sedapal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/NicolasAG-pe/Sedapal/actions/workflows/ci.yml)
![Android](https://img.shields.io/badge/Android-6.0%2B-3DDC84?logo=android&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)

Aplicación móvil y panel web para gestionar el servicio de agua potable: recibos, pagos, incidencias, cortes y atención al cliente, con la titularidad de cada suministro verificada.

> **Proyecto académico independiente** de la Universidad Norbert Wiener (curso Software I). No tiene vínculo oficial con SEDAPAL ni con ninguna empresa de agua. Los **pagos son simulados**: no se procesan cobros reales.

## Problema que resuelve

Para consultar un recibo, reportar una fuga o saber si habrá un corte, el usuario suele tener que llamar o acudir a una oficina. Hidro-Mejora reúne estas gestiones en una aplicación Android. Cada cuenta se vincula al suministro de su titular mediante el DNI y un código enviado por correo. Un panel administrativo con doble factor permite atender las solicitudes y gestionar el padrón.

## Descargas · versión 1.3.0 R12

| | |
|---|---|
| **APK oficial** (Android 6.0 o posterior, versionCode 12) | [Hidro-Mejora-1.3.0-r12-oficial.apk](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.3.0-r12/Hidro-Mejora-1.3.0-r12-oficial.apk) |
| **Código fuente** | [Hidro-Mejora-1.3.0-r12-fuente.zip](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.3.0-r12/Hidro-Mejora-1.3.0-r12-fuente.zip) |
| **Panel administrativo** | [hidro-mehora-admin.vercel.app](https://hidro-mehora-admin.vercel.app/) |
| **API** | [hidro-mejora-api.onrender.com](https://hidro-mejora-api.onrender.com/api/health) |
| **Release y checksums** | [v1.3.0-r12](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12) |

Verifica la descarga con el archivo `.sha256` publicado junto a cada artefacto (`sha256sum -c`). La API usa el plan gratuito de Render, así que la primera petición tras un periodo de inactividad puede tardar unos segundos.

## Funcionalidades

**Aplicación de usuario (Android)**
- Registro en dos pasos: suministro y DNI contra el padrón, después correo y contraseña confirmados con un OTP enviado por Gmail.
- Recibos con estado calculado (pendiente, vencido o pagado), consumo, PDF descargable y pago simulado con constancia.
- Incidencias con fotografía desde la cámara o la galería, ubicación y seguimiento cronológico.
- Cortes programados, solicitudes de atención y centro de notificaciones.
- Notificaciones push (Firebase) y actualización en tiempo real (Socket.IO).
- HidroBot, asistente que responde con los datos de la cuenta y orientación general.
- Sesión cifrada con Android Keystore, recuperación de contraseña y 2FA opcional.

**Panel administrativo (web)**
- Acceso con código administrativo, contraseña y 2FA obligatorio.
- Padrón de titulares: alta, búsqueda por suministro, DNI o correo, política de correo y auditoría.
- Gestión de cuentas (suspender y reactivar), recibos, pagos, incidencias, cortes y atención.

## Arquitectura

```mermaid
flowchart LR
  APK[APK Android<br/>Capacitor 7] -->|HTTPS + Socket.IO| API
  ADM[Panel Admin<br/>Vercel] -->|HTTPS + Socket.IO| API
  API[API Node.js 22<br/>Render] --> DB[(PostgreSQL 18<br/>Neon)]
  API -->|OTP| GM[Gmail API]
  API -->|Push| FCM[Firebase]
```

En producción la API es un monolito con workers de correo, recuperación y push. Para Docker Compose y Kubernetes, el mismo código se ejecuta como seis servicios (Gateway, Auth, Billing, Operations, Notifications y Realtime) y tres workers. Detalle en [ARCHITECTURE](docs/ARCHITECTURE.md).

## Tecnologías

| Capa | Tecnologías |
|---|---|
| Android | Capacitor 7, Java 21, Gradle 8.11, Android Keystore, Firebase Cloud Messaging |
| Clientes | HTML, CSS y JavaScript sin framework, Socket.IO, jsPDF |
| Backend | Node.js 22, Express 5, Socket.IO 4, `pg`, JWT, `otpauth` (TOTP), Helmet |
| Datos | PostgreSQL 18 (Neon en producción) |
| Infraestructura | Render, Vercel, Docker Compose, Kubernetes (kind), Nginx |
| Calidad | `node:test`, Playwright, GitHub Actions, SonarQube |

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| [`Frontend/`](Frontend/) | Aplicación de usuario, empaquetada en Android |
| [`Admin/`](Admin/) | Panel administrativo |
| [`Shared/`](Shared/) | Módulos y estilos comunes a ambos clientes |
| [`Backend/`](Backend/) | API, servicios del laboratorio, workers y pruebas |
| [`Base-de-Datos/`](Base-de-Datos/) | Esquema inicial, migraciones 001–018 y roles |
| [`android/`](android/) | Proyecto nativo Capacitor |
| [`k8s/`](k8s/) | Generador de manifiestos para kind y perfiles anteriores |
| [`scripts/`](scripts/) | Compilación, configuración, semilla y pruebas ([índice](scripts/README.md)) |
| [`config/`](config/) | Plantillas de configuración pública de los clientes |
| [`docs/`](docs/) | Documentación técnica |

## Instalación rápida

Requisitos: Docker con Compose v2 y Python 3. Para las pruebas, Node.js 22.

```bash
git clone --branch v1.3.0-r12 https://github.com/NicolasAG-pe/Sedapal.git
cd Sedapal
umask 077 && bash scripts/configurar.sh .env.services
docker compose --env-file .env.services -f compose.services.yaml build --pull auth web admin
docker compose --env-file .env.services -f compose.services.yaml up -d --no-build --wait --wait-timeout 180
curl -fsS http://127.0.0.1:8280/api/health
```

El cliente queda en `http://127.0.0.1:8280` y el panel en `http://127.0.0.1:8281`, con PostgreSQL local y correo y push simulados. Para cargar titulares ficticios y crear el administrador, sigue [UBUNTU](docs/UBUNTU.md#3-construir-y-levantar-compose-con-postgresql) y [ACCESO-ADMIN](docs/ACCESO-ADMIN.md).

## Despliegue

- **Docker Compose:** perfil de seis servicios (`compose.services.yaml`) o monolito (`compose.yaml`). Ver [DEPLOYMENT](docs/DEPLOYMENT.md).
- **Kubernetes:** `k8s/servicios/render.py` convierte el perfil de Compose en manifiestos para un clúster kind. Ver [UBUNTU](docs/UBUNTU.md#4-desplegar-los-seis-servicios-en-un-clúster-kind-nuevo).
- **Producción:** Render (API), Vercel (panel) y Neon (PostgreSQL). Los despliegues son manuales.

## Seguridad y calidad

- Contraseñas con `scrypt`, DNI guardado solo como HMAC, OTP y secretos TOTP cifrados, y sesiones revocables.
- 2FA obligatorio para administradores. Límites de intentos, CORS restringido y CSP en las respuestas JSON.
- La APK release solo usa HTTPS y está firmada con un certificado permanente cuyo fingerprint se verifica al compilar.
- La CI ejecuta las pruebas unitarias, de contrato y de integración con PostgreSQL 18 en cada pull request hacia `main`. La suite segura de R12 tiene 224 pruebas aprobadas.

Más detalle en [SECURITY](docs/SECURITY.md) y [TESTING](docs/TESTING.md).

```bash
npm ci --prefix Backend --ignore-scripts --no-audit --no-fund
npm test
```

## Integrantes

Contribuidores del repositorio en GitHub:

| Integrante | Perfil |
|---|---|
| Nicolas A. | [@NicolasAG-pe](https://github.com/NicolasAG-pe) |
| saul123bidfo | [@saul123bidfo](https://github.com/saul123bidfo) |
| attebloxgameryt-art | [@attebloxgameryt-art](https://github.com/attebloxgameryt-art) |

## Documentación

[Índice](docs/README.md) · [Arquitectura](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Base de datos](docs/DATABASE.md) · [Seguridad](docs/SECURITY.md) · [Titularidad](docs/TITULARIDAD.md) · [Despliegue](docs/DEPLOYMENT.md) · [Ubuntu Server](docs/UBUNTU.md) · [Android](docs/ANDROID.md) · [Releases Android](docs/ANDROID-RELEASE.md) · [Pruebas](docs/TESTING.md) · [CI](docs/CI.md)

## Historial de versiones

| Versión | Fecha | Cambios principales |
|---|---|---|
| [1.3.0 R12](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12) | 30/11/2026 | Push FCM, cámara y galería, registro en dos pasos con correo elegido, gestión de cuentas, cálculo de vencidos |
| [1.3.0](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0) | 30/11/2026 | Titularidad por DNI, acceso administrativo con código, Android endurecido, seis servicios en Compose y Kubernetes |
| [1.2.4](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.2.4) | 20/11/2026 | Diseño Océano Claro, HidroBot con fuentes oficiales y estabilidad de las notificaciones FCM |
| [1.2.0](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.2.0) | 29/10/2026 | Recibos y constancias PDF, operaciones de pago simuladas, seguimiento de incidencias, push FCM y panel renovado |
| [1.1.1](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.1.1) | 23/10/2026 | Candidata por Internet: API HTTPS pública, sesión Android segura y OTP |
| [1.0.0](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.0.0) | 08/10/2026 | Primera APK: recibos, pagos, PDF, incidencias con foto y ubicación, cortes y atención |

Historial completo: [CHANGELOG](CHANGELOG.md).
