# Delitte · Administración multiempresa

MVP administrativo en español para Nueces Delitte: autenticación por invitación, empresas, miembros y roles, clientes, productos, pedidos, abonos, reversos, gastos y dashboard. Monolito modular con Next.js App Router, Prisma y Supabase PostgreSQL/Auth.

## Ejecutar

Se requiere Node 24 LTS (`.nvmrc`). Las versiones están fijadas en `package-lock.json`.

### Demo con datos ficticios

```sh
nvm use
npm ci
npm run demo
```

Abre [la demo local](http://127.0.0.1:3100/login) e inicia sesión con `miguel@delit.com` y la contraseña `delitte-demo`. Puedes usar la misma contraseña con `laura@delit.com` (Ventas), `finanzas@delitte.test` (Finanzas) o `consulta@delitte.test` (Consulta) para revisar los permisos.

**Nueces Delitte · Demo** incluye clientes y productos activos e inactivos, pedidos en distintos estados de entrega y cobro, abonos, un reverso, gastos y miembros. **Tienda Vértice · Demo** muestra cuentas bancarias y de efectivo, métodos de pago y movimientos de tarjeta de crédito. Entra como Miguel para abrir ambas empresas y la administración de plataforma.

La demo usa su propia base de datos PostgreSQL temporal y cuentas locales. Puedes crear o editar registros durante la sesión. Al cerrar con `Ctrl+C`, se descartan los cambios y el siguiente inicio carga los ejemplos de nuevo. Si tienes `npm run dev` abierto en este proyecto, ciérralo antes de arrancar la demo.

### Desarrollo con una base configurada

```sh
nvm use
npm ci
cp .env.example .env
```

Completa `.env` con las conexiones PostgreSQL de un proyecto **dedicado**. Nunca uses la conexión de administrador como `DATABASE_URL`. `DIRECT_URL` es sólo para migraciones y administración. Consulta [el procedimiento de despliegue](docs/deployment.md) antes de ejecutar migraciones.

```sh
npm run db:deploy
npm run db:generate
# Si aún no configuraste la contraseña del rol erp_runtime, consulta docs/deployment.md.
```

### Acceso de Miguel y Laura

Las cuentas principales de Nueces Delitte usan Supabase Auth con correo y contraseña:

- **Miguel**: `miguel@delit.com`, con rol OWNER.
- **Laura**: `laura@delit.com`, con rol ADMIN y vinculada a su dinero en Configuración.

Para prepararlas, configura `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SECRET_KEY`, aplica `npm run db:deploy` y ejecuta:

```sh
npm run user:delitte
```

El comando requiere la empresa existente `nueces-delitte`. Conserva los identificadores y el historial de las cuentas anteriores de prueba, actualiza nombres y correos, crea las identidades confirmadas en Supabase Auth y reactiva las membresías. No envía invitaciones. Genera y muestra contraseñas; puedes elegirlas mediante `MIGUEL_PASSWORD` y `LAURA_PASSWORD` en el entorno del comando. Volver a ejecutarlo restablece ambas contraseñas.

Define `AUTH_MODE=supabase` en el entorno de la aplicación y reinicia el servidor para entrar en `/login`. Las contraseñas y claves no se guardan en Git.

### Acceso local para pruebas aisladas

En `npm run dev`, la aplicación usa autenticación local por defecto. Después de aplicar las migraciones, crea un usuario y una empresa de pruebas con la conexión administrativa `DIRECT_URL` configurada en `.env`:

```sh
npm run user:local -- --email prueba@ejemplo.com --password prueba123 --operator --company pruebas --company-name "Empresa de pruebas" --role OWNER
npm run dev
```

Entra en `/login` con `prueba@ejemplo.com` y `prueba123`. Para añadir otro usuario a la empresa, repite el comando con otro correo, `--company pruebas` y el rol deseado (`OWNER`, `ADMIN`, `SALES`, `FINANCE` o `VIEWER`). Si omites `--password`, se genera y muestra una contraseña; repetir el comando con el mismo correo cambia su contraseña. `--operator` concede acceso a la administración de plataforma. La cuenta sólo tiene acceso a las empresas que se le asignen.

Las credenciales de prueba se guardan como hashes en `.local-auth.json`, ignorado por Git; mantén ese archivo privado y respáldalo si necesitas conservar las cuentas. El comando usa `DIRECT_URL` para crear perfiles y membresías, mientras la aplicación sigue utilizando `DATABASE_URL` con el rol restringido. La base de datos y sus migraciones siguen siendo necesarias. Las invitaciones por correo y la creación de empresas desde la interfaz no están disponibles en este modo: usa el comando para crear empresas y asignar usuarios. No uses estas cuentas sencillas en producción ni con datos reales.

Para volver a Supabase Auth, define `AUTH_MODE=supabase` en `.env` y reinicia el servidor. Configura las variables de Supabase y sigue [el procedimiento de despliegue](docs/deployment.md). Los usuarios locales no se convierten automáticamente en usuarios de Supabase ni heredan sus identidades; tendrás que vincular sus permisos al migrarlos. Para restaurar la FK a `auth.users`, primero migra o elimina los perfiles locales que no tengan una identidad correspondiente y después agrega nuevamente la restricción.

## Verificar

```sh
npm run typecheck
npm run lint
npm test
npm run test:postgres
npx playwright install chromium
npm run test:e2e
npm run build
```

`npm test` ejecuta dominio y políticas en PostgreSQL WASM (PGlite). `test:postgres` levanta un PostgreSQL temporal real, usa Prisma con la credencial restringida, prueba pagos concurrentes, aplica las migraciones y ensaya una restauración física consistente. `test:e2e` crea otro PostgreSQL temporal, un **doble HTTP local de Supabase Auth**, compila producción y prueba el recorrido en Chromium, con capturas de escritorio y móvil. El doble Auth sólo existe en `tests`; el modo local de la aplicación es independiente de ese doble. Esto no sustituye la comprobación del correo y sesiones contra el proyecto real de Supabase.

También se puede ejecutar `TEST_DATABASE_URL=... npm run test:db` contra una base vacía y desechable cuyo usuario pueda crear roles. **La suite crea tablas y datos**; no apuntarla a una base de desarrollo compartida o producción. CI ejecuta PostgreSQL 17, migraciones, respaldo/restauración y el recorrido de navegador.

## Organización

- `src/app`: páginas, acciones de servidor y callback de Auth; ninguna ruta consulta Prisma directamente.
- `src/modules`: identidad, empresas, CRM, catálogo, pedidos, pagos, proveedores, gastos, cuentas por pagar, mano de obra, reportes y dashboard.
- `src/shared`: permisos, contexto transaccional, dinero, fechas y componentes compatibles con shadcn/ui.
- `prisma`: modelo, migraciones de tablas, RLS, restricciones y funciones limitadas.
- `tests`: dominio, seguridad, casos de uso y navegador; `scripts`: preparación y verificación.

Consulta [arquitectura y reglas](docs/architecture.md), [despliegue y recuperación](docs/deployment.md) y [estado de verificación](docs/verification.md).

## Alcance

**Reportes → Corte semanal** consulta semanas de lunes a domingo en la zona horaria de la empresa. Presenta ventas cobradas, gastos activos pagados y utilidad del corte (cobros menos gastos), con desglose por titular del dinero, banco/efectivo, categoría de gasto y día. La atribución usa destino de cobros y origen de gastos, independientemente del capturista o responsable. Los movimientos históricos sin clasificación forman parte del general; los cobros revertidos y gastos inactivos quedan excluidos. El reporte respeta los mismos permisos de lectura que Gastos y Pagos y muestra una indicación cuando la vista se limita a registros propios. Esta consulta no requiere tablas nuevas.

En **Gastos**, las nuevas compras se capturan con uno o varios renglones del catálogo de conceptos de la empresa. Cada concepto tiene categoría y unidad; se pueden agregar conceptos desde la captura sin perder los valores introducidos. Cantidad × precio unitario calcula el importe por renglón y la suma determina el total en MXN. Las unidades kg, g, l y ml admiten hasta tres decimales; pieza, paquete, caja y bolsa requieren enteros. El precio admite dos decimales y los cálculos usan centavos enteros con redondeo por renglón. El historial conserva el desglose, permite correcciones auditadas y mantiene los gastos anteriores en su formato original. Los gastos de Mano de obra se siguen administrando desde sus cortes.

La migración `20261119010627_expense_catalog_items` agrega el catálogo y los renglones, mantiene compatibles los registros existentes y carga en Nueces Delitte nuez natural mitades, nuez natural pedacería, azúcar, chocolate y cajas blancas para envíos. El corte semanal distribuye las compras mixtas por categoría sin multiplicar el número de gastos. La demo incluye estos conceptos y una compra con nuez y cajas.

En **Mano de obra** se administran empleados sin cuenta de acceso y sus trabajos de nuez garapiñada o nuez con chocolate. Cada registro conserva fecha, kilos (hasta tres decimales), tarifa e importe calculado en centavos. Ambos productos proponen $40/kg; cambiar una tarifa no modifica trabajos anteriores. Los cortes permiten elegir fechas y empleado, con agrupación diaria o semanal de lunes a domingo.

**Registrar pago y gasto** liquida los trabajos pendientes del empleado en el periodo y crea un único gasto de categoría Mano de obra, con la fecha real de pago y el origen del dinero seleccionado. Los trabajos pagados y su gasto quedan protegidos. Para corregirlos, anula el corte con un motivo: el gasto queda inactivo y los trabajos vuelven a pendientes. Miguel consulta toda la empresa; los demás usuarios consultan sus propios trabajos y pagos, siguiendo el acceso de Gastos. La migración `202611180001_labor` se aplica con el procedimiento habitual de despliegue.

MXN, descuento fijo por pedido y envío, cantidades enteras o de hasta tres decimales, cobros manuales sin sobrepagos y reversos para corregir errores. Ingresos se derivan de pagos no revertidos. Se excluyen inventario, CFDI, impuestos, reembolsos bancarios, crédito a favor, costos y margen.

En **Proveedores** se dan de alta proveedores de nuez, empaques, servicios y otros insumos, con clasificación, contacto, RFC y notas. El catálogo se comparte dentro de la empresa y permite desactivar proveedores sin perder sus gastos históricos. En **Gastos** se puede seleccionar el proveedor y capturar el estado pagado/pendiente, la fecha real del pago y un vencimiento opcional. Los pendientes requieren proveedor y no tienen origen de dinero hasta liquidarse.

**Cuentas por pagar** muestra gastos pendientes activos, saldo por proveedor y vencimientos, con filtros por proveedor y usuario. Registrar pago completo liquida el gasto existente con su origen y fecha; no crea otro gasto. Esta versión maneja liquidaciones completas; no incluye abonos parciales. El corte semanal usa la fecha de pago (o la fecha original para registros históricos), y los pendientes no afectan los saldos de cuentas. El Resumen conserva gastos por fecha de registro y muestra por separado el saldo por pagar al cierre del periodo. Miguel consulta toda la empresa; los demás conservan la visibilidad de sus propios gastos.
