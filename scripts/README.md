# Scripts

Los scripts se ejecutan desde la raíz del repositorio. Sus rutas son fijas porque las usan `package.json`, `vercel.json`, `capacitor.config.js`, SonarQube, el inventario de pruebas y las guías de instalación. Por eso se agrupan aquí por categoría en lugar de moverse a subcarpetas.

## Compilación de clientes y Android

| Script | Uso |
|---|---|
| `build-web.js` | Genera el cliente web, el panel (`npm run build:admin`, usado por Vercel) o el runtime Android |
| `public-api-config.js` | Lee `API_BASE_URL` del entorno o de `.env.{frontend,admin,android}` (plantillas en [config/](../config/)) |
| `verify-client-runtime.js` | Rechaza un runtime de cliente incompleto o con código del panel |
| `sync-android.cjs`, `sync-capacitor-www.sh` | Sincronizan el runtime con Capacitor (`npm run cap:sync`, `cap:www`) |
| `android-gradle.sh`, `configure-android-jdk.js` | Ejecutan Gradle con JDK 21 y cachés locales (`npm run android:gradle`) |
| `build-android-release.cjs`, `build-android-fcm-release.cjs`, `build-android-fcm-lab.cjs`, `android-release-signing.cjs` | APK release firmada y variantes con Firebase ([ANDROID-RELEASE](../docs/ANDROID-RELEASE.md)) |

## Configuración, datos y mantenimiento

| Script | Uso |
|---|---|
| `configurar.sh` | Genera `.env.services` con claves aleatorias para el laboratorio ([UBUNTU](../docs/UBUNTU.md)) |
| `semilla.py` | Carga titulares ficticios en una base de laboratorio vacía |
| `migrar-postgresql-local.cjs` | Aplica migraciones en bases locales registrando su SHA-256 |
| `backup-db.sh` | Respaldo de la base local ([MAINTENANCE](../docs/MAINTENANCE.md)) |
| `data-dictionary.py` | Genera el diccionario de datos y el DER ([DATABASE](../docs/DATABASE.md)) |
| `gmail-oauth.cjs` | Autorización local de Gmail API para el worker de correo. No envía mensajes. |

## Pruebas y calidad

| Script | Uso |
|---|---|
| `test-runner.cjs`, `test-catalog.cjs`, `test-network-guard.cjs` | Suites `npm test`, `test:integration` y `test:e2e`, el inventario y el bloqueo de red ([TESTING](../docs/TESTING.md)) |
| `test/` | Pruebas de clientes, Android, flujos E2E, Kubernetes y publicación |
| `test-data-dictionary.py` | Pruebas del diccionario de datos |
| `check-ci.cjs` | Comprobación local del workflow de GitHub Actions |
| `hidrobot-groq/` | Ensayo aislado de HidroBot con GroqCloud y Android Lab |
| `revisar-oceano.cjs`, `revision-correo-local.cjs` | Revisión visual local del cliente y del panel con buzón simulado |
| `check-admin-local.cjs`, `check-auth-candidate.cjs` | Comprobaciones que usan los perfiles Kubernetes anteriores y la prueba de downgrade |

## Ejemplos y pilotos

| Script | Uso |
|---|---|
| `generate-payment-pdf-examples.cjs`, `generate-payment-audit-examples.cjs`, `generate-yape-pilot-pdf.cjs` | PDF de ejemplo con datos ficticios |
| `yape-pilot.cjs` | Piloto Yape local (solo laboratorio; los pagos son simulados) |
