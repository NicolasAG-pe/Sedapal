# SDD 009 · Titularidad de suministros

**Alcance.** Exposición final de Software I del 3 de diciembre de 2026. Cliente web, runtime Capacitor, panel, monolito y Auth separado. PostgreSQL conserva las cuentas y relaciones operativas existentes al aplicar la migración. La estabilización conserva los diez pares y actualiza solo los nombres sintéticos. Las instalaciones nuevas usan una semilla que exige una base vacía.

| Requisito | Implementación | Criterio de aceptación |
|---|---|---|
| TIT-01 · Padrón independiente | Migración 016 y `Backend/supply-ownership.js` | Diez altas sintéticas sin cuenta, correo autorizado ni contraseña. Las tablas operativas admiten suministros aún sin usuario. |
| TIT-02 · Alta y OTP | `Backend/email-registration.js` y outbox vigente | El DNI coincide y la fila está habilitada. El modo real exige el contacto autorizado. La confirmación concurrente vincula una sola cuenta. |
| TIT-03 · Acceso y sesión | `Backend/supply-login.js`, cliente compartido y Auth | Login de usuario con suministro, DNI y contraseña. Se conserva el desafío 2FA y la revalidación JWT. Android conserva el JWT cifrado. |
| TIT-04 · Recuperación | `Backend/password-recovery.js` y trabajador vigente | La cuenta se busca con suministro y DNI. Solo sale al correo verificado. Código y permiso expiran, son de un solo uso y el cambio revoca sesiones. |
| TIT-05 · Operación de demostración | `compose.demo.yaml` y `scripts/demo.cjs` | Destino identificado, copia restaurada y recuentos comprobados antes de reiniciar. Carga nueva transaccional y pares privados. |
| TIT-06 · Administración | `Backend/supply-admin.js` y sección Padrón | Lectura por rol administrativo. Mutaciones con 2FA vigente. Auditoría sin valores sensibles y DNI totalmente enmascarado. |
| TIT-07 · Rutas y clientes | Router Gateway, Auth integrado, monolito y recursos web/Capacitor | Mismo contrato público y mismas reglas en ambas composiciones. Se mantiene el encabezado OTP existente. |

## Decisiones de diseño

- `padron_suministros.numero_suministro` es la identidad del padrón. El estado de registro se deriva de `suministros.id_usuario`. Cuando falta la relación operativa, la confirmación puede crearla. Una relación existente sin usuario conserva su identificador y los datos que lo referencian.
- El DNI se valida como texto de ocho dígitos, permitiendo ceros a la izquierda. PostgreSQL guarda un HMAC-SHA-256 contextualizado por suministro. La clave independiente de 32 bytes se custodia fuera del repositorio. El DNI entra en el cuerpo JSON y no se persiste en el cliente, el registro pendiente ni la auditoría.
- Cada fila tiene una revisión opaca. El alta guarda esa revisión en el registro pendiente. La confirmación y el reenvío validan que siga vigente. Los cambios de DNI, contacto o habilitación invalidan los pendientes y cancelan el correo pendiente en la misma transacción.
- Los locks de correo y suministro, el índice único de suministro y el vínculo condicionado a `id_usuario IS NULL` serializan las altas. PostgreSQL confirma la cuenta y la vinculación antes de emitir el JWT.
- Un administrador puede dar de alta, actualizar datos, corregir una identidad disponible o desvincular una cuenta de usuario. La desvinculación desactiva la cuenta, incrementa la versión de seguridad y bloquea el suministro. La habilitación posterior requiere una acción explícita. En un traspaso real, el operador debe revisar qué parte del historial del suministro puede ver el nuevo titular antes de habilitarlo.
- El administrador conserva su entrada con suministro, contraseña y 2FA cuando está configurado. Su recuperación por correo solo atiende cuentas administrativas elegibles con 2FA. El flujo de ciudadanía usa suministro y DNI.
- El cliente web y el panel conservan sesiones en memoria. Android conserva el mecanismo anterior de persistencia cifrada y validación al restaurar.

## Validación

Las pruebas de integración ejecutan el monolito y el microservicio Auth sobre bases nuevas. Cubren DNI erróneo, suministro ausente, falta de contacto, concurrencia OTP, recuperación y revocación, permisos del panel, 2FA y restauración de sesión. Chromium ejecuta los formularios publicados, incluida la recuperación en cinco resoluciones. El ensayo de correo usa el trabajador real con un proveedor simulado.

[Contrato y operación](../../docs/TITULARIDAD.md) · [Despliegue limpio](../../docs/UBUNTU.md) · [Validación de estabilización](../../docs/ESTABILIZACION.md)
