# Laboratorio local — requisitos de construcción

## Laboratorio Compose de los servicios extraídos (MS-02 y MS-03)

`compose.microservices.yaml` ejecuta únicamente los procesos ya implementados:
db (PostgreSQL 18 sintético exclusivo), db-init (aplica `init.sql` y las
migraciones repetibles 003/006/007/011 y termina), auth, notifications y el
worker existente `Backend/workers/email-outbox.cjs` empaquetado en la imagen de
Auth. El proyecto Compose tiene identidad propia `hidro-ms120-lab`: levantar
este archivo no crea, modifica ni detiene la pila del monolito (`compose.yaml`).
No hay gateway, Billing, Operations ni clientes: no están extraídos todavía.

Solo procesos internos: ningún servicio publica puertos; todo el tráfico queda
en la red `interna` con `internal: true` (sin salida a Internet). Los secretos
no se versionan: se generan en `.env.microservicios` (ignorado por Git) siguiendo
`.env.microservicios.example`; compose falla de forma explícita si falta alguno.
La base es sintética y aislada (`hm_email_lab`, usuario `hm_fixture`, valores
etiquetados como fixture al igual que en CI). En este laboratorio el rol es
superusuario de su instancia: la separación de roles SQL queda para la etapa de
independencia de almacenes.

```sh
cp .env.microservicios.example .env.microservicios
# Completar las claves y LAB_DB_PASSWORD con openssl rand (ver la plantilla) y chmod 600.
docker compose --env-file .env.microservicios -f compose.microservices.yaml up -d --build
docker compose --env-file .env.microservicios -f compose.microservices.yaml ps
```

Comprobación de comunicación entre procesos independientes: registrar una
cuenta contra Auth (contenedor `auth`), ver la fila `pendiente` de
`correo_outbox` en `db`, arrancar el worker y comprobar la transición a
`aceptado` con `proveedor_id` `stub-…` — un id que solo Notifications puede
devolver. Control negativo: con `notifications` detenida el trabajo nunca pasa
a `aceptado` (queda en reintento con ambigüedad, sin `proveedor_id`) y al
reanudar Notifications la entrega continúa sin reiniciar Auth ni el monolito.

Para detener el laboratorio: `docker compose --env-file .env.microservicios
-f compose.microservices.yaml stop`. No usar `down -v` ni `prune` sin
autorización: el volumen `hidro-ms120-lab_datos_lab` solo contiene datos
sintéticos del laboratorio, pero la limpieza de volúmenes no es decisión
automática.

## Laboratorio con cliente y panel — MS-04

`compose.integration.yaml` añade Backend como entrada HTTP y Socket.IO y
sirve cliente y panel en `127.0.0.1:8180` y `127.0.0.1:8181`. PostgreSQL,
Auth, Notifications y el worker usan la red interna. La base es temporal y
Notifications usa el stub de correo. La [guía local](../LOCAL-DEVELOPMENT.md)
incluye los comandos y la [matriz de pruebas](06-pruebas-validacion.md)
registra el alcance comprobado.

## Laboratorio de servicios separados — MS-05

`compose.services.yaml` ejecuta los seis procesos y sus tres workers. Usa
PostgreSQL sintético, roles separados y entrada en 8280/8281. El proyecto
se llama `hidro-ms120-services`. Consulta los [comandos](10-laboratorio-servicios.md#arranque-y-validación).
Las regresiones PostgreSQL del modo anterior usan otra instancia aislada.

El laboratorio integrado y la instalación de `compose.yaml` tienen identidades
y redes distintas. Usa el archivo que corresponde al alcance de la prueba.

Cada laboratorio conserva identidad exclusiva `hidro-ms120-<identificador>`,
sin container_name fijo, redes/volúmenes externos ni referencias a instalaciones
previas. Solo web y Admin publicarán puertos loopback disponibles; PostgreSQL,
gateway y dominios serán internos. Variables nuevas generadas localmente y
guardadas con modo 0600 fuera de Git; ningún .env privado existente se cargará.

Servicios previstos: web, admin, gateway, auth, billing, operations,
notifications, realtime, postgres. Cada proceso tendrá healthcheck y cierre
SIGTERM propio. Proveedores externos simulados; sin credenciales reales.
No usar el supervisor común que detenga API cuando falle un worker.

El inicializador deberá rechazar un destino existente, preparar un esquema
sintético identificado y aplicar solo migraciones del perfil elegido. Probar
perfil con piloto y perfil sin piloto separadamente. Roles de ejecución sin
SUPERUSER, CREATEDB, CREATEROLE ni propiedad de tablas ajenas; migrador separado.

La detención usará `docker compose -p IDENTIDAD -f ARCHIVO stop`, después de
verificar etiquetas del proyecto. No usar down -v, prune ni borrar volúmenes.
La guía definitiva incluirá comandos reales solo cuando esos archivos existan
y se hayan probado.

## Referencia ejecutada

Se creó `/tmp/hidro-ms-audit-120` desde `git archive` del SHA auditado, sin
archivos privados. Se ejecutaron npm ci Backend, inventario y suite segura en
un contenedor temporal de una imagen local con Node 22.23.4. El historial Git
se montó en solo lectura para la prueba de actualización Android. Dependencias
instaladas desde el lock con scripts de instalación deshabilitados.

Esta ejecución no levantó la aplicación ni PostgreSQL y no envió correo,
push ni pagos. No acredita independencia de servicios.
