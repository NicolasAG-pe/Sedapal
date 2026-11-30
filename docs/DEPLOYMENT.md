# Despliegue

Hidro-Mejora se ejecuta en tres entornos que no comparten datos ni secretos.

| Entorno | Topología | Datos | Correo y push | Guía |
|---|---|---|---|---|
| Producción | Monolito en Render, panel en Vercel y APK oficial | Neon (PostgreSQL 18) | Gmail API y Firebase reales | Esta página |
| Laboratorio de servicios | Seis servicios y tres workers con Docker Compose o Kubernetes (kind) | PostgreSQL 18 local con datos ficticios | Simulados | [UBUNTU](UBUNTU.md) |
| Monolito local | `compose.yaml` con cuatro contenedores | PostgreSQL 18 local | Desactivados salvo configuración expresa | [Monolito con Docker Compose](#monolito-con-docker-compose) |

## Producción

| Componente | Destino | Configuración |
|---|---|---|
| API y workers | Render, servicio Docker `hidro-mejora-api` con raíz `Backend/`, una instancia y health check `/api/health` | Variables privadas en Render. Plantilla de nombres: [.env.example](../.env.example) y [Backend/.env.example](../Backend/.env.example) |
| Panel | Vercel, proyecto `hidro-mehora-admin` | [vercel.json](../vercel.json): `node scripts/build-web.js admin` → `artifacts/web/admin` |
| Base de datos | Neon, PostgreSQL 18, migraciones hasta 018 | [DATABASE](DATABASE.md) |
| Correo OTP | Gmail API desde el worker de correo, en el mismo contenedor de Render | `EMAIL_PROVIDER=gmail`, `GMAIL_*`, `EMAIL_WORKER_*` |
| Push | Firebase Cloud Messaging desde el worker push | `PUSH_*`. Cuenta de servicio solo en el servidor |
| HidroBot | Catálogo local o GroqCloud | `CHAT_*` ([HIDROBOT](HIDROBOT.md)) |
| Android | APK oficial en GitHub Releases | [ANDROID-RELEASE](ANDROID-RELEASE.md) |

URL públicas: API `https://hidro-mejora-api.onrender.com` · panel `https://hidro-mehora-admin.vercel.app`.

### Control de despliegues

- Render tiene desactivados el autodespliegue y las previews. Cada despliegue se lanza manualmente desde su panel con un commit concreto.
- Los dos `vercel.json` (raíz y `Backend/`) desactivan los despliegues Git de `main` y de las ramas listadas en `git.deploymentEnabled`. Antes de publicar una rama nueva, añádela con `false` en ambos archivos.
- La CI de GitHub Actions no despliega ([CI](CI.md)).
- Orden para una versión con migraciones: respaldo de Neon → migración con el rol migrador → despliegue de la API en Render → panel en Vercel → publicación de la APK.

## Monolito con Docker Compose

[compose.yaml](../compose.yaml) levanta `web` (8080), `admin` (8081), `backend` y `db`. Solo `web` y `admin` publican puertos. `backend` y `db` comparten la red interna `data`. Usa una carpeta y un nombre de proyecto nuevos para no compartir volúmenes con otra instalación.

```bash
cp -n .env.example .env          # completar con valores locales; nunca credenciales de producción
docker compose --project-name hidro-local config --quiet
docker compose --project-name hidro-local up -d --build --wait
curl -fsS http://127.0.0.1:8080/api/health
```

Para escuchar solo en loopback, define `HTTP_BIND_ADDR=127.0.0.1` en `.env`. PostgreSQL ejecuta `init.sql` y las migraciones 011, 012, 016, 017 y 018 únicamente al crear un volumen vacío. Reconstruir las imágenes no migra un volumen existente. Compose solo pasa al backend las variables declaradas en `environment`, de modo que el correo real, la recuperación y el push permanecen desactivados mientras no se configuren expresamente.

## Laboratorio de servicios

[compose.services.yaml](../compose.services.yaml) es el perfil de seis servicios con PostgreSQL local, correo y push simulados y padrón de demostración. Publica el cliente en `127.0.0.1:8280` y el panel en `127.0.0.1:8281`. Kubernetes reutiliza el mismo perfil mediante [k8s/servicios/render.py](../k8s/servicios/render.py), y los port-forward usan 8380 y 8381. La instalación completa desde cero, la semilla de datos, la conexión de Android Lab por ADB y SSH y SonarQube están en [UBUNTU](UBUNTU.md).

```bash
umask 077
bash scripts/configurar.sh .env.services
docker compose --env-file .env.services -f compose.services.yaml up -d --build --wait --wait-timeout 180
```

Añade `-f compose.conversation.yaml` para el servicio opcional de HidroBot.

### Equipo de la exposición

El equipo del autor ya tiene instancias en marcha con otros nombres y puertos. No son los de una instalación limpia:

| Instancia | Nombre | Cliente | Panel |
|---|---|---|---|
| Docker Compose | proyecto `hidro-poco-130` | 127.0.0.1:8790 | 127.0.0.1:8791 |
| Kubernetes kind | clúster `hidro-tit-audit`, namespace `hidro-final`, kubeconfig `~/.kube/hidro-tit-audit` | 127.0.0.1:8380 | 127.0.0.1:8381 |
| SonarQube | — | 127.0.0.1:9000 | — |

Android Lab siempre llama a `http://127.0.0.1:8280` en el teléfono. Usa `adb reverse tcp:8280 tcp:<puerto del cliente>` para apuntarlo a cada instancia.

## Kubernetes: perfiles anteriores

Los overlays de [k8s/](../k8s/) (`base`, `local`, `mail` y `avance19`) son perfiles del monolito anteriores al laboratorio de servicios. Se conservan porque las pruebas `npm run test:k8s` y `client-packaging` los validan. El despliegue vigente en kind es el de `k8s/servicios`. Ver [k8s/README.md](../k8s/README.md).
