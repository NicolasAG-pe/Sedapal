# Acceso administrativo · 1.3.0

El panel usa `POST /api/auth/admin/login` con `codigo_admin` y `password`. Devuelve un desafío que se completa en `POST /api/auth/2fa/login`. El endpoint de clientes solo admite el rol `usuario`. La contraseña, la identidad del administrador y el secreto TOTP existente se conservan.

## Actualizar una base aislada

1. Confirma la URL directa y el nombre de la base aislada. Usa el rol propietario o migrador para la DDL con un perfil PostgreSQL privado. Asegúrate de tener `007_usuario_2fa.sql` y `016_padron_titularidad.sql` aplicadas. En el perfil de servicios configura los roles y aplica 015 antes de 016 y 017. Si ya aplicaste 016, ejecuta solo 017.
2. Desde la raíz de la revisión, aplica la migración y localiza el identificador del administrador existente en la sesión privada del operador.

```bash
psql -X --dbname=service=hidro_migracion_aislada -v ON_ERROR_STOP=1 \
  -f Base-de-Datos/migrations/017_acceso_administrativo.sql
psql -X --dbname=service=hidro_migracion_aislada -v ON_ERROR_STOP=1 -c \
  "SELECT u.id_usuario, u.activo, COALESCE(m.activo,false) AS segundo_factor
   FROM usuarios u LEFT JOIN usuario_2fa m USING(id_usuario) WHERE u.rol='admin';"
```

Compose con servicios y el Job de kind aplican 017 sobre sus bases de laboratorio. Las variantes monolíticas aplican los SQL de inicialización al crear volúmenes. En un volumen existente, aplica 017 con el migrador antes de actualizar la API.

## Aprovisionar el administrador existente

Con Node.js 22 y dependencias del Backend, prepara un archivo de entorno privado fuera del repositorio con permisos 0600. Configura `DATABASE_URL` del migrador hacia la base nueva, `HM_ADMIN_DATABASE`, `HM_ADMIN_ID` y `TOTP_ENCRYPTION_KEY`. Para conservar un factor ya configurado, el runtime debe conservar las claves TOTP vigentes y las claves previas necesarias. Usa un directorio privado 0700 para archivos de salida nuevos.

Si ya hay 2FA activo, pasa directamente a **Asignar código**. Si falta el segundo factor, el operador debe preparar el QR con la contraseña vigente, escanearlo en su autenticador y confirmar dentro de cinco minutos. Ejecuta los siguientes comandos en Bash y proporciona la contraseña y el OTP por stdin.

```bash
umask 077
PRIV=/ruta/privada/acceso-admin
mkdir -p "$PRIV"
read -rsp 'Contraseña actual: ' CLAVE; printf '\n'
printf '%s\n' "$CLAVE" | node --env-file="$PRIV/.env" \
  Backend/maintenance/admin-access.cjs preparar "$PRIV/alta-totp.png"
unset CLAVE
# Abre el QR localmente y escanéalo en el autenticador autorizado.
read -rsp 'Código TOTP: ' TOTP; printf '\n'
printf '%s\n' "$TOTP" | node --env-file="$PRIV/.env" \
  Backend/maintenance/admin-access.cjs confirmar "$PRIV/recuperacion.txt"
unset TOTP
```

**Asignar código** con el segundo factor activo.

```bash
node --env-file="$PRIV/.env" Backend/maintenance/admin-access.cjs codigo "$PRIV/codigo-admin.txt"
```

El comando vincula un código aleatorio al administrador existente. PostgreSQL guarda solo su SHA-256 y exige unicidad. El archivo de código, el QR y los códigos de recuperación quedan bajo custodia privada. El panel nunca solicita DNI ni suministro al administrador. El 2FA no se puede desactivar desde el panel.

En la demo Compose el administrador y su contraseña inicial están en la salida privada de `scripts/semilla.py`. Para usar el aprovisionador con una base en la red interna, ejecuta Node en un contenedor autorizado de esa red con el repositorio montado, dependencias del Backend y el directorio privado de salida. Identifica en `DATABASE_URL` el host de la base y el rol migrador.

## Validar antes del corte

Comprueba el login del administrador con código y contraseña, el desafío sin JWT, la confirmación 2FA, el acceso al padrón y el rechazo cruzado de credenciales de cliente y de administrador. Actualiza la API y el panel en la misma ventana. Mantén la revisión anterior disponible hasta verificar el inicio de sesión nuevo.
