# Android y Capacitor

Hidro-Mejora **1.3.0 · versionCode 12** (R12). La APK oficial se descarga desde la [release v1.3.0-r12](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12). Fuentes de configuración: [capacitor.config.js](../capacitor.config.js), [Gradle app](../android/app/build.gradle), [variables Gradle](../android/variables.gradle) y [manifiesto](../android/app/src/main/AndroidManifest.xml).

## Plataforma

| Elemento | Valor |
|---|---|
| Capacitor | Serie 7; core/CLI/Android 7.6.9 según lockfile. |
| Plugins | App 7.1.2, Camera 7.0.5, Geolocation 7.1.8 y Push Notifications 7.0.7. |
| Firebase | `google-services` 4.4.2, solo cuando la compilación recibe la configuración autorizada. |
| applicationId y namespace | `pe.edu.hidromejora.app`. |
| Nombre visible | Hidro-Mejora. |
| Java de compilación | 21. |
| Gradle / AGP | Wrapper 8.11.1 / Android Gradle Plugin 8.7.2. |
| minSdk / targetSdk / compileSdk | 23 / 35 / 35. |

La versión distribuida y todas las reglas de firma/versionado se mantienen en [ANDROID-RELEASE](ANDROID-RELEASE.md), sin duplicar la configuración privada aquí. No hay un proyecto Flutter/React Native ni backend Java.

## Entorno de desarrollo

Instalar JDK 21 y Android SDK, configurando el SDK local según Android Studio. `local.properties` y ajustes IDE locales no se publican. Para seleccionar Java de este proyecto se puede usar `JAVA_HOME_21`; el wrapper no cambia Java global.

```bash
npm ci
npm run cap:sync
npm run android:gradle -- :app:assembleDebug :app:testDebugUnitTest :app:lintDebug :app:compileDebugAndroidTestSources
npm run cap:open
```

Antes de `cap:sync`, proporcionar `API_BASE_URL` desde el entorno o en `.env.android` en la raíz (plantilla en [config/.env.android.example](../config/.env.android.example)). Las plantillas del cliente web y del panel están en la misma carpeta. Se rechaza una URL externa HTTP, credenciales en la URL y Quick Tunnel. Una URL HTTP local/emulador se permite únicamente como configuración de desarrollo; no debe terminar en una APK de producción.

El wrapper [android-gradle.sh](../scripts/android-gradle.sh) busca JDK 21 o utiliza `JAVA_HOME_21`, configura Java para el proceso y almacena cachés locales bajo `artifacts/android/cache/` por defecto. Cada invocación crea una salida nueva en `artifacts/android/builds/<ejecución>/app/`; admite `-PhidroBuildDir` para una salida explícita. Localizar la APK en `outputs/apk/debug/` dentro de esa salida, no asumir `android/app/build/outputs`.

## Runtime exclusivo del cliente

La fuente única Capacitor es [capacitor.config.js](../capacitor.config.js). `webDir` apunta a `artifacts/android/web-runtime`; no a Admin ni a la raíz completa.

`build-web.js android` copia Frontend y el subconjunto necesario de Shared, genera configuración pública y verifica recursos. `sync-android.cjs` genera en salida limpia, sincroniza Capacitor y comprueba el contenido de `android/app/src/main/assets/public`. Conserva rollback hasta verificar; los archivos generados no son otra fuente de configuración.

[verify-client-runtime.js](../scripts/verify-client-runtime.js) comprueba HTML/CSS/JS, secciones cliente y recursos requeridos, y rechaza directorios, scripts y referencias administrativas. Una referencia textual al rechazo de rol admin no significa que exista interfaz administrativa.

## Producción y comunicación

API y Socket.IO: `https://hidro-mejora-api.onrender.com`. El script release fuerza ese destino, independientemente de una configuración local/emulador, y requiere HTTPS. No hay secretos PostgreSQL ni JWT de servidor dentro del runtime.

La release utiliza el origen virtual WebView `https://localhost`. Ese origen debe estar autorizado en CORS, pero no es el destino de REST/Socket.IO. El debug HTTP puede utilizar esquema WebView HTTP; su network security config permite cleartext únicamente para hosts locales/emulador. No se incorpora esa excepción debug a la variante release.

REST mantiene los datos de Neon mediante Render. Socket.IO usa la misma base pública, JWT de sesión, polling/WebSocket y reconexión. Eventos y ciclo de vida: [API](API.md).

## Comportamiento nativo

- **Permisos:** INTERNET, ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION y POST_NOTIFICATIONS (Android 13 o posterior). No se solicitan permisos de almacenamiento ni ubicación en segundo plano.
- **Ubicación:** `navigator.geolocation.getCurrentPosition`, petición puntual de alta precisión en Android, sin caché web y con timeout de ocho segundos. El usuario puede rechazarla o continuar sin coordenadas. Una petición fallida retira la posición anterior y los callbacks de formularios cerrados se descartan. No hay mapas nuevos ni seguimiento continuo.
- **Fotografías:** el formulario de incidencias ofrece cámara y galería mediante `@capacitor/camera`. Acepta JPG, PNG o WebP de hasta 2 MB y envía la imagen como data URL a la API.
- **Notificaciones push:** `@capacitor/push-notifications` registra el dispositivo en `POST /api/push/devices` tras el consentimiento del usuario. Al cerrar sesión se revoca con `POST /api/push/revoke`. Tocar un aviso abre la sección correspondiente, por ejemplo Incidencias. Lab usa las notificaciones internas, sin Firebase.
- **PDF:** `HidroDocumentsPlugin` registrado por MainActivity. Valida nombre y contenido, usa Storage Access Framework/ACTION_CREATE_DOCUMENT, guarda fuera del hilo visual y solicita apertura con un visor disponible. Cancelar no informa éxito; si falta visor el archivo puede seguir guardado. No requiere acceso general al almacenamiento.
- **Atrás:** cierra modal, menú o minimiza HidroBot; durante tutorial conserva el recorrido. Desde una sección secundaria vuelve a Inicio; desde Inicio/login permite salir con App. No produce un segundo logout implícito.
- **Pantalla:** márgenes edge-to-edge automáticos en Capacitor, estilos con safe areas y viewport móvil; icono y splash propios locales. El manifiesto admite cambios de orientación/configuración sin recrear toda la navegación.

## Debug, Lab y release

| Variante | Paquete | API y datos |
|---|---|---|
| Release | `pe.edu.hidromejora.app` | API oficial HTTPS, certificado permanente y WebView HTTPS. |
| Lab | `pe.edu.hidromejora.app.lab` | `http://127.0.0.1:8280` por ADB y SSH, firma local de desarrollo y datos separados. Utiliza Android 7 o posterior. |
| Debug | `pe.edu.hidromejora.app` | Desarrollo con origen local configurado. La firma de desarrollo impide actualizar la release instalada. |

Las dos APK de entrega se compilan con Node.js 22, JDK 21 y el SDK del proyecto. Para Release, prepara el archivo de firma privada según [ANDROID-RELEASE](ANDROID-RELEASE.md). Usa dos copias limpias si necesitas ejecutar ambas compilaciones en paralelo. `cap:sync` genera los recursos comunes y Gradle valida que coincidan con el destino antes de empaquetar.

```bash
npm ci
npm run android:release
# Después de terminar Release, sincroniza y compila Lab.
API_BASE_URL=http://127.0.0.1:8280 npm run cap:sync
npm run android:gradle -- :app:assembleLab :app:testLabUnitTest :app:lintLab
```

Release sale en `artifacts/android/`. Lab sale en `outputs/apk/lab/` bajo la carpeta de compilación anunciada por Gradle, o bajo el directorio indicado con `-PhidroBuildDir`. Para instalar y conectar Lab al Ubuntu del aula, sigue la [guía de Ubuntu](UBUNTU.md#5-conectar-web-panel-y-android).

El respaldo en nube y la transferencia de datos entre dispositivos quedan desactivados. Las reglas cubren Android 6–11 y Android 12 en adelante. La sesión, el estado de registro y push se almacenan cifrados en `noBackupFilesDir` con claves no exportables de Android Keystore. Las contraseñas y el DNI se usan durante la autenticación y la sesión restaurada requiere confirmación del servidor. Tras cambiar de teléfono, inicia sesión de nuevo. [Respaldo en Android](https://developer.android.com/identity/data/autobackup) · [Seguridad de red](https://developer.android.com/privacy-and-security/security-config).

## Validación

Hay pruebas unitarias del payload PDF y pruebas instrumentales de actualización, estado seguro y push. Compilarlas no equivale a ejecutarlas en un dispositivo. La APK oficial R12 se probó físicamente en un POCO M4 Pro contra producción: registro con OTP, recibos y PDF, pago simulado, incidencias con cámara, galería y ubicación, push FCM, HidroBot, persistencia, cierre de sesión y modo sin conexión. Comandos: [TESTING](TESTING.md).
