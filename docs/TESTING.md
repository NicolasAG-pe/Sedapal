# Pruebas

Las pruebas usan `node:test` con Node.js 22. El catálogo explícito está en [scripts/test-catalog.cjs](../scripts/test-catalog.cjs) y el inventario generado, con el hash de cada archivo, en [test-inventory.md](test-inventory.md) y [test-inventory.json](test-inventory.json).

## Suites

| Comando | Alcance | Requisitos |
|---|---|---|
| `npm test` | Suite segura: 30 archivos unitarios y 7 de contrato. Sin base de datos ni proveedores reales. | Node 22 y `npm ci --prefix Backend` |
| `npm run test:unit` / `test:contract` | Subconjuntos de la suite segura | Igual |
| `npm run test:inventory` | Comprueba que el inventario y los hashes están vigentes | Igual |
| `npm run test:integration` | 18 archivos sobre PostgreSQL 18 temporal con fixtures sintéticos | `HIDRO_TEST_ISOLATED_DB=1` y `HIDRO_EMAIL_TEST_DB_PORT` |
| `npm run test:e2e` | Empaquetado del cliente en navegador | `HIDRO_PKG01_STATIC_ORIGIN` y Firefox |
| `npm run test:coverage` | Suite segura con cobertura V8 | Igual que `npm test` |
| `node Backend/test/services-smoke.cjs` | Recorrido completo de los seis servicios en Compose o kind | Laboratorio aislado ([UBUNTU](UBUNTU.md#prueba-de-los-seis-servicios)) |
| `npm run test:k8s` | Render de los overlays de `k8s/`. Las dos pruebas de SQL requieren además PostgreSQL aislado. | `npm ci`, `kubectl` y, para SQL, `HIDRO_EMAIL_TEST_DB_PORT` |
| `python3 -I scripts/test-data-dictionary.py` | Diccionario de datos y DER | Python 3 |

`-- --list` muestra la selección sin ejecutarla y `-- --report` escribe JUnit en `artifacts/tests/`. El runner limpia el entorno y limita las conexiones de Node a loopback. Las pruebas de integración crean bases hijas, por lo que solo deben apuntar a una instancia PostgreSQL desechable, nunca a Compose en uso ni a Neon.

Fuera de las suites quedan las pruebas Android en dispositivo (`scripts/test/android-*-native.cjs`), las E2E de flujos concretos (`npm run test:<flujo>:e2e`), las manuales y una prueba de correo real (`test:email:live`). Cada una documenta sus requisitos en su propio archivo y en el inventario.

Para añadir una prueba, inclúyela en un grupo de `test-catalog.cjs` o déjala fuera por defecto, y regenera el inventario con `node scripts/test-catalog.cjs --write`.

## Resultados de R12

- **Suite segura:** 224 pruebas aprobadas, 0 fallidas (`npm test`, Node 22, 30/11/2026).
- **CI:** la [ejecución 46467593559](https://github.com/NicolasAG-pe/Sedapal/actions/runs/46467593559) del PR #46 (`569ad64`) terminó correctamente en ambos jobs ([CI](CI.md)).
- **Dispositivo físico:** la APK oficial R12 se probó en un POCO M4 Pro contra producción ([ANDROID](ANDROID.md#validación)).

## Cobertura para SonarQube

La cobertura válida combina tres fuentes sobre el mismo commit y un PostgreSQL 18 efímero en tmpfs, con `hm_email_test` y `hm_fixture`:

1. `npm run test:coverage` y `HIDRO_TEST_ISOLATED_DB=1 HIDRO_EMAIL_TEST_DB_PORT=<puerto> node scripts/test-runner.cjs integration --coverage`.
2. `scripts/test/admin-e2e.cjs` con `NODE_V8_COVERAGE=<dir>` para el backend y `HIDRO_BROWSER_COVERAGE_DIR=<dir>` para Chromium.
3. `npx c8 report --temp-directory <v8 combinados> --reporter=lcovonly` y `node scripts/test/browser-coverage.cjs <dir-navegador> <browser.lcov>`.

El análisis recibe los dos LCOV en `sonar.javascript.lcov.reportPaths`. La conversión del navegador descarta HTML en línea, vendor y configuración generada, y solo acepta scripts idénticos byte a byte al repositorio. `scripts/hidrobot-groq/` y `scripts/revisar-oceano.cjs` son arneses de prueba (`sonar.tests`). El Python productivo (`k8s/servicios/render.py`, `scripts/semilla.py`) no tiene informe de cobertura, porque el entorno no incluye `coverage.py`.

