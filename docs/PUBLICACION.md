# Integración y publicación de Hidro-Mejora 1.3.0

## Revisión Android 12 de 1.3.0

La revisión parte de `v1.3.0` (`cc0a681`) en `fix/revision-130`. Tras autorizar un PR y aprobar CI, verifica un respaldo de Neon, aplica 018 con el perfil migrador y actualiza primero la API. Verifica el registro con el proveedor Gmail vigente y la política por suministro antes de actualizar el panel y distribuir Android. Consulta [Titularidad](TITULARIDAD.md).

Si se autoriza la distribución, usa una referencia distinta como `v1.3.0-r12` con APK oficial, ZIP y SHA-256 propios. Conserva la etiqueta y los archivos de `v1.3.0`. La APK Lab se entrega por un canal local. Verifica en un dispositivo autorizado la actualización firmada y la recepción FCM con datos de ensayo.

## Publicación original de 1.3.0

Repositorio `NicolasAG-pe/Sedapal`. Rama candidata `feature/titularidad`. Ejecuta las etapas siguientes únicamente con autorización para cada acción remota. Conserva el ZIP, las dos APK, el inventario y los informes en la carpeta de entrega local.

## 1. Revisar y abrir el PR

Con Git y GitHub CLI autenticados por el responsable, actualiza las referencias y comprueba la rama. Si la rama no contiene el último `origin/main`, detén la publicación e integra esos cambios localmente de forma autorizada. Repite las pruebas afectadas y vuelve a construir los artefactos si cambia el código.

```bash
git switch feature/titularidad
git status --short --branch
git fetch origin main
git merge-base --is-ancestor origin/main HEAD
git rev-list --left-right --count origin/main...HEAD
git diff --check origin/main...HEAD
git ls-tree -r --name-only HEAD
git push -u origin feature/titularidad
gh pr create --repo NicolasAG-pe/Sedapal --base main --head feature/titularidad --draft \
  --title 'Hidro-Mejora 1.3.0' --body-file /ruta/privada/resumen-pr.md
```

Incluye en el resumen el commit, las pruebas, el resultado de SonarQube y la coordinación de la migración 016 y el [acceso administrativo 017](ACCESO-ADMIN.md). Antes del push comprueba los controles de Vercel de ambas raíces y que los despliegues de Render sigan en modo manual. Los workflows de la rama y del PR ejecutan primero Node 22 y luego integración sintética en PostgreSQL 18.

## 2. Comprobar CI y actualizar main

```bash
REPO=NicolasAG-pe/Sedapal
PR=$(gh pr view feature/titularidad --repo "$REPO" --json number --jq .number)
gh pr ready "$PR" --repo "$REPO"
gh pr checks "$PR" --repo "$REPO" --watch --fail-fast
gh pr view "$PR" --repo "$REPO" --json mergeStateStatus,reviewDecision,headRefOid
```

Exige ambos jobs verdes, revisión aprobada conforme a las reglas de la rama y SonarQube aprobado para el SHA de la candidata. La APK 1.3.0 usa la API HTTPS oficial y necesita el registro y login con DNI. Coordina la migración 016 y el [acceso administrativo 017](ACCESO-ADMIN.md), el padrón de cuentas existentes, los clientes y la ventana de despliegue siguiendo [Titularidad](TITULARIDAD.md). Si todavía falta validar esa transición, la APK oficial queda en la carpeta local.

Tras autorización para integrar, conserva la ascendencia con un merge por PR. Comprueba que el árbol integrado coincide con el artefacto analizado antes de etiquetar. Si difiere, repite las verificaciones sobre `main` y genera los artefactos desde ese árbol.

```bash
CANDIDATA=$(git rev-parse feature/titularidad)
gh pr merge "$PR" --repo "$REPO" --merge
git fetch origin main
git merge-base --is-ancestor "$CANDIDATA" origin/main
git diff --exit-code "$CANDIDATA" origin/main
```

## 3. Crear la release autorizada

Tras validar actualización física, compatibilidad de la API, certificado y checksums, crea la publicación de forma manual. Usa una versión estable de Android con la firma permanente. La APK Lab y las evidencias permanecen en la entrega local.

```bash
COMMIT_MAIN=$(git rev-parse origin/main)
TAG_REMOTO=$(git ls-remote --tags origin refs/tags/v1.3.0)
test -z "$TAG_REMOTO"
# Continúa únicamente si la consulta tuvo éxito y el tag está libre.
git tag -a v1.3.0 "$COMMIT_MAIN" -m 'Hidro-Mejora 1.3.0'
git push origin refs/tags/v1.3.0
ENTREGA=/ruta/privada/entrega
gh release create v1.3.0 \
  "$ENTREGA/Hidro-Mejora-1.3.0-release.apk" "$ENTREGA/Hidro-Mejora-1.3.0-release.apk.sha256" \
  --repo "$REPO" --verify-tag --title 'Hidro-Mejora 1.3.0' --notes-file "$ENTREGA/notas-release.md"
```

## 4. Revisar PR y ramas obsoletas

Después de la integración, identifica los PR abiertos y las ramas remotas que ya son ancestros de `origin/main`. Conserva el respaldo verificado, toda rama con commits únicos y cualquier rama referenciada por un PR activo.

```bash
gh pr list --repo "$REPO" --state open --limit 100 \
  --json number,isDraft,headRefName,baseRefName,title
git for-each-ref --merged origin/main --format='%(refname:short)' refs/remotes/origin
```

Para cada nombre aprobado, comprueba su destino y las dependencias. Cierra los PR obsoletos individualmente con `gh pr close NUMERO --repo "$REPO"`. Para cada rama remota fusionada, excluye `main`, las ramas protegidas y las que aún se usan, verifica `git merge-base --is-ancestor "origin/$RAMA" origin/main` y ejecuta `git push origin --delete "$RAMA"` solo con autorización. Las ramas locales y sus worktrees se administran por separado.
