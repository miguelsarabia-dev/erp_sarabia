# Delitte · Administración multiempresa

MVP administrativo en español para Nueces Delitte: autenticación por invitación, empresas, miembros y roles, clientes, productos, pedidos, abonos, reversos, gastos y dashboard. Monolito modular con Next.js App Router, Prisma y Supabase PostgreSQL/Auth.

## Ejecutar

Se requiere Node 24 LTS (`.nvmrc`). Las versiones están fijadas en `package-lock.json`.

```sh
nvm use
npm ci
cp .env.example .env
```

Completa `.env` con un proyecto **dedicado** de Supabase. Nunca uses la conexión de administrador como `DATABASE_URL`. `DIRECT_URL` es sólo para migraciones y administración. Consulta [el procedimiento de despliegue](docs/deployment.md) antes de ejecutar migraciones.

```sh
npm run db:deploy
npm run db:generate
# Con OPERATOR_USER_ID y RUNTIME_DATABASE_PASSWORD configurados localmente:
npm run db:bootstrap
npm run dev
```

El operador inicial debe existir y tener su correo confirmado en Supabase Auth. Al entrar, abre **Administrar plataforma**, crea Nueces Delitte e invita al dueño. No se agregan usuarios, empresas ni datos ficticios automáticamente. Si faltan variables, la pantalla de acceso indica que la conexión está pendiente.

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

`npm test` ejecuta dominio y políticas en PostgreSQL WASM (PGlite). `test:postgres` levanta un PostgreSQL temporal real, usa Prisma con la credencial restringida, prueba pagos concurrentes, aplica las migraciones y ensaya una restauración física consistente. `test:e2e` crea otro PostgreSQL temporal, un **doble HTTP local de Supabase Auth**, compila producción y prueba el recorrido en Chromium, con capturas de escritorio y móvil. El doble Auth sólo existe en `tests`; no hay un acceso de prueba en la aplicación. Esto no sustituye la comprobación del correo y sesiones contra el proyecto real de Supabase.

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
