# Verificación del MVP — 24 de octubre de 2026

Historia comprobada: un operador invita a Miguel de una empresa; Miguel crea cliente, producto fraccionario y pedido; registra abonos y gastos; consulta resultados; invita a ventas; cambia de empresa; corrige un cobro y cancela el pedido.

| Verificación local ejecutada | Resultado y evidencia                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencias                 | `npm ci` completado y auditoría de producción con cero vulnerabilidades reportadas. Versiones fijadas; Node 24.22.1 utilizado para verificaciones.                                                  |
| TypeScript y ESLint          | Sin errores.                                                                                                                                                                                        |
| Dominio y RLS en PGlite      | 41 pruebas pasan. Las 7 pruebas que requieren conexiones nativas se ejecutan en la siguiente suite.                                                                                                 |
| PostgreSQL nativo y Prisma   | 25 pruebas pasan: políticas, referencias entre empresas, roles, revocación, invitaciones, servicios, idempotencia y pagos simultáneos. En conjunto son 48 casos distintos de dominio/base de datos. |
| Migraciones                  | `prisma migrate deploy` aplica ambas migraciones a una base vacía.                                                                                                                                  |
| Restauración local           | Una copia física consistente del clúster detenido se inicia en otra ubicación; conserva 10 eventos de auditoría y RLS sigue denegando consultas sin contexto.                                       |
| Navegador                    | Un recorrido Chromium completo pasa con Auth HTTP simulado y PostgreSQL real; incluye verificación de importes, rol de ventas, cambio de empresa y datos inaccesibles de otra empresa.              |
| Presentación                 | Escritorio y móvil de 390 px revisados; sin desbordamiento horizontal de la página. Las tablas y navegación desplazan su propio contenido.                                                          |
| Producción                   | Compilación Next.js 16.4.1 con webpack completada. Turbopack requiere un puerto auxiliar que este entorno restringe.                                                                                |

[Captura de escritorio con datos de pruebas](screenshots/dashboard-desktop.png) · [Captura móvil con datos de pruebas](screenshots/dashboard-mobile.png)

El servicio Auth simulado sólo se inicia desde `scripts/test-e2e.ts`; ninguna ruta de aplicación usa identidades de prueba ni omite autenticación. La autorización y los datos recorren el servidor y Prisma con el rol restringido real. El doble permite verificar el flujo HTTP/cookies, pero no demuestra entrega de correo ni configuración del proveedor Supabase.

## Supabase real — 26 de octubre de 2026

- Proyecto `erp_sarabia` conectado; Prisma aplicó las migraciones inicial, de seguridad y de permisos explícitos de funciones de invitación.
- Las 13 tablas de aplicación tienen RLS habilitado y forzado. `erp_runtime` puede conectar sin privilegios de superusuario ni BYPASSRLS; una consulta sin contexto empresarial devuelve cero empresas.
- Se comprobó que `anon` y `authenticated` no pueden ejecutar `accept_invitation` ni `preview_invitation`, mientras `erp_runtime` sí conserva acceso. Supabase tenía concesiones directas por defecto que requerían una tercera migración.
- Conexión local por Supavisor: administración en 5432 y ejecución restringida en 6543, con certificado CA y verificación TLS. `.env` y el certificado local están excluidos de Git.
- Invitación real entregada y correo confirmado. La plantilla predeterminada devolvía tokens en el fragmento y el callback de servidor no podía leerlos. Se añadió intercambio en cliente con cookies SSR y validación de usuario contra Auth; Chrome abrió `/login/password` sin tokens en la URL. La contraseña la establece el usuario. La cuenta confirmada se habilitó como operador mediante bootstrap.
- PostgreSQL local: las tres migraciones se aplican sobre una base vacía; pasan 26 pruebas, incluida la regresión de concesiones directas de Supabase. El ensayo de restauración conserva 10 eventos de auditoría y deniega acceso sin contexto. La prueba financiera usa un reloj fijo para mantener estable el periodo consultado.
- El asesor de seguridad sólo reporta protección contra contraseñas filtradas deshabilitada en Auth. Revisar su disponibilidad y configuración antes de producción.

## Preparado, pendiente del entorno externo

- Completar variables y despliegue de Vercel con credenciales de ejecución separadas. La conexión local a Supabase ya está configurada.
- Configurar SMTP, plantillas de correo, URLs permitidas y variables de cada entorno; comprobar invitación, recuperación y revocación contra Supabase real.
- Ejecutar CI en el repositorio remoto. El workflow incluye PostgreSQL 17, migraciones, `pg_dump`/`pg_restore` en bases desechables y recorrido Chromium; no se ha ejecutado en GitHub desde esta sesión.
- Ensayar restauración lógica y permisos en el proyecto de prueba real antes de producción. El ensayo físico local no sustituye esa comprobación del proveedor.

## Riesgos operativos conocidos

La credencial runtime es una frontera de confianza del servidor; mantenerla restringida y privada. Vigilar tamaño del pool y tiempos de las políticas con datos reales. El selector de productos carga el catálogo completo y debe evolucionar a búsqueda remota para catálogos grandes. El controlador pg 8 emite una advertencia de deprecación por consultas internas de Prisma; las suites pasan y las versiones están fijadas. Revisar compatibilidad del adaptador antes de actualizar a pg 9 o Prisma 8.

## Preparación de pruebas reales — 18 de noviembre de 2026

- Las doce migraciones del repositorio están aplicadas en `erp_sarabia`. Se compararon los SHA-256 de cada archivo con `_prisma_migrations`; coinciden todos. Se aplicó la pendiente `202611180001_labor` y se verificaron sus tres tablas.
- Se prepararon Miguel (`miguel@delit.com`, OWNER) y Laura (`laura@delit.com`, ADMIN) como usuarios confirmados de Supabase Auth con contraseña y sin invitaciones. Conservan los identificadores de los perfiles anteriores y sus membresías. Laura quedó vinculada en la configuración financiera.
- TypeScript y ESLint pasan. Las pruebas locales pasan con 69 casos; PostgreSQL nativo pasa con 46 y verifica las doce migraciones en una base vacía y la restauración de 58 eventos de auditoría.
- El recorrido Chromium con Auth simulado pasa e incluye mano de obra y reportes. La compilación de producción con la configuración real de Supabase también pasa.
- Se comprobó en Chromium el inicio de sesión de ambas cuentas contra Supabase real, la selección de Nueces Delitte y la carga de Resumen, Gastos, Mano de obra, Corte semanal y Configuración. Todas las páginas respondieron correctamente y no hubo errores del cliente. La prueba sólo consultó los módulos; no creó operaciones de negocio.

## Inicio desde cero — 18 de noviembre de 2026

Se vaciaron en Supabase los 2 clientes, 2 productos, 1 pedido con 2 partidas, 2 cobros y 2 gastos de Nueces Delitte. Se verificó que las tablas de esos módulos quedaron en cero. La limpieza conservó empresa, usuarios confirmados, membresías, configuración financiera, cuentas y migraciones; se guardó una copia local previa de los registros. La numeración de pedidos vuelve a empezar en 1 al calcularse desde los pedidos existentes.

Los textos visibles usan Miguel y Laura. Las etiquetas de bancos, efectivo, responsables y rol principal muestran Miguel; los reportes usan «Titular del dinero». Los identificadores internos de permisos y fondos conservan sus valores para mantener la compatibilidad. TypeScript, ESLint, las 69 pruebas locales y el recorrido Chromium con base temporal pasan.
La verificación adicional con Supabase real confirmó que ambos correos siguen iniciando sesión, que Gastos ofrece Miguel y Laura como responsables y que el corte semanal está vacío. El selector de empresas, Gastos, Corte semanal y Configuración no muestran la denominación anterior.

## Catálogo y desglose de gastos — 18 de noviembre de 2026

- Nuevas compras con varios conceptos del catálogo por empresa, cantidades en milésimas y precios en centavos. Se comprueban redondeo por renglón, total, límites y piezas enteras; el servidor ignora los totales manipulados del cliente.
- El catálogo inicial incluye nuez natural mitades, nuez natural pedacería, azúcar, chocolate y cajas blancas para envíos. Crear conceptos requiere permiso de gastos; el catálogo se comparte dentro de la empresa y los renglones heredan la privacidad de su gasto.
- `npm test`: 78 casos pasan; los 18 casos que requieren PostgreSQL nativo se ejecutan en la siguiente suite. `test:postgres`: 52 casos pasan, incluyendo los servicios Prisma, correcciones auditadas, restricciones de totales, aislamiento, reportes por categoría, saldos y dashboard. Son 96 casos distintos entre dominio y base de datos.
- Las trece migraciones se aplican correctamente sobre PostgreSQL vacío. La prueba con datos históricos conserva los gastos anteriores sin inferir su desglose y carga los cinco conceptos iniciales. La restauración física conserva 63 eventos de auditoría y RLS deniega el acceso sin contexto.
- Chromium con PostgreSQL real y Auth HTTP simulado recorre el alta de conceptos, error por duplicado sin perder la captura, compra mixta, edición desde móvil y aislamiento entre empresas. Se revisaron capturas de escritorio y móvil de 390 px, sin desbordamiento horizontal de la página.
- TypeScript, ESLint y compilación de producción con Next.js 16.4.6 pasan. Los gastos de Mano de obra siguen protegidos y sus cortes continúan funcionando en el recorrido completo.

## Proveedores y cuentas por pagar — 7 de diciembre de 2026

- Catálogo por empresa con nombre, tipo, contacto, correo, teléfono, RFC, dirección, notas y desactivación. Se conserva identidad inmutable, FORCE RLS y ausencia de acceso desde los roles de la Data API.
- Gastos con proveedor, estado pagado/pendiente, fecha de pago y vencimiento. Los pendientes no mueven cuentas ni aparecen como egresos del corte semanal. Liquidar actualiza el gasto original y conserva su desglose, con bloqueo de fila y auditoría; un reintento no duplica el egreso.
- `npm test`: 79 casos locales pasan; 20 pruebas de servicios requieren PostgreSQL nativo. `npm run test:postgres`: 55 pruebas pasan, con las 14 migraciones en una base vacía y restauración de 74 eventos de auditoría; RLS sigue denegando acceso sin contexto.
- TypeScript y ESLint pasan. El recorrido Chromium con Auth simulado y PostgreSQL real pasa: alta de proveedor, compra pendiente, filtros, vencimiento, saldo por proveedor, pago completo y aislamiento entre empresas. Incluye escritorio y móvil de 390 px sin desbordamiento horizontal de página.
- Los reportes conservan el tratamiento de los gastos históricos sin fecha de pago explícita. La versión maneja liquidaciones completas, sin abonos parciales; los cortes de Mano de obra mantienen su flujo existente.
