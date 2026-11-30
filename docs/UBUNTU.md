# Ubuntu Server limpio

Instalación desde cero de Hidro-Mejora 1.3.0 R12 en Ubuntu Server con Docker Compose y Kubernetes (kind). Este procedimiento construye el cliente web, el panel y la API desde el ZIP. El perfil de seis servicios usa PostgreSQL local, correo simulado para direcciones `@example.invalid` y push simulado. La instalación real conserva su configuración de correo y exige el contacto autorizado del padrón.

## 1. Requisitos e instalación

Usa Ubuntu Server 24.04 LTS de 64 bits. Reserva como mínimo práctico **2 CPU, 4 GB de RAM y 20 GB libres** para Compose. Para el ensayo completo con Compose, kind y SonarQube, reserva **4 CPU, 8 GB de RAM y 35 GB libres**. SonarQube necesita margen adicional de disco para Elasticsearch. Estas cifras son presupuestos del laboratorio, sujetos al tamaño de las imágenes y los volúmenes. Comprueba `df -h /var/lib`, `free -h` y `dpkg --print-architecture`.

La instalación en línea necesita DNS y HTTPS saliente hacia los repositorios de paquetes, GitHub, Docker Hub, npm y los servidores de kind y kubectl. La estación de presentación requiere acceso SSH al servidor y un cable USB de datos para Android. Web, Admin, PostgreSQL y SonarQube pueden permanecer sin puertos públicos.

**Verificado en Debian.** Configuración de Compose desde el ZIP, generación de manifiestos, compilación de ambos clientes y análisis SonarQube local. La estabilización anterior también ejecutó Compose y kind con PostgreSQL, migración y semilla en instalaciones aisladas. **Pendiente en Ubuntu Server.** Instalación inicial, conectividad SSH del aula, recorrido con el teléfono y aprovisionamiento de una instancia nueva de SonarQube.

Desde una sesión de administrador autorizada del servidor, instala los paquetes y la fuente oficial de Docker. Sustituye `usuario_demo` por la cuenta del equipo.

```bash
apt update
apt install -y git ca-certificates curl unzip python3 openssl openssh-server
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
printf 'Types: deb\nURIs: https://download.docker.com/linux/ubuntu\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/docker.asc\n' \
  "${UBUNTU_CODENAME:-$VERSION_CODENAME}" "$(dpkg --print-architecture)" \
  > /etc/apt/sources.list.d/docker.sources
apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
usermod -aG docker usuario_demo
```

[Instalación oficial de Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/).

Abre una sesión nueva como el usuario autorizado para administrar Docker. El grupo `docker` concede acceso privilegiado al anfitrión. [Permisos de Docker](https://docs.docker.com/engine/install/linux-postinstall/).

```bash
docker version
docker compose version
mkdir -p "$HOME/.local/bin"
export PATH="$HOME/.local/bin:$PATH"
arch=$(dpkg --print-architecture)
mkdir -p "$HOME/hidro-herramientas"
cd "$HOME/hidro-herramientas"
kind_version=v0.33.0
kubectl_version=v1.37.1
curl -fLO "https://github.com/kubernetes-sigs/kind/releases/download/$kind_version/kind-linux-$arch"
curl -fLO "https://github.com/kubernetes-sigs/kind/releases/download/$kind_version/kind-linux-$arch.sha256sum"
sha256sum -c "kind-linux-$arch.sha256sum"
install -m 0755 "kind-linux-$arch" "$HOME/.local/bin/kind"
curl -fsSLo kubectl "https://dl.k8s.io/release/$kubectl_version/bin/linux/$arch/kubectl"
curl -fsSLo kubectl.sha256 "https://dl.k8s.io/release/$kubectl_version/bin/linux/$arch/kubectl.sha256"
printf '%s  kubectl\n' "$(cat kubectl.sha256)" | sha256sum -c -
install -m 0755 kubectl "$HOME/.local/bin/kubectl"
kind version
kubectl version --client
```

Mantén kind y kubectl en un directorio del usuario. [Guía oficial de kind](https://kind.sigs.k8s.io/docs/user/quick-start/) · [Instalación y comprobación de kubectl](https://kubernetes.io/docs/tasks/tools/install-kubectl-linux/).

## 2. Obtener el código y configurar el laboratorio

Descarga el ZIP fuente de la [release v1.3.0-r12](https://github.com/NicolasAG-pe/Sedapal/releases/tag/v1.3.0-r12) y su archivo de verificación en el directorio personal del usuario de despliegue. Usa un directorio nuevo y entra en la carpeta que contiene `compose.services.yaml`. El ZIP incluye Dockerfiles, archivos lock, migraciones, plantillas, clientes y scripts. Las claves se generan en el servidor y se guardan en archivos privados.

```bash
cd "$HOME"
base=https://github.com/NicolasAG-pe/Sedapal/releases/download/v1.3.0-r12
curl -fLO "$base/Hidro-Mejora-1.3.0-r12-fuente.zip"
curl -fLO "$base/Hidro-Mejora-1.3.0-r12-fuente.zip.sha256"
sha256sum -c Hidro-Mejora-1.3.0-r12-fuente.zip.sha256
mkdir -p "$HOME/hidro"
(umask 022 && unzip -n Hidro-Mejora-1.3.0-r12-fuente.zip -d "$HOME/hidro")
cd "$HOME/hidro/Hidro-Mejora-1.3.0-r12"
test -f compose.services.yaml
```

También se puede obtener por Git desde el tag de la release.

```bash
(umask 022 && git clone --branch v1.3.0-r12 https://github.com/NicolasAG-pe/Sedapal.git Hidro-Mejora-1.3.0-r12)
cd Hidro-Mejora-1.3.0-r12
git rev-parse HEAD
```

El código extraído debe ser legible por los contenedores que montan los scripts SQL. Usa `umask 022` solo al obtener el código fuente. Desde la raíz extraída o clonada, genera las claves con `umask 077` y no cambies los permisos del archivo privado. Conserva `.env.services` con permisos 0600 y usa `.env.services.example` para consultar los nombres. Si personalizas `LAB_CORS_ORIGINS`, incluye `http://localhost` para el WebView de Lab y los orígenes exactos del panel y del cliente. Mantén las credenciales y pares fuera del ZIP y del historial.

```bash
umask 077
bash scripts/configurar.sh .env.services
docker compose --env-file .env.services -f compose.services.yaml config --quiet
```

## 3. Construir y levantar Compose con PostgreSQL

```bash
docker compose --env-file .env.services -f compose.services.yaml build --pull auth web admin
docker compose --env-file .env.services -f compose.services.yaml up -d --no-build --wait --wait-timeout 180
docker compose --env-file .env.services -f compose.services.yaml ps -a
docker compose --env-file .env.services -f compose.services.yaml logs --tail=30 db-init
curl -fsS http://127.0.0.1:8280/api/health
curl -fsS http://127.0.0.1:8281/api/auth/capabilities
```

La imagen de API se comparte entre Gateway, Auth, Billing, Operations, Notifications, Realtime y los tres workers. Cada servicio usa su proceso y credenciales de dominio. `db-init` debe finalizar con código cero. PostgreSQL ejecuta `init.sql` al crear el volumen y `db-init` aplica las migraciones de la configuración, incluidas 016, 017 y 018. El volumen `datos` conserva el padrón y la operación al reiniciar. Solo web y panel publican puertos en loopback.

Para poblar una base **nueva y vacía** de Compose, prepara la carga y ejecútala tras finalizar `db-init`. El comando comprueba el nombre de la base, su rol y que el padrón, los suministros y los usuarios están vacíos. Puedes añadir `--pares /ruta/privada/pares.tsv` al generador para usar los diez pares entregados en una instalación nueva. La clave nueva se usa para calcular sus huellas.

```bash
mkdir -p .local
python3 scripts/semilla.py .env.services .local/demo-compose
docker compose --env-file .env.services -f compose.services.yaml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U hm_fixture -d hm_micro_lab < .local/demo-compose/semilla.sql
```

Los accesos están en `.local/demo-compose/pares.tsv` y `.local/demo-compose/admin.txt`. Antes de abrir el panel, [aprovisiona el código administrativo y el 2FA](ACCESO-ADMIN.md).

## 4. Desplegar los seis servicios en un clúster kind nuevo

El ejemplo crea el contexto `kind-hidro-software` con un kubeconfig independiente y un namespace `hidro`. Si ese nombre ya existe, elige uno nuevo y úsalo en todos los comandos.

```bash
kind create cluster --name hidro-software --kubeconfig "$PWD/.local/kubeconfig" \
  --config k8s/servicios/kind.yaml --wait 180s
arch=$(dpkg --print-architecture)
docker image save --platform "linux/$arch" -o .local/imagenes.tar \
  hidromejora/api:local hidromejora/web:local hidromejora/admin:local postgres:18
kind load image-archive .local/imagenes.tar --name hidro-software
k=(kubectl --kubeconfig "$PWD/.local/kubeconfig" --context kind-hidro-software)
"${k[@]}" create namespace hidro
docker compose --env-file .env.services -f compose.services.yaml config --format json |
  python3 k8s/servicios/render.py |
  "${k[@]}" -n hidro apply --server-side -f -
"${k[@]}" -n hidro wait --for=condition=complete job -l app=db-init --timeout=180s
"${k[@]}" -n hidro wait --for=condition=available deployment --all --timeout=180s
"${k[@]}" -n hidro get deployments,services,pvc,job
```

El archivo generado viaja por la tubería e incluye Secrets. Ejecuta la tubería tal como está y evita guardar su salida. El PVC `datos` debe quedar `Bound`. La base se inicia con una ConfigMap. Las migraciones usan otra ConfigMap y un Job. El perfil de kind es de un solo nodo. Si un Job falla, revisa primero los eventos, la conectividad interna y el almacenamiento antes de arrancar otro despliegue.

La semilla de Kubernetes genera su propio archivo local. Usa la misma opción `--pares` si quieres repetir los pares de la exposición.

```bash
python3 scripts/semilla.py .env.services .local/demo-k8s
"${k[@]}" -n hidro exec -i deployment/db -- \
  psql -X -v ON_ERROR_STOP=1 -U hm_fixture -d hm_micro_lab < .local/demo-k8s/semilla.sql
"${k[@]}" -n hidro port-forward --address 127.0.0.1 service/web 8380:80
"${k[@]}" -n hidro port-forward --address 127.0.0.1 service/admin 8381:80
```

Mantén los dos túneles activos en terminales distintas. Si navegas desde otra máquina, transfiere los puertos con SSH. El perfil monolítico sigue usando `compose.yaml`. Para un ensayo local limita sus puertos con `HTTP_BIND_ADDR=127.0.0.1` en la configuración privada. Los manifiestos base se pueden validar sin aplicar con `kubectl kustomize k8s/base --load-restrictor LoadRestrictionsNone`.

## 5. Conectar web, panel y Android

En la estación de presentación, asigna a `SERVIDOR` el nombre o la IP que entregue el profesor. Verifica la huella SSH con el profesor la primera vez. Deja el túnel activo en su propia terminal.

```bash
SERVIDOR=nombre-o-ip-del-servidor
USUARIO=usuario_demo
# Compose. La estación escucha en loopback.
ssh -NT -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:8280:127.0.0.1:8280 -L 127.0.0.1:8281:127.0.0.1:8281 "$USUARIO@$SERVIDOR"
# Kubernetes. Usa este comando en lugar del anterior mientras los port-forwards están activos.
ssh -NT -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:8280:127.0.0.1:8380 -L 127.0.0.1:8281:127.0.0.1:8381 "$USUARIO@$SERVIDOR"
```

Abre `http://127.0.0.1:8280` y `http://127.0.0.1:8281` en la estación. Comprueba `curl -fsS http://127.0.0.1:8280/api/health`. Para Android Lab usa un dispositivo Android 7 o posterior, Platform-Tools, USB y un equipo de confianza. Conecta el cable, acepta temporalmente su autorización de depuración e instala la APK **Lab** verificada cuando el propietario autorice la instalación. La APK Lab no se publica en la release: se compila con la [guía Android](ANDROID.md#debug-lab-y-release) o se entrega junto con su `.sha256`.

```bash
sha256sum -c Hidro-Mejora-1.3.0-r12-lab.apk.sha256
adb devices -l
adb -d install -r Hidro-Mejora-1.3.0-r12-lab.apk
adb -d reverse tcp:8280 tcp:8280
adb -d reverse --list
```

Abre **Hidro-Mejora Lab**. El destino fijo en Android es su propio `http://127.0.0.1:8280`. ADB lo redirige a la estación y SSH lleva el tráfico cifrado hasta el servidor. Cambiar a otro Ubuntu solo requiere ajustar `SERVIDOR` y retomar el túnel. Al terminar, desconecta el USB y cierra SSH. Para Compose ejecutado en la misma estación, ADB puede redirigir ese puerto directamente. Usa cuentas sintéticas. [Reenvío de puertos Android](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server#adb-reverse) · [Compilar las dos APK](ANDROID.md#debug-lab-y-release).

La APK **oficial** usa la API HTTPS de producción y no se conecta a este laboratorio.

## 6. Diagnóstico

Si un contenedor queda `unhealthy`, revisa los servicios antes de reiniciar. Si PostgreSQL muestra `Permission denied` al leer `01-init.sql`, comprueba los permisos de la copia fuente. Una inicialización interrumpida en una instalación vacía requiere volver a ensayar en un proyecto nuevo para que PostgreSQL ejecute los scripts desde el principio. Puerto 8280 ocupado en la estación suele indicar otro túnel o Compose. Usa una estación o puerto de origen disponible y conserva el destino 8280 que espera Lab.

```bash
docker compose --env-file .env.services -f compose.services.yaml ps -a
docker compose --env-file .env.services -f compose.services.yaml logs --tail=40 db db-init auth gateway
curl -si -H 'Origin: http://localhost' http://127.0.0.1:8280/api/auth/capabilities
```

Para Android, comprueba `adb devices`, `adb reverse --list` y primero `/api/health` en la estación. Si aparece un error CORS, revisa `Access-Control-Allow-Origin` y el valor de `LAB_CORS_ORIGINS`. Si un OTP simulado no llega, revisa el worker y utiliza el ensayo descrito abajo. Evita imprimir los Secrets o ejecutar el flujo de pruebas contra la base reservada para la exposición.

### Diagnóstico de red de kind

Si el Job de migración espera una base que nunca arranca, comprueba primero DNS y el aprovisionador del PVC. Esta comprobación se limita al clúster creado para la exposición.

```bash
"${k[@]}" -n kube-system logs daemonset/kube-proxy --tail=30
"${k[@]}" -n kube-system get pods
"${k[@]}" -n local-path-storage logs deployment/local-path-provisioner --tail=20
"${k[@]}" -n hidro describe pvc datos
```

En el anfitrión de esta prueba, kube-proxy falló al vigilar su archivo de configuración y al intentar ajustar conntrack. Se recuperó la red del clúster de auditoría pasando los parámetros directamente a kube-proxy, con nftables y sin ajustar conntrack. En Ubuntu limpio empieza con `k8s/servicios/kind.yaml` y comprueba los estados antes de modificar un clúster. [Opciones de kube-proxy](https://kubernetes.io/docs/reference/command-line-tools-reference/kube-proxy/).

### Prueba de los seis servicios

Con Node.js 22 en la estación de pruebas y la API aislada en loopback, instala las dependencias del repositorio con `npm ci` y `npm --prefix Backend ci`. La prueba crea cuentas y datos sintéticos. Usa una instancia separada si quieres reservar los pares para la exposición.

```bash
node Backend/test/services-smoke.cjs
```

Para correr esa prueba contra kind, conserva los túneles 8380/8381 y proporciona el kubeconfig del clúster dedicado.

```bash
HIDRO_SMOKE_KUBECONFIG="$PWD/.local/kubeconfig" \
HIDRO_SMOKE_CONTEXT=kind-hidro-software HIDRO_SMOKE_NAMESPACE=hidro \
HIDRO_SMOKE_WEB_PORT=8380 HIDRO_SMOKE_ADMIN_PORT=8381 \
node Backend/test/services-smoke.cjs
```

El ZIP permite ejecutar esta prueba sin historial Git. Para el contrato de actualización Android (`npm run test:android:upgrade`), usa una copia Git con el tag histórico `v1.0.0`.

El script verifica los roles de PostgreSQL, la recepción simulada de OTP, concurrencia, revocación, recibos, pagos, incidencias, cortes, atención, push y Socket.IO. También detiene y reanuda exclusivamente los procesos de ese despliegue aislado para comprobar recuperación.


## 7. SonarQube en un equipo de análisis

Puedes usar una instancia ya preparada por el profesor, o instalar SonarQube Community Build con PostgreSQL en un entorno separado. La instalación requiere recursos para Elasticsearch y que el administrador revise los límites del anfitrión. Para conservar métricas comparables usa el proyecto `hidro-mejora-120`, el Quality Gate del proyecto y los informes de cobertura del mismo commit. Una instancia nueva sin la línea base histórica puede calcular un período diferente. [SonarQube en Docker](https://docs.sonarsource.com/sonarqube-community-build/server-installation/from-docker-image/set-up-and-start-container.md) · [Requisitos Linux](https://docs.sonarsource.com/sonarqube-community-build/server-installation/pre-installation/linux).

Para una instancia nueva, reserva `127.0.0.1:9000` y crea este stack separado desde la raíz del proyecto. SonarQube puede tardar varios minutos. Abre su interfaz mediante SSH, configura la cuenta inicial y crea el proyecto con la clave indicada.

```bash
umask 077
mkdir -p .local/sonar
( set -o noclobber
  printf 'HIDRO_SONAR_DB_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .local/sonar/.env
  cat > .local/sonar/compose.yaml <<'YAML'
services:
  postgres:
    image: postgres:17
    environment:
      POSTGRES_USER: sonar
      POSTGRES_DB: sonar
      POSTGRES_PASSWORD: ${HIDRO_SONAR_DB_PASSWORD:?Configura el secreto local}
    volumes: [postgres:/var/lib/postgresql/data]
    healthcheck:
      test: [CMD, pg_isready, -U, sonar, -d, sonar]
      interval: 5s
      retries: 15
  sonar:
    image: sonarqube:community
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      SONAR_JDBC_URL: jdbc:postgresql://postgres:5432/sonar
      SONAR_JDBC_USERNAME: sonar
      SONAR_JDBC_PASSWORD: ${HIDRO_SONAR_DB_PASSWORD:?Configura el secreto local}
    ports: ["127.0.0.1:9000:9000"]
    volumes:
      - datos:/opt/sonarqube/data
      - extensiones:/opt/sonarqube/extensions
      - logs:/opt/sonarqube/logs
volumes:
  postgres:
  datos:
  extensiones:
  logs:
YAML
)
docker compose -p hidro-sonar --env-file .local/sonar/.env -f .local/sonar/compose.yaml config --quiet
docker compose -p hidro-sonar --env-file .local/sonar/.env -f .local/sonar/compose.yaml up -d
curl -fsS http://127.0.0.1:9000/api/system/status
```

Desde una copia **Git** de la revisión, con Node.js 22 y acceso a la instancia por loopback o HTTPS, genera ambos informes siguiendo [TESTING.md](TESTING.md#cobertura-para-sonarqube). El administrador debe habilitar el análisis y entregar un token del proyecto. En la terminal:

```bash
export SONAR_HOST_URL=http://127.0.0.1:9000
read -rsp 'Token de análisis: ' SONAR_TOKEN
printf '\n'
export SONAR_TOKEN
LCOV_NODE=/ruta/privada/node/lcov.info
LCOV_BROWSER=/ruta/privada/browser.lcov
test -s "$LCOV_NODE" && test -s "$LCOV_BROWSER"
npx --yes @sonar/scan@5.0.2 \
  -Dsonar.projectVersion=1.3.0 \
  -Dsonar.scm.revision="$(git rev-parse HEAD)" \
  -Dsonar.javascript.lcov.reportPaths="$LCOV_NODE,$LCOV_BROWSER" \
  -Dsonar.qualitygate.wait=true
unset SONAR_TOKEN
```

## 8. Alternativas para el aula

- **Sin Internet.** Prepara y verifica el ZIP, las APK, los instaladores y los binarios de la arquitectura del servidor en una máquina conectada. Construye allí las tres imágenes de Hidro-Mejora y descarga `postgres:18` y el nodo kind indicado en `k8s/servicios/kind.yaml`. Transfiere el archivo de imágenes mediante un canal autorizado y verifica su SHA-256 antes de cargarlo.

  ```bash
  # Máquina conectada, después de construir y descargar las imágenes.
  nodo=$(awk '/image: kindest\/node/ { print $2 }' k8s/servicios/kind.yaml)
  docker pull "$nodo"
  docker image save -o hidro-offline.tar hidromejora/api:local hidromejora/web:local \
    hidromejora/admin:local postgres:18 "${nodo%@*}"
  sha256sum hidro-offline.tar > hidro-offline.tar.sha256

  # Ubuntu sin Internet, con Docker ya instalado y misma arquitectura.
  sha256sum -c hidro-offline.tar.sha256
  docker image load -i hidro-offline.tar
  nodo=$(awk '/image: kindest\/node/ { print $2 }' k8s/servicios/kind.yaml)
  docker image inspect "${nodo%@*}" >/dev/null
  docker compose --env-file .env.services -f compose.services.yaml \
    up -d --pull never --no-build --wait --wait-timeout 180
  ```

  Define `nodo` desde el YAML también en Ubuntu. Si Docker no restaura la referencia por digest al cargar el archivo, verifica el checksum del archivo y pasa la etiqueta cargada con `kind create cluster --image "${nodo%@*}"` y los demás argumentos de la sección 4. Para SonarQube sin Internet, usa el informe local aprobado y una instancia preparada con su scanner y analizadores disponibles. Verifica el recorrido de contingencia antes de la exposición. [kind sin Internet](https://kind.sigs.k8s.io/docs/user/working-offline/).

- **Sin permiso administrativo.** Pide al profesor una cuenta con Docker/Compose ya aprovisionados o un entorno rootless autorizado. Puedes instalar `kind` y `kubectl` en `$HOME/.local/bin`. Para kind rootless comprueba cgroups v2 y delegación con el operador. Si solo tienes acceso a un clúster que ya provee el curso, usa un namespace concedido y un registro de imágenes autorizado. Si faltan ambos permisos, haz el recorrido desde un equipo preparado y muestra en el servidor los artefactos y verificaciones disponibles. [kind rootless](https://kind.sigs.k8s.io/docs/user/rootless/).
