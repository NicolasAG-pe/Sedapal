# APK release de Hidro-Mejora

Distribución directa por APK desde GitHub Releases, sin AAB ni Google Play. Paquete `pe.edu.hidromejora.app`, Capacitor 7 y Java 21. Fuente del versionado: [android/app/build.gradle](../android/app/build.gradle). Entorno nativo: [ANDROID](ANDROID.md).

## Versión vigente

| Campo | Valor |
|---|---|
| Release | [v1.3.0-r12](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12) |
| versionName / versionCode | 1.3.0 / 12 |
| APK oficial | [Hidro-Mejora-1.3.0-r12-oficial.apk](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.3.0-r12/Hidro-Mejora-1.3.0-r12-oficial.apk) y su `.sha256` |
| Código fuente | [Hidro-Mejora-1.3.0-r12-fuente.zip](https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.3.0-r12/Hidro-Mejora-1.3.0-r12-fuente.zip) y su `.sha256` |
| Procedencia | La APK y el ZIP se generaron desde `8399f26`. El tag apunta a `0326f67`, que solo añade la exclusión de despliegue de `vercel.json`. |
| Certificado | Fingerprint público en [android/release-certificate.sha256](../android/release-certificate.sha256) |

La APK **Lab** (`pe.edu.hidromejora.app.lab`) no forma parte de la release pública. Se compila localmente para el laboratorio y usa otra firma, por lo que no actualiza la APK oficial ni otras Lab firmadas con una clave distinta.

Releases anteriores: v1.0.0 (versionCode 2), v1.1.1, v1.2.0, v1.2.4, v1.3.0 (versionCode 11) y v1.3.0-r12 (versionCode 12). El detalle está en el [CHANGELOG](../CHANGELOG.md).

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

El script deriva el nombre de la APK del versionName de Gradle y crea cada compilación en una salida nueva bajo `artifacts/android/builds/`. Si la APK de esa versión ya existe, se detiene sin sobrescribirla. Los logs ocultan los valores de firma. Una compilación exitosa no sustituye la verificación del artefacto ni la prueba en un teléfono.

Para publicar una actualización, incrementa `versionCode` en `android/app/build.gradle` por encima de 12 y conserva el applicationId y la misma clave. Cambiar solo versionName no actualiza una instalación. Conserva las APK distribuidas, sus SHA-256 y el fingerprint del certificado.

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
