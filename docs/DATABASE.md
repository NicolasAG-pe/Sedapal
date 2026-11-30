# PostgreSQL

Hidro-Mejora usa PostgreSQL 18: Neon en producción y `postgres:18` en Docker Compose y Kubernetes. El esquema está en [Base-de-Datos/](../Base-de-Datos/).

| Archivo | Uso |
|---|---|
| [init.sql](../Base-de-Datos/init.sql) | Esquema inicial de una base **nueva** de laboratorio. No se ejecuta sobre una base existente. |
| [migrations/](../Base-de-Datos/migrations/) | Cambios incrementales 001–018. Un archivo aplicado no se edita. |
| [roles/](../Base-de-Datos/roles/) y [lab/microservices-roles.sql](../Base-de-Datos/lab/microservices-roles.sql) | Roles locales del monolito, del correo y de cada servicio del laboratorio |
| [checks/](../Base-de-Datos/checks/) | Consultas de verificación previas a una migración |

## Migraciones

| N.º | Propósito |
|---|---|
| 001 | Lecturas individuales de notificaciones |
| 002 | Suministro de nueve dígitos |
| 003 | Verificación de correo por OTP |
| 004 | Retención de solicitudes de correo |
| 005 | Integridad de recibos |
| 006 | Outbox de correo cifrada |
| 007 | 2FA (TOTP) y códigos de recuperación |
| 008 | Operaciones e historial de pagos |
| 009–010 | Piloto Yape y su revisión sintética, **solo laboratorio** |
| 011 | Recuperación de contraseña |
| 012 | Dispositivos y entregas push |
| 013 | Seguimiento de incidencias |
| 014 | Compatibilidad de operaciones sin piloto. Requiere 008 y no convive con 009. |
| 015 | Esquema `hm_contract`, roles y proyecciones de los servicios del laboratorio |
| 016 | Padrón de titularidad (`padron_suministros`, `padron_auditoria`) con DNI protegido por HMAC |
| 017 | Código de acceso administrativo |
| 018 | Política `correo_autogestionado` por suministro |

En el laboratorio de servicios, PostgreSQL ejecuta `init.sql` al crear el volumen. Después, `db-init` crea los roles de servicio y aplica 003, 006, 007, 011, 012, 013, 015, 016, 017 y 018. La lista está en [compose.services.yaml](../compose.services.yaml) y [k8s/servicios/render.py](../k8s/servicios/render.py). El monolito de [compose.yaml](../compose.yaml) monta `init.sql`, 011, 012, 016, 017 y 018 como scripts de inicialización.

Para actualizar una base existente, primero inventaría su esquema, haz un respaldo verificado y aplica solo las migraciones que falten, con el rol migrador y `ON_ERROR_STOP=1`. [scripts/migrar-postgresql-local.cjs](../scripts/migrar-postgresql-local.cjs) registra el SHA-256 de cada migración en destinos locales y rechaza cambios de checksum. El procedimiento de titularidad (016–018) está en [TITULARIDAD](TITULARIDAD.md#actualizar-una-instalación-existente).

## Invariantes

- Editar o anular un recibo se hace en una transacción con bloqueos y comprobación de pagos y estado.
- El estado «Vencido» se calcula en el servidor con la fecha de Lima. Los pagos y las anulaciones prevalecen ([admin-date-validation.js](../Backend/admin-date-validation.js)).
- El DNI del padrón se guarda como huella HMAC con una clave independiente (`SUPPLY_OWNERSHIP_KEY`), nunca en claro.
- Los tokens push, los mensajes de la outbox y los secretos TOTP se cifran con claves de servidor separadas.
- Cambiar la contraseña o suspender una cuenta invalida las sesiones JWT anteriores.

## Diccionario de datos y DER

[Diccionario](base-de-datos/diccionario-de-datos.md) · [DER](base-de-datos/diagrama-entidad-relacion.md) · [perfiles](base-de-datos/perfiles-esquema.md) · [Excel](base-de-datos/diccionario-de-datos.xlsx) · [modelo JSON](base-de-datos/modelo-esquema.json)

Los artefactos se extraen de forma estática del SQL del repositorio, sin consultar Neon. Hay cuatro perfiles: `laboratorio-init`, `laboratorio-ampliado` (init + 011, 012, 016–018), `produccion-minima` y `produccion-extendida` (base + 007, 008, 011–014, 016–018). La migración 015 no entra en los perfiles porque solo crea el esquema interno `hm_contract` del laboratorio.

```bash
python3 -I scripts/data-dictionary.py          # regenera los cinco artefactos
python3 -I scripts/data-dictionary.py --check  # comprueba que están vigentes
python3 -I scripts/test-data-dictionary.py
```
