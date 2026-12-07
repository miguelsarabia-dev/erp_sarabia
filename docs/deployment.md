# Configuración, despliegue y recuperación

## Supabase

Usar proyectos separados para pruebas/vistas previas y producción. No conectar una vista previa a datos de producción.

1. Crear un proyecto dedicado de Supabase PostgreSQL/Auth. La aplicación usa PostgreSQL compatible con 17 o superior y no administra el esquema de Auth.
2. Deshabilitar la Data API para las tablas de aplicación. Las migraciones ya revocan acceso de PUBLIC, anon y authenticated y habilitan FORCE RLS. No conceder acceso directo al navegador posteriormente.
3. Configurar Auth con registro público deshabilitado, correo/contraseña, confirmación de correo y SMTP para entrega real. Configurar Site URL y redirect URLs para el dominio de cada entorno y `/auth/callback`.

   Para producción, `NEXT_PUBLIC_APP_URL` y **Auth → URL Configuration → Site URL** deben usar el mismo origen público. Agregar ese origen con `/auth/callback**` a **Redirect URLs**; `next` lleva un token distinto en cada invitación. Si la URL no está permitida, Supabase puede ignorar `redirectTo` y enviar al usuario a Site URL. Los enlaces de correo son de un solo uso: después de `otp_expired`, generar uno nuevo. Esperar cuando Supabase devuelva `over_email_send_rate_limit` antes de reenviar.

4. Preferir estas plantillas de enlace para que los tokens se intercambien en servidor y las cookies funcionen en un navegador nuevo. El proyecto puede requerir SMTP propio para editarlas. La aplicación también admite los fragmentos de sesión de las plantillas predeterminadas desde el login: retira los tokens de la URL, establece las cookies y verifica el usuario contra Auth antes de navegar.

   - Invitación: `<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite">Aceptar invitación</a>`
   - Magic link para invitar usuarios existentes: `<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=magiclink">Abrir invitación</a>`
   - Recuperación: `<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery">Recuperar contraseña</a>`

   La app siempre construye RedirectTo como `/auth/callback?next=...`. El vencimiento de Auth y el de la invitación de negocio son independientes; la invitación de negocio dura siete días. Si un enlace de Auth expira, reenviar la invitación.

5. Ejecutar `npm run db:deploy` usando `DIRECT_URL` del administrador de migraciones con permisos para crear roles. Ese usuario debe conservar la propiedad de las tablas y funciones. No ejecutar migraciones como `erp_runtime`.
6. Crear y confirmar el usuario operador en Auth. Configurar `OPERATOR_USER_ID` y una contraseña fuerte en `RUNTIME_DATABASE_PASSWORD` sólo para el proceso de bootstrap; ejecutar `npm run db:bootstrap`. El script crea el operador y habilita login del rol restringido sin imprimir secretos. Retirar estas dos variables tras usarlo.
7. Configurar `DATABASE_URL` para **erp_runtime** usando Supavisor en modo transacción (6543), y `DIRECT_URL` para administración por conexión directa o de sesión (5432). Usar TLS; configurar verificación de certificado según la configuración de Supabase. Prisma 7 usa `@prisma/adapter-pg`; el pool de la app es de dos conexiones por instancia. No añadir opciones de motores Prisma antiguos sin validar su efecto en node-postgres.

## Variables

| Variable                             | Uso                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| NEXT_PUBLIC_SUPABASE_URL             | URL del proyecto Auth; pública.                                                           |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Clave publicable de Auth.                                                                 |
| SUPABASE_SECRET_KEY                  | Invitaciones de Auth; exclusivamente servidor.                                            |
| NEXT_PUBLIC_APP_URL                  | Origen público canónico de ese entorno; también usado por callbacks y correos.            |
| DATABASE_URL                         | Credencial restringida del runtime.                                                       |
| DIRECT_URL                           | Migraciones/administración. No se usa en rutas. Preferir sólo en el proceso de migración. |

No subir archivos `.env`, trazas con sesiones reales, respaldos ni secretos al repositorio. La credencial secreta de Supabase no se usa para consultar las tablas de negocio.

## Vercel y entrega

El proyecto Vercel debe vincularse al repositorio cuando esté creado. Configurar Node 24.x, `npm ci` y `npm run build` (webpack). Elegir una región de funciones cercana a la base. El repositorio contiene `vercel.json` sin una región elegida arbitrariamente.

CI comprueba tipos, lint, dominio, RLS, servicios sobre PostgreSQL 17, migraciones en base vacía, restauración de respaldo y recorrido de navegador. Los paquetes están fijados; no usar CLI Prisma `latest`, pues podría instalar una versión mayor incompatible.

Antes de producción: CI verde, SMTP probado con una cuenta de prueba real, callback de invitación y recuperación verificados en un navegador nuevo, usuario con dos empresas y usuario revocado probados contra Supabase real, y restauración de respaldo comprobada en un proyecto de prueba. Las verificaciones locales con Auth simulado no confirman la configuración del proveedor.

Aplicar migraciones una sola vez desde un proceso de entrega controlado, usando credenciales de migración separadas. Desplegar después la app compatible; ejecutar smoke test de acceso → pedido → abono → dashboard. No ejecutar migraciones desde peticiones ni durante cada arranque. Las vistas previas deben usar una base de prueba propia; probar migraciones allí antes de producción.

## Respaldo y reversión

Activar respaldos gestionados de Supabase conforme al objetivo de recuperación del negocio. Para una copia lógica de aplicación con herramientas PostgreSQL de versión compatible:

```sh
pg_dump --dbname="$DIRECT_URL" --format=custom --schema=public --schema=erp_private --file=erp.dump
# Sólo hacia un proyecto/base de restauración preparada, con Auth y roles existentes:
pg_restore --dbname="$RESTORE_DIRECT_URL" --no-owner --exit-on-error erp.dump
```

El archivo contiene datos privados: almacenarlo cifrado y con acceso restringido. Este respaldo de aplicación no reemplaza el respaldo de usuarios/Auth del proveedor. No restaurarlo sobre producción para una prueba.

CI ejecuta pg_dump/pg_restore en bases desechables y compara auditorías. En el proyecto real, verificar también conteos de empresas/pedidos/pagos, FK a Auth, roles, propietarios de funciones, FORCE RLS y acceso con `erp_runtime` después de restaurar. Registrar fecha, duración y resultado del ensayo.

Si falla una versión de aplicación, volver al despliegue anterior compatible. No revertir automáticamente migraciones destructivas; usar cambios expandir/migrar/contraer y recuperar desde respaldo cuando sea necesario. El MVP no contiene migraciones destructivas.

## Observación inicial

Supervisar errores de acciones, fallos de Auth/SMTP, tiempos de consulta, conexiones de Supavisor y fallos de migración. Los mensajes al usuario no exponen SQL ni secretos. La auditoría identifica actor, empresa, entidad y acción. Antes de aumentar concurrencia, medir esperas del pool e índices de las políticas; no deshabilitar RLS para resolver rendimiento.

### Activar el registro simplificado de Nueces Delitte

Aplica las migraciones con `npm run db:deploy` usando la conexión administrativa `DIRECT_URL` y despliega la aplicación con el cliente Prisma regenerado. Coordina ambos pasos porque la migración `202611140001_simple_finance` exige la nueva clasificación en las altas de Nueces Delitte. Después, Miguel puede vincular a Laura desde **Configuración** para clasificar sus movimientos históricos.

En las otras empresas, Miguel puede cargar las siete cuentas iniciales desde **Cuentas**.

### Cuentas principales para pruebas

Con las migraciones aplicadas y la empresa `nueces-delitte` existente, ejecuta `npm run user:delitte` con la conexión administrativa y la clave secreta de Supabase configuradas. El comando prepara Miguel (`miguel@delit.com`, OWNER) y Laura (`laura@delit.com`, ADMIN), conserva los identificadores de sus perfiles locales anteriores y vincula la membresía de Laura en la configuración financiera. Crea usuarios confirmados con contraseña, sin enviar correos. Las contraseñas se generan y muestran al ejecutar; `MIGUEL_PASSWORD` y `LAURA_PASSWORD` permiten elegirlas. Repetir el comando cambia ambas contraseñas.

Configura `AUTH_MODE=supabase` en el servidor de la aplicación, incluido el entorno de desarrollo cuando vayas a usar estas cuentas. No necesita `.local-auth.json`. El modo local y la demo siguen disponibles por separado.

### Catálogo y desglose de gastos

La migración `20261119010627_expense_catalog_items` es aditiva: agrega `expense_concept`, `expense_item` y el indicador `expense.itemized`, inicialmente falso para todos los gastos existentes. No reclasifica registros ni inventa cantidades históricas. Carga los cinco conceptos iniciales únicamente para la empresa existente `nueces-delitte`, atribuidos a su titular. Las demás empresas pueden crear su propio catálogo desde Gastos.

Aplicar con `npm run db:deploy` y regenerar el cliente Prisma antes de usar la nueva versión. Las nuevas tablas tienen FORCE RLS; el catálogo se comparte entre miembros de una empresa, mientras los renglones heredan la visibilidad y los permisos de su gasto. No se concede acceso a la Data API. Los importes de los renglones y su suma se comprueban al guardar la transacción. La versión anterior de la aplicación sigue siendo compatible con la migración; el desglose requiere la versión nueva.

### Proveedores y cuentas por pagar

La migración aditiva `202612070001_suppliers_payables` crea `supplier` con FORCE RLS y catálogo por empresa; agrega al gasto proveedor, estado de pago, fecha de liquidación y vencimiento. El vínculo usa una FK compuesta para impedir relaciones entre empresas. La identidad del proveedor es inmutable. No se otorgan permisos a los roles de la Data API.

Aplicar con `npm run db:deploy` y desplegar después con el cliente Prisma regenerado. Los gastos existentes mantienen `paid=true`, sin asignar proveedor ni inventar fechas de pago; los reportes siguen usando su fecha original cuando no tienen fecha de pago explícita. La versión anterior continúa funcionando con esta migración.

Los pendientes requieren proveedor y no pueden contener cuenta, origen de dinero ni fecha de pago. Al liquidar se exige origen disponible, se bloquea el gasto durante la transacción y se audita la operación. El corte semanal reconoce el egreso en la fecha de liquidación y los saldos excluyen pendientes. La vista de cuentas por pagar usa gastos activos y respeta los permisos de Gastos. Esta versión registra pagos completos; para corregir estado, importe, proveedor o vencimiento se usa la corrección auditada del gasto. Los cortes de Mano de obra conservan su flujo protegido.
