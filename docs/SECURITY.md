# Seguridad

Resumen de los controles de Hidro-Mejora 1.3.0 R12. El comportamiento autorizado es el del código: [server.js](../Backend/server.js), [Backend/services/](../Backend/services/) y los módulos citados. Este documento no sustituye una auditoría externa.

## Identidad y sesiones

| Control | Implementación |
|---|---|
| Sesión | JWT firmado con `AUTH_TOKEN_SECRET`. En cada petición protegida se vuelven a leer de PostgreSQL la cuenta, su estado y su rol. |
| Revocación | Cambiar la contraseña, recuperarla o suspender la cuenta invalida los JWT anteriores y desconecta los sockets (`sesion:invalidada`). |
| Registro | Suministro y DNI contra el padrón ([TITULARIDAD](TITULARIDAD.md)). Los errores son genéricos (409) para no revelar qué dato falló. |
| OTP de correo | Código aleatorio de 6 dígitos que se guarda como HMAC con `EMAIL_OTP_SECRET` y se envía mediante una outbox cifrada (`EMAIL_OUTBOX_KEY`). En producción el proveedor es Gmail API (`EMAIL_PROVIDER=gmail`). Hay límites de intentos y reenvíos. |
| Acceso administrativo | Código administrativo, contraseña y TOTP obligatorio ([ACCESO-ADMIN](ACCESO-ADMIN.md)). El endpoint de clientes rechaza el rol `admin`. |
| 2FA | TOTP de 6 dígitos con secretos cifrados (`TOTP_ENCRYPTION_KEY`, con rotación mediante `TOTP_PREVIOUS_ENCRYPTION_KEYS`) y códigos de recuperación de un solo uso. [Rotación de claves](seguridad-claves-totp.md) · [pérdida del autenticador](recuperacion-cuenta-2fa.md). |
| Recuperación de contraseña | Código de 8 dígitos enviado al correo verificado, permiso de un solo uso y 2FA si la cuenta lo tiene ([password-recovery.js](../Backend/password-recovery.js)). |

## Datos personales

- El DNI del padrón se guarda solo como HMAC con `SUPPLY_OWNERSHIP_KEY` y se muestra enmascarado en el panel.
- Las contraseñas se guardan con `scrypt` y sal aleatoria. El login ejecuta `scrypt` aunque el suministro no exista, para no revelar qué cuentas existen por el tiempo de respuesta. Los tokens push, los mensajes de la outbox y los secretos TOTP se cifran con claves independientes.
- Cada cliente solo accede a su suministro, que se toma de la sesión y no del cuerpo de la petición. El administrador accede según su rol.
- El padrón registra en `padron_auditoria` quién da de alta o modifica cada titular.
- Los pagos son **simulados**: no hay pasarela, tarjetas ni cargos reales.

## API y transporte

- `helmet`, CORS con lista de orígenes permitidos (`CORS_ALLOWED_ORIGINS`), límite JSON de 3 MB y `express-rate-limit` en las rutas sensibles.
- Auth y Gateway responden JSON con una CSP estricta. El Gateway solo reenvía una lista permitida de cabeceras.
- Socket.IO valida el JWT del handshake y el `Origin`. Las salas las asigna el servidor; el cliente no puede unirse a ellas por su cuenta.
- Los servicios del laboratorio validan la sesión por introspección HMAC contra Auth, sin caché permisiva.
- Las imágenes Nginx se ejecutan sin privilegios. En los laboratorios, PostgreSQL y los servicios internos no publican puertos.

## Android

- La release solo habla HTTPS con `hidro-mejora-api.onrender.com`. El tráfico HTTP solo se permite en Lab y debug, y únicamente hacia loopback.
- La sesión y el estado de registro y de push se guardan cifrados con AES-GCM y claves no exportables de Android Keystore. El respaldo en la nube y la transferencia entre dispositivos están desactivados.
- Firebase: el archivo `google-services.json` autorizado se inyecta al compilar y no se versiona. La cuenta de servicio FCM solo existe en el servidor (`PUSH_SERVICE_ACCOUNT_FILE`). Los envíos reales requieren `PUSH_REAL_DELIVERY_ALLOWED=1`.
- La firma release usa una clave externa al repositorio, y Gradle verifica su fingerprint antes de compilar ([ANDROID-RELEASE](ANDROID-RELEASE.md)).

## Secretos y repositorio

- No se versionan `.env` privados, credenciales de Gmail, Firebase o Groq, keystores, respaldos ni datos personales. Las plantillas `.env*.example` solo contienen nombres de variables.
- `scripts/configurar.sh` genera claves aleatorias locales con `umask 077`.
- La CI tiene permisos `contents: read`, hace checkout sin credenciales persistidas y no tiene pasos de despliegue ([CI](CI.md)).
- SonarQube analiza el repositorio con la clave de proyecto `hidro-mejora-120` ([sonar-project.properties](../sonar-project.properties), [TESTING](TESTING.md#cobertura-para-sonarqube)).

## Reportar un problema

Hidro-Mejora es un proyecto académico. Para informar de una vulnerabilidad, contacta en privado al propietario del repositorio en GitHub, sin incluir datos personales ni credenciales en un issue público.
