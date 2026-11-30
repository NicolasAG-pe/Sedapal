# Kubernetes

## Perfil vigente: seis servicios en kind

[servicios/render.py](servicios/render.py) recibe la salida de `docker compose -f compose.services.yaml config --format json` y genera Deployments, Services, ConfigMaps, Secrets, el PVC `datos` y el Job `db-init` (migraciones 003–018). [servicios/kind.yaml](servicios/kind.yaml) define un clúster de un nodo. La salida contiene Secrets: aplícala por tubería sin guardarla.

```bash
docker compose --env-file .env.services -f compose.services.yaml config --format json |
  python3 k8s/servicios/render.py | kubectl -n hidro apply --server-side -f -
```

Procedimiento completo, semilla y port-forward (8380 y 8381): [docs/UBUNTU.md](../docs/UBUNTU.md#4-desplegar-los-seis-servicios-en-un-clúster-kind-nuevo).

## Perfiles anteriores del monolito

Se conservan porque `npm run test:k8s` y `scripts/test/client-packaging.test.cjs` los validan. No forman parte del despliegue vigente.

| Carpeta | Contenido |
|---|---|
| `base/` y manifiestos raíz | API monolítica, web, admin y PostgreSQL con migraciones 011–018 |
| `mail/` | Worker de correo opcional |
| `local/` | Overlay del clúster `sedapal-test` (8082/8083) |
| `avance19/` | Overlay aislado `hidro-avance19` (8084/8085) con scripts de arranque y verificación |

Compruébalos sin aplicar con `kubectl kustomize k8s/base --load-restrictor LoadRestrictionsNone`.
