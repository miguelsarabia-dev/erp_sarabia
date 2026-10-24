# Verificación del MVP — 24 de octubre de 2026

Historia comprobada: un operador invita al dueño de una empresa; el dueño crea cliente, producto fraccionario y pedido; registra abonos y gastos; consulta resultados; invita a ventas; cambia de empresa; corrige un cobro y cancela el pedido.

| Verificación local ejecutada | Resultado y evidencia                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependencias                 | `npm ci` completado y auditoría de producción con cero vulnerabilidades reportadas. Versiones fijadas; Node 24.22.1 utilizado para verificaciones.                                                                                                                 |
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

## Preparado, pendiente del entorno externo

- Conectar un proyecto Supabase dedicado y el proyecto Vercel elegido por el usuario. Actualmente no hay `.env` ni vínculo `.vercel` con recursos reales.
- Configurar SMTP, plantillas de correo, URLs permitidas y variables de cada entorno; comprobar invitación, recuperación y revocación contra Supabase real.
- Ejecutar CI en el repositorio remoto. El workflow incluye PostgreSQL 17, migraciones, `pg_dump`/`pg_restore` en bases desechables y recorrido Chromium; no se ha ejecutado en GitHub desde esta sesión.
- Ensayar restauración lógica y permisos en el proyecto de prueba real antes de producción. El ensayo físico local no sustituye esa comprobación del proveedor.

## Riesgos operativos conocidos

La credencial runtime es una frontera de confianza del servidor; mantenerla restringida y privada. Vigilar tamaño del pool y tiempos de las políticas con datos reales. El selector de productos carga el catálogo completo y debe evolucionar a búsqueda remota para catálogos grandes. El controlador pg 8 emite una advertencia de deprecación por consultas internas de Prisma; las suites pasan y las versiones están fijadas. Revisar compatibilidad del adaptador antes de actualizar a pg 9 o Prisma 8.
