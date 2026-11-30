# APK release de Hidro-Mejora

> Candidata local 1.3.0, versionCode 11. Las versiones citadas en las evidencias anteriores corresponden a sus respectivas compilaciones.


Distribución directa por APK. No se genera AAB ni se publica en Google Play.
Se conserva Capacitor 7, Java 21 y `pe.edu.hidromejora.app`.
La primera release distribuida es `versionCode 2`, `versionName 1.0.0`.
En ese avance histórico se compiló un **candidato 1.1.0 / versionCode 3**,
sin publicar. La [validación nativa del avance 16](pruebas/android-1.1.0-nativo.md)
comprobó firma, instalación sobre la APK oficial y conservación de localStorage
en un AVD Android 15. [Transición OTP y pendientes productivos](android-transicion.md).
Fuente del versionado: [android/app/build.gradle](../android/app/build.gradle); entorno nativo: [ANDROID](ANDROID.md).

## Candidata local 1.2.0: preparación oficial

Versión1.2.0/código6, firma permanente original y paquete oficial. No publicada.
Upgrade1.1.2→1.2.0 aprobado en AVD offline sin desinstalación ni pérdida de
UID/fecha/localStorage. No equivale a nueva prueba física.
[Plan, APK/hash y condiciones pendientes](LANZAMIENTO-OFICIAL-120.md).

## Candidata local 1.1.2: sesión automática después del OTP

Versión 1.1.2/código 5, misma identidad y firma permanente. Archivo local:
`artifacts/android/hidro-mejora-v1.1.2-release.apk`, 3.405.717 bytes.
SHA-256: `a6b81541a210e79ffb6ec8a38c79b8b1260758ab45c246b81fca45ee4439ed93`.
No publicada; la APK 1.1.1 y su checksum permanecen intactos.

El acceso automático exige la respuesta ampliada de `POST /api/auth/verify-email`.
Este backend se validó aisladamente y **no se desplegó**: contra un servidor que
todavía responde sin JWT se mantiene el login normal. No requiere migraciones.
WebView Android real verificó almacenamiento cifrado, recuperación y logout;
el informe distingue estas pruebas de Chromium y de la release firmada.
[Resultados y requisitos de publicación](pruebas/android-otp-sesion-automatica.md).

## Candidata 1.1.1 para publicación por Internet

Se compiló 1.1.1/código 4 con Java 21 y el script oficial, conservando todos los
artefactos anteriores. La firma coincide con la APK pública 1.0.0 y el fingerprint
permanente. API y Socket.IO usan `https://hidro-mejora-api.onrender.com`; el runtime
contiene HidroBot, OTP y sesión segura, sin Admin ni secretos privados conocidos.

Archivo: `artifacts/android/hidro-mejora-v1.1.1-release.apk`, 3.405.385 bytes.
SHA-256: `541b4c9d70a52396266358d786032db47c85e99aa2ae4d7ae1bcf5eb28c3bb4b`.
[Descarga pública de la prerelease](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.1.1/hidro-mejora-v1.1.1-release.apk).
Tag `v1.1.1`, fuente `40ea51e`; la release estable v1.0.0 sigue siendo Latest.
Es una candidata para prueba física: la publicación definitiva de OTP depende del
worker, actualmente apagado. Las pruebas de Chromium no certifican funcionamiento
nativo ni conexión móvil del teléfono. [Informe de publicación](pruebas/publicacion-internet-gmail.md).

## Candidata local del avance 17

La [validación de sesión, OTP y ubicación](pruebas/android-sesion-persistente.md)
compiló otra candidata 1.1.0/3 desde `5f73bcf`, en salida Gradle exclusiva,
sin sobrescribir el artefacto del avance 16. Usa la misma firma permanente,
runtime HTTPS nuevo y no es depurable. SHA-256:
`d8632a4ae4a39e3d7a501bd05ed72e63717e32e63269389ba71a9a29d0fd8f71`.
APK, material de firma y reportes privados siguen fuera de Git; no se distribuyó.
Los resultados de actualización/instrumentación y requisitos pendientes quedan
en ese informe. La única APK publicada sigue siendo 1.0.0/código 2.

## Publicación y validación de v1.0.0

Publicada el 8 de octubre de 2026, tag `v1.0.0`, commit `135cb54173ee60e2f528738805564773e3c32e8b`.

- [GitHub Release](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.0.0).
- [Descarga directa de la APK](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.0.0/hidro-mejora-v1.0.0-release.apk).
- Artefacto publicado: `hidro-mejora-v1.0.0-release.apk`, **3.389.545 bytes**. Este tamaño identifica esa APK, no todos los builds futuros.

La APK `hidro-mejora-v1.0.0-release.apk` fue instalada y validada en un teléfono
físico por el propietario: instalación, login, perfil, dashboard, recibos, PDF,
pagos, incidencias, fotografía, ubicación, cortes, atención, notificaciones,
logout, botón Atrás y Socket.IO/tiempo real con Admin, todos correctos.

SHA-256 del APK validado:

```text
577ac34bef2c8c6b3cec7954fd860cf78809ab58bfb66f424bcdbaf5202d23d5
```

Compatibilidad: Android 6.0 (API 23) o superior. La distribución es por APK
firmada; el archivo binario se adjunta a GitHub Releases y no se versiona en Git.

## Identidad de firma permanente

La clave permanente reside en un directorio privado externo al repositorio.
La ubicación convencional del directorio es `~/.config/hidro-mejora/signing/`;
el archivo concreto se proporciona mediante `HM_RELEASE_STORE_FILE`.
Es PKCS12, RSA de 3072 bits, SHA256withRSA, con validez de 10000 días.
El directorio tiene permisos 700 y los archivos 600. Nunca limpiar ese directorio,
recrear la clave ni utilizar la firma debug para releases.

`~/.config/hidro-mejora/signing/release.env` contiene exclusivamente:

- `HM_RELEASE_STORE_FILE`: ruta absoluta del keystore externo.
- `HM_RELEASE_STORE_PASSWORD`: contraseña privada del keystore.
- `HM_RELEASE_KEY_ALIAS`: alias privado existente.
- `HM_RELEASE_KEY_PASSWORD`: contraseña privada de la clave.

El script lee este archivo sin ejecutarlo ni imprimirlo. Se puede elegir otro
archivo privado externo con `HM_RELEASE_ENV_FILE`, o proporcionar las cuatro
variables en el entorno. No pasar secretos como argumentos `-P` ni activar
`set -x`. No copiar credenciales al repositorio, logs, tickets o GitHub.

[android/release-certificate.sha256](../android/release-certificate.sha256) contiene únicamente el fingerprint público
SHA-256 del certificado. Es la referencia pública para comparar la firma de la APK
y es distinto del SHA-256 del archivo APK indicado arriba. Se puede versionar: no contiene la clave privada.
Gradle verifica ese fingerprint, la validez del certificado y el acceso a la
clave antes de compilar release. No cambiar el fingerprint para aceptar otra
clave: se perdería la compatibilidad de actualización de los APK distribuidos.

## Compilar

Desde Sedapal:

```bash
npm ci
npm run android:fcm:release -- --config "$FIREBASE_ANDROID_CONFIG"
```

La revisión mantiene `versionName 1.3.0` y usa `versionCode 12`. Apunta `FIREBASE_ANDROID_CONFIG` al archivo privado autorizado de `hidromejora-push-dev` para `pe.edu.hidromejora.app`. El script valida el proyecto y el paquete antes de compilar. La APK Lab usa el paquete `.lab`, HTTP de loopback por ADB y las notificaciones internas.

El proceso selecciona Java 21 sin cambiar Java global, configura la API y
Socket.IO en `https://hidro-mejora-api.onrender.com`, genera un runtime nuevo
exclusivamente desde Frontend, verifica que no haya código Admin y sincroniza
Capacitor. Después ejecuta `assembleRelease`, `testReleaseUnitTest`, `lintRelease`
y la compilación de los tests instrumentales debug. No modifica PostgreSQL.

No ejecutar un `cap sync` local/emulador entre la generación del runtime de
producción y la compilación release. Utilizar siempre el script completo.
Las variables de desarrollo de `.env.android` permanecen independientes.

El script deriva el nombre del versionName de Gradle. En el avance 16 generó
`artifacts/android/hidro-mejora-v1.1.0-release.apk` y su checksum, solo locales.
El APK publicado v1.0.0 y su checksum se conservan; no se reemplazó ningún asset.
El informe nativo identifica el checksum exacto y las fuentes compiladas.
Cada build usa una salida nueva bajo `artifacts/android/builds/`.
Los logs locales ocultan los valores de firma. Si la APK de esa versión ya
existe, el script se detiene; no la sobrescribe. Una compilación exitosa no
sustituye las verificaciones del artefacto ni la prueba de la release en celular.

Para una actualización, incrementar `versionCode` en
`android/app/build.gradle`; conservar applicationId y exactamente la misma clave.
La propuesta del avance 15 usa código 3, versión 1.1.0 por el nuevo flujo OTP.
La compilación y prueba de actualización del avance 16 conservan esos valores.
Antes de distribuir, comprobar que sea superior a cualquier código realmente
entregado; una corrección posterior requerirá otro código mayor. No basta con
cambiar versionName para actualizar una instalación.
Conservar APK distribuidos, SHA-256 y fingerprint público del certificado.

## Verificar antes de distribuir

- Ejecutar las pruebas JavaScript/configuración y la regresión de Perfil.
- Revisar pruebas unitarias Android y el informe lint generado.
- Verificar la firma con `apksigner verify --verbose --print-certs`.
- Comparar el SHA-256 del certificado con `android/release-certificate.sha256`.
- Revisar applicationId, versiones y `debuggable=false` en el manifiesto del APK.
- Comprobar runtime completo, sin Admin ni secretos; API/Socket.IO deben usar Render.
- No deben existir destinos API a 127.0.0.1, 10.0.2.2 o Cloudflare.
- `https://localhost` es el origen interno seguro de Capacitor; no es el backend.
- Comprobar checksum del APK y probar login, Perfil, PDF, permisos, Atrás y tiempo real
  en un teléfono físico con la release, no solo con el build debug.

## Cierre y publicación de futuras versiones en GitHub

Después de compilar, verificar e instalar la release en un dispositivo físico:

1. Revisar cambios y secretos; versionar solo configuración, scripts, documentación y fuentes legítimas. No incluir la APK, keystore, archivos privados ni respaldos en el commit.
2. Actualizar [CHANGELOG](../CHANGELOG.md), versionCode/versionName y la evidencia de validación de la nueva versión. No reemplazar los datos históricos de v1.0.0 con resultados de otro artefacto.
3. Crear el commit, subirlo y vincular el tag de la nueva versión exactamente a ese commit validado. No mover un tag distribuido para ocultar un cambio posterior.
4. Crear una GitHub Release con título Hidro-Mejora y versión; incluir compatibilidad, versionCode, alcance y SHA-256 real. Adjuntar solamente la APK firmada correspondiente.
5. Comprobar el asset publicado, descarga, tamaño y checksum desde una copia descargada; conservar APK anteriores e identidad de firma.

La documentación posterior puede avanzar en main sin modificar el tag ni la APK distribuida. GitHub Releases no actualiza automáticamente las instalaciones del celular.

## Primera instalación y futuras actualizaciones

La APK debug existente usa otro certificado y no puede actualizarse directamente
con esta release. Para pasar a release, el propietario debe retirar la debug e
instalar la release. Eso elimina el almacenamiento local de la debug; los datos
remotos de Neon permanecen. No desinstalar automáticamente ni modificar Neon.

Una vez instalada la primera release, las próximas APK firmadas con la misma
clave y con versionCode mayor se instalan como actualizaciones conservando el
almacenamiento de la aplicación. El sistema no añade un actualizador automático:
la distribución e instalación siguen siendo manuales.

## Respaldo seguro de la clave

Respaldar TODO `~/.config/hidro-mejora/signing/`: keystore, archivo privado de
credenciales y fingerprint. La clave y sus contraseñas son necesarias para
continuar distribuyendo actualizaciones. La clave debug no permite recuperarla.

Ejemplo de archivo cifrado con GnuPG, fuera del repositorio. Solicita una
contraseña de respaldo de forma interactiva; no escribirla en el comando:

```bash
umask 077
mkdir -p "$HOME/.config/hidro-mejora/recovery"
chmod 700 "$HOME/.config/hidro-mejora/recovery"
HIDRO_SIGNING_BACKUP="$HOME/.config/hidro-mejora/recovery/signing-$(date +%Y%m%d_%H%M%S).tar.gpg"
(set -o pipefail; tar -C "$HOME/.config/hidro-mejora" -cf - signing |
  gpg --symmetric --cipher-algo AES256 --output "$HIDRO_SIGNING_BACKUP")
```

Guardar al menos una copia cifrada en un medio independiente del equipo.
Guardar la contraseña de respaldo en un gestor de contraseñas separado y
comprobar que se puede descifrar/listar el archivo antes de darlo por válido:

```bash
(set -o pipefail; gpg --decrypt "$HIDRO_SIGNING_BACKUP" | tar -tf -)
```

Para comprobar una recuperación completa, extraer en un directorio privado
nuevo (700), no sobre la clave activa. Reaplicar 600 a los archivos, verificar
que el certificado coincide con el fingerprint público y comprobar la apertura
del keystore sin imprimir alias ni contraseñas. Si la ruta cambia al recuperar,
ajustar SOLO `HM_RELEASE_STORE_FILE` en la configuración privada.
Nunca subir el backup, el keystore o las credenciales a GitHub.

Cobertura de pruebas y distinción entre ejecución y compilación: [TESTING](TESTING.md).

Documentación Android: [firma](https://developer.android.com/studio/publish/app-signing)
y [versionado](https://developer.android.com/studio/publish/versioning).
