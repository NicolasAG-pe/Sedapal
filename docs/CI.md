# Integración continua

El workflow [.github/workflows/ci.yml](../.github/workflows/ci.yml) se ejecuta en `ubuntu-24.04` con Node.js 22. No tiene secretos ni pasos de despliegue.

| Job | Contenido |
|---|---|
| **Unitarias y contratos (Node 22)** | `npm ci` de Backend desde el lockfile, comprobación del inventario (`test-catalog.cjs --check`) y `npm test -- --report` |
| **Integración sintética (PostgreSQL 18)** | Depende del anterior. Crea un PostgreSQL 18 efímero en tmpfs con fixtures sintéticos y ejecuta la suite de integración. |

- **Eventos:** pull requests hacia `main`, push a `chore/**`, `feature/**`, `fix/**` e `integration/**` y ejecución manual.
- **Seguridad:** permisos `contents: read`, checkout sin credenciales persistidas, acciones fijadas por SHA, 10 minutos máximo por job y concurrencia por referencia.
- **Artefactos:** solo JUnit y `run.json`, conservados siete días.

La comprobación local del workflow es `node scripts/check-ci.cjs --self-test`. Usa la dependencia de desarrollo `yaml`, que se instala con `npm ci` en la raíz.

## Última ejecución de la versión

La R12 se integró con el [PR #46](https://github.com/NicolasAG-pe/Sedapal/pull/46). Su [ejecución 46467593559](https://github.com/NicolasAG-pe/Sedapal/actions/runs/46467593559) sobre `569ad64` terminó correctamente en ambos jobs.

## Despliegues

La CI no despliega, pero un push puede activar integraciones externas conectadas al repositorio. Antes de publicar una rama nueva, añádela con `false` en `git.deploymentEnabled` de los dos `vercel.json`. Ver [DEPLOYMENT](DEPLOYMENT.md#control-de-despliegues).
