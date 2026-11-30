# Estabilización · Software I

Este informe conserva la evidencia de la estabilización previa a 1.3.0. Exposición final del jueves 3 de diciembre de 2026. Base de trabajo `3d1018b`, rama `feature/titularidad`. La base local conserva los diez pares, el administrador con 2FA, los recibos y las incidencias de demostración. El único cambio de datos en ella fue la edición auditada de los diez nombres ficticios.

## Hallazgos y correcciones

- El Compose de seis servicios montaba `node_modules` y páginas generadas en el anfitrión y dependía de imágenes previamente construidas. Ahora construye API, web y panel desde los Dockerfiles y los archivos lock. PostgreSQL tiene un volumen persistente, migraciones explícitas y contraseñas separadas por rol de laboratorio.
- El cliente del Compose monolítico consultaba `localhost` en un contenedor Alpine cuyo Nginx escucha en IPv4. El healthcheck ahora usa `127.0.0.1`. La variable `HTTP_BIND_ADDR` permite limitar los puertos del monolito a loopback durante el ensayo.
- Los fixtures de navegador y WebView aún enviaban formularios sin DNI o usaban selectores de 2FA anteriores. Se actualizó el contrato, se sembró el padrón en sus bases aisladas y se comprobó que los clientes viejos reciben un rechazo sin crear cuentas pendientes. El navegador y los tests usan sus propios orígenes.
- El despliegue kind usa los mismos valores de Compose, con Secrets separados de las ConfigMaps y un PVC. El anfitrión de prueba agotó instancias de fsnotify y denegó el ajuste de conntrack al kube-proxy inicial. La validación recuperó el clúster nuevo con parámetros explícitos de kube-proxy, conservando la configuración del anfitrión.
- El SonarQube existente quedó en bucle de reinicio porque Elasticsearch exige 8.1 GB libres. Liberé caché BuildKit y una caché Gradle duplicada con autorización. El espacio disponible seguía por debajo de ese umbral. La revisión estática se basó en el diff, la suite de código y Android Lint. El análisis SonarQube de esta revisión sigue pendiente.

## Funcionalidades

| Área | Evidencia local |
|---|---|
| Titularidad, registro y OTP | Validación PostgreSQL, código simulado aceptado por su worker, reenvío, DNI incorrecto y revalidación concurrente. Un suministro se vincula a una sola cuenta. |
| Login, 2FA y recuperación | Chromium y PostgreSQL comprobaron login con DNI, desafío 2FA, recuperación al correo verificado, contraseña nueva y revocación del JWT anterior por REST y Socket.IO. |
| Sesión Android y cierre | Pruebas del almacenamiento cifrado, restauración y revocación por API y pruebas Java. El cierre limpia las credenciales y el estado del cliente. |
| Recibos y consumo | Lectura del histórico, filtros, edición concurrente, consumo, detalle y anulación. |
| Pagos y PDF | Pago demostrativo con UUID repetido sin duplicar operación ni saldar deuda. Dos PDFs A4 descargados desde el cliente, comprobados en contenido y renderizados visualmente con Poppler. |
| Incidencias y fotografías | Alta con imagen PNG, recuperación protegida de foto, idempotencia y seguimiento visible. |
| Cortes y atención | Fechas, ámbitos, respuesta administrativa y consulta desde cliente. |
| Push | Consentimiento, instalación sintética, recepción simulada y destino protegido de eventos. |
| HidroBot | Orientación del catálogo oficial, contexto de recibos y presentación sin ejecutar HTML. |
| Perfil | Actualización y navegación móvil, estado persistido, controles después de cambiar contraseña. |
| Administración | Permisos y aislamiento del padrón, DNI enmascarado, gestión con 2FA y auditoría. El navegador cubrió usuarios, recibos, cortes, incidencias y atención. |
| Tiempo real | Socket.IO por WebSocket y polling, eventos de recibos e incidencias, revocación y drenaje tras caída de Realtime. |
| Diseño móvil | Formularios, navegación, foco, permisos y cuadros revisados en Chromium con vistas de teléfono y escritorio. Las pruebas nativas con teclado requieren un emulador o dispositivo. |

## Pruebas ejecutadas

- Unidad y contrato, **221 aprobadas**.
- Integración PostgreSQL, **97 aprobadas** y **1 omitida** por la suite para un caso histórico de recibos.
- Dominio adicional, **62 aprobadas** entre recuperación, pagos, notificaciones y documentos.
- Chromium, **18** pruebas de transición y autenticación, además de recuperación, pagos, push simulado, incidencias y perfil. También pasó la auditoría de cliente y panel desde sus dos orígenes.
- Android, **4** pruebas Java, lint y compilación de las fuentes de instrumentación aprobados. Compilación de una APK debug para emulador. Esta máquina no tenía AVD, binario de emulador ni acceso a KVM. La instrumentación, el teclado nativo, el visor Android y el push en dispositivo quedaron pendientes.
- Docker Compose, construcción sin caché desde un ZIP extraído sin `.git` ni dependencias del anfitrión. Arranque de seis servicios y tres workers, carga de diez suministros y persistencia tras reiniciar el PostgreSQL de ese proyecto de prueba. El perfil monolítico se verificó por separado.
- Kubernetes, clúster kind independiente. Se comprobaron Deployments, Services, Secrets, ConfigMaps, Job de migraciones y PVC. Los seis servicios pasaron el mismo flujo con trabajadores simulados. El PVC conservó los datos al recrear PostgreSQL. Los manifiestos base del monolito pasaron la validación del API server.

## Archivos principales

- `compose.services.yaml`, `Backend/Dockerfile`, `Frontend/Dockerfile` y el rol SQL del laboratorio para la construcción reproducible.
- `k8s/servicios/`, `k8s/base/kustomization.yaml` y `k8s/backend-deployment.yaml` para los despliegues.
- `scripts/configurar.sh`, `scripts/semilla.py`, `compose.demo.yaml` y `scripts/demo.cjs` para configurar la demostración, sembrar destinos nuevos y conservar el entorno preparado.
- Fixtures y pruebas de `Backend/test/` y `scripts/test/`, junto con el inventario SDD.
- `README.md`, `CHANGELOG.md`, `docs/TITULARIDAD.md`, `docs/UBUNTU.md` y SDD 009 para reproducir el avance.

Queda pendiente el ensayo en Ubuntu Server, la prueba de correo real y push real, el emulador o dispositivo Android, SonarQube y la publicación autorizada. El [despliegue reproducible](UBUNTU.md) incluye los comandos para un servidor limpio.
