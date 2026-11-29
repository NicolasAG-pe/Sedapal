# Ubuntu Server limpio · Exposición final de Software I

La exposición es el jueves 3 de diciembre de 2026. Este procedimiento construye el cliente web, el panel y la API desde el ZIP. El perfil de seis servicios usa PostgreSQL local, correo simulado para direcciones `@example.invalid` y push simulado. La instalación real conserva su configuración de correo y exige el contacto autorizado del padrón.

## 1. Instalar las herramientas

El ejemplo usa Ubuntu Server 24.04 LTS de 64 bits. Comprueba el espacio de `/var/lib/docker`, la memoria y que tienes acceso administrativo. Las imágenes, el archivo de transferencia a kind y los datos de PostgreSQL ocupan varios GB. Comprueba el espacio con `df -h /var/lib`. [Instalación oficial de Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/).

```bash
sudo apt update
sudo apt install -y ca-certificates curl unzip python3 openssl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
printf 'Types: deb\nURIs: https://download.docker.com/linux/ubuntu\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/docker.asc\n' \
  "${UBUNTU_CODENAME:-$VERSION_CODENAME}" "$(dpkg --print-architecture)" |
  sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$(id -un)"
```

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

## 2. Transferir y preparar el ZIP

Transfiere `Hidro-Mejora-1.3.0-fuente.zip` y su archivo de verificación al directorio personal del usuario de despliegue. Usa un directorio nuevo y entra en la carpeta que contiene `compose.services.yaml`. El ZIP incluye Dockerfiles, archivos lock, migraciones, plantillas, clientes y scripts. Las claves se generan en el servidor y se guardan en archivos privados.

```bash
cd "$HOME"
sha256sum -c Hidro-Mejora-1.3.0-fuente.zip.sha256
mkdir -p "$HOME/hidro"
unzip -n Hidro-Mejora-1.3.0-fuente.zip -d "$HOME/hidro"
cd "$HOME/hidro/Hidro-Mejora-1.3.0"
test -f compose.services.yaml
umask 077
bash scripts/configurar.sh .env.services
docker compose --env-file .env.services -f compose.services.yaml config --quiet
```

## 3. Construir y levantar Compose

```bash
docker compose --env-file .env.services -f compose.services.yaml build --pull auth web admin
docker compose --env-file .env.services -f compose.services.yaml up -d --no-build --wait --wait-timeout 180
docker compose --env-file .env.services -f compose.services.yaml ps -a
curl -fsS http://127.0.0.1:8280/api/health
curl -fsS http://127.0.0.1:8281/api/auth/capabilities
```

La imagen de API se comparte entre Gateway, Auth, Billing, Operations, Notifications, Realtime y los tres workers. Cada servicio usa su proceso y credenciales de dominio. `db-init` debe finalizar con código cero. PostgreSQL conserva el volumen `datos` al reiniciar el contenedor. Solo web y panel publican puertos en loopback.

Para poblar una base **nueva y vacía** de Compose, prepara la carga y ejecútala tras finalizar `db-init`. El comando comprueba el nombre de la base, su rol y que el padrón, los suministros y los usuarios están vacíos. Puedes añadir `--pares /ruta/privada/pares.tsv` al generador para usar los diez pares entregados en una instalación nueva. La clave nueva se usa para calcular sus huellas.

```bash
mkdir -p .local
python3 scripts/semilla.py .env.services .local/demo-compose
docker compose --env-file .env.services -f compose.services.yaml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U hm_fixture -d hm_micro_lab < .local/demo-compose/semilla.sql
```

Los accesos están en `.local/demo-compose/pares.tsv` y `.local/demo-compose/admin.txt`. Activa el 2FA del administrador para editar el padrón. Si ya tienes la base privada de la exposición en el equipo de origen, usa el [arranque de esa base](TITULARIDAD.md#arrancar-la-base-de-demo-existente).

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

## 5. Mostrar web, Android y panel

- Abre web y panel en los puertos 8280 y 8281 para Compose, o 8380 y 8381 para Kubernetes. En el modo simulado usa cuentas sintéticas. El proveedor actual de la instalación real sigue siendo el configurado fuera de este perfil.
- Demuestra el control del padrón, el DNI erróneo, un alta válida y la consulta de recibos, incidencias y atención. Para mostrar el OTP en modo simulado usa el [flujo reproducible de pruebas](#prueba-de-los-seis-servicios) y el contrato de [titularidad](TITULARIDAD.md).
- Genera Android en la estación de desarrollo con Node.js 22, JDK 21 y el SDK del proyecto. Para un emulador local que acceda al proxy de Compose usa `API_BASE_URL=http://10.0.2.2:8280 npm run cap:sync` y `npm run android:gradle -- :app:assembleDebug`. Un dispositivo externo requiere un origen HTTPS autorizado en `API_BASE_URL` y su origen Capacitor en CORS. La APK release 1.3.0 se construye con la URL HTTPS de producción. Usa una compilación de laboratorio configurada para la API aislada durante el ensayo local. [Configuración Android](ANDROID.md).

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
