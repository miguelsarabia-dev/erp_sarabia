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

Abre [la demo local](http://127.0.0.1:3100/login) e inicia sesión con `dueno@delitte.test` y la contraseña `delitte-demo`. Puedes usar la misma contraseña con `laura@delitte.test` (Ventas), `finanzas@delitte.test` (Finanzas) o `consulta@delitte.test` (Consulta) para revisar los permisos.

**Nueces Delitte · Demo** incluye clientes y productos activos e inactivos, pedidos en distintos estados de entrega y cobro, abonos, un reverso, gastos y miembros. **Tienda Vértice · Demo** muestra cuentas bancarias y de efectivo, métodos de pago y movimientos de tarjeta de crédito. Entra como dueño para abrir ambas empresas y la administración de plataforma.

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

### Acceso local para pruebas

Para asignar una cuenta de prueba como dueña de la empresa existente `nueces-delitte`, ejecuta:

```sh
npm run user:delitte
```

El usuario es `dueno.prueba@example.com` y la contraseña es `delitte123`. El comando no crea la empresa: falla si no existe con ese identificador. Si ya se ejecutó antes, restablece la contraseña y reactiva la membresía OWNER. Si la base de datos todavía tiene la restricción que obliga a los perfiles a existir en `auth.users`, ejecuta `npm run db:deploy` para aplicar la migración que la retira.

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
- `src/modules`: identidad, empresas, CRM, catálogo, pedidos, pagos, gastos y dashboard.
- `src/shared`: permisos, contexto transaccional, dinero, fechas y componentes compatibles con shadcn/ui.
- `prisma`: modelo, migraciones de tablas, RLS, restricciones y funciones limitadas.
- `tests`: dominio, seguridad, casos de uso y navegador; `scripts`: preparación y verificación.

Consulta [arquitectura y reglas](docs/architecture.md), [despliegue y recuperación](docs/deployment.md) y [estado de verificación](docs/verification.md).

## Alcance

MXN, descuento fijo por pedido y envío, cantidades enteras o de hasta tres decimales, cobros manuales sin sobrepagos y reversos para corregir errores. Ingresos se derivan de pagos no revertidos. Se excluyen inventario, CFDI, impuestos, reembolsos bancarios, crédito a favor, costos y margen.
