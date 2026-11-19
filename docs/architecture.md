# Arquitectura y reglas del MVP

## Límites y dependencias

Una aplicación Next.js y una base PostgreSQL compartida. Los módulos contienen casos de uso de servidor y esquemas Zod. Las acciones verifican al usuario en Supabase Auth y pasan su identidad autenticada al módulo. Prisma sólo se importa desde infraestructura y servicios. `server-only` protege los módulos que manejan datos o secretos.

`requireActor` deduplica la verificación durante cada render mediante React.cache; no comparte identidades entre peticiones. No hay caché persistente de datos privados. `proxy.ts` renueva cookies y marca respuestas privadas. Cada mutación vuelve a autenticar y autorizar; ocultar botones es únicamente una ayuda de interfaz.

## Aislamiento por empresa

1. El cliente selecciona un **slug**, que es un selector sin autoridad.
2. El servidor verifica el usuario mediante `getUser`; nunca utiliza el objeto de `getSession` para autorizar.
3. Abre una transacción con `erp_runtime`, comprueba que el rol no sea superusuario ni tenga BYPASSRLS y establece `app.actor_id` localmente.
4. Resuelve la empresa por slug y la membresía activa; comprueba el permiso solicitado y la empresa activa.
5. Establece el ID interno verificado en `app.company_id` **con alcance local a esa misma transacción**. Todas las consultas usan su cliente transaccional.
6. RLS exige empresa seleccionada, membresía vigente y rol permitido. Un contexto ausente devuelve cero filas o deniega escrituras. Las claves foráneas compuestas bloquean relaciones entre empresas.

La aplicación es la frontera que autentica al usuario. Las variables de contexto SQL son una afirmación del servidor confiable; RLS no valida por sí misma un JWT de Supabase en conexiones Prisma. La credencial runtime debe permanecer exclusivamente en el servidor. No existe API de SQL ni acceso del navegador a las tablas. Las consultas SQL especiales están parametrizadas. RLS protege, entre otras cosas, consultas que omitan accidentalmente un filtro de empresa; no protege contra el robo de la propia credencial del servidor.

Las funciones SECURITY DEFINER tienen un propósito acotado, `search_path` vacío y ejecución revocada a PUBLIC: consultar roles sin recursión y aceptar una invitación cuyo hash, correo, vigencia y consumo se verifican. Su propietario debe ser el administrador de migraciones con BYPASSRLS. El operador de plataforma puede crear empresas e invitaciones iniciales y registrar su auditoría; eso no le concede acceso operativo a sus clientes, pedidos o finanzas.

## Relaciones e integridad

| Entidad             | Relación y protección                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Perfil              | UUID de la identidad local o de Supabase Auth. Las membresías y operadores referencian el perfil; no hay FK directa a `auth.users` durante las pruebas locales.                                          |
| Empresa y membresía | Membresía única por empresa/usuario; Miguel protegido; estado activo consultado en cada operación.                                                         |
| Invitación          | Correo normalizado, hash SHA-256 del token aleatorio, rol, vencimiento y aceptación única. No se devuelve el token en las listas.                         |
| Cliente y producto  | Datos privados de empresa; desactivación conserva referencias históricas. SKU único por empresa.                                                          |
| Pedido y detalle    | Cliente y productos de la misma empresa. Número secuencial por empresa. Detalles guardan nombre, unidad, precio y cantidad históricos.                    |
| Pago y reverso      | Pago positivo ligado a pedido confirmado. Reverso único por pago; ambos conservan autor y fecha. Sin UPDATE/DELETE para runtime.                          |
| Gasto y auditoría   | Importe, concepto, categoría y responsable. Correcciones auditadas; desactivar retira el gasto de los reportes. Auditoría sin UPDATE/DELETE para runtime. |

Las claves y autores originales son inmutables. Miguel no puede eliminarse ni cambiarse desde el MVP. Administradores gestionan miembros no titulares y no pueden cambiar su propio acceso. Reactivar una membresía revocada requiere gestión explícita; una invitación no sobrescribe un rol existente.

## Permisos

| Acción                                 | Miguel | Admin | Ventas  | Finanzas | Consulta |
| -------------------------------------- | ----- | ----- | ------- | -------- | -------- |
| Leer información operativa y dashboard | Sí    | Sí    | Sí      | Sí       | Sí       |
| Clientes, productos, pedidos           | Sí    | Sí    | Sí      | Lectura  | Lectura  |
| Pagos, reversos y gastos               | Sí    | Propios | Propios | Propios | Lectura propia |
| Miembros no titulares e invitaciones      | Sí    | Sí    | No      | No       | No       |
| Nombre y zona horaria de empresa       | Sí    | No    | No      | No       | No       |

## Dinero, estados y fechas

- MXN exclusivamente; importes BIGINT en centavos. Entradas decimales se convierten por texto, sin Number ni punto flotante.
- Cantidades en milésimas enteras. Productos enteros exigen múltiplos de 1000. Cantidad positiva y máximo de tres decimales.
- Línea = precio en centavos × cantidad / 1000, redondeada a centavo con medios hacia arriba. Subtotal = suma de líneas; total = subtotal − descuento fijo + envío. Descuento entre cero y subtotal; envío no negativo. Límite de 9,000,000,000,000 centavos por valor monetario.
- Pedidos empiezan como borradores; se comprueba la versión para evitar sobrescribir una edición concurrente. La numeración se serializa por empresa. Confirmar fija datos descriptivos y conserva los precios negociados del borrador. Después sólo se permite cancelar, con todos los cobros revertidos. Las restricciones también existen en PostgreSQL.
- Pagos manuales positivos sólo en pedidos confirmados. Un bloqueo de fila serializa abonos, reversos y cancelaciones del mismo pedido. Una clave de idempotencia impide duplicar una solicitud reintentada. PostgreSQL vuelve a comprobar el saldo.
- Un reverso corrige una captura errónea. No implica devolución de dinero. Los ingresos del periodo usan la fecha del pago y excluyen los pagos revertidos; las correcciones recalculan el ingreso histórico. No existe tabla de ingresos independiente.
- Instantes UTC mediante timestamptz. Entradas y presentación usan la zona IANA de la empresa. Rangos incluyen el inicio del primer día local y excluyen el inicio del día siguiente al último.
- Dashboard: valor y número de pedidos confirmados en el periodo, cobros no revertidos del periodo, gastos activos del periodo y saldo acumulado al cierre. Los gastos corregidos se recalculan; no hay cierres contables.
- Reportes: catálogo extensible y submenú, con un corte semanal de lunes a domingo. La utilidad del corte es cobros vigentes menos gastos activos de la semana, en centavos enteros; los desgloses por titular, fondo, categoría y día concilian con el total. La atribución usa `fund_location` y la clasificación de cuentas históricas, sin depender de `created_by` ni de `responsible`. RLS conserva la visibilidad de movimientos por empresa y usuario, y la interfaz identifica las vistas parciales. El reporte consulta todos los movimientos de la semana sin el límite de 200 de los historiales.

## Evolución y decisiones reservadas

Los sprints aprobados se reflejan en los módulos: base segura → CRM/catálogo → pedidos → finanzas/dashboard → verificación. La moneda inicial y el alcance están cerrados. Los insumos de puesta en marcha son el usuario operador, correos invitados, proyecto Supabase, proyecto Vercel y datos reales.

Reembolsos reales, impuestos, saldo a favor, inventario, CFDI, costos y margen requieren nuevas reglas de negocio antes de incorporarse. No están inferidos por el modelo actual. Las listas tienen páginas de 200 registros. El selector de pedidos consulta el catálogo completo; para catálogos grandes convendrá sustituirlo por búsqueda remota.


## Origen y destino en Nueces Delitte

Los nuevos cobros y gastos de `nueces-delitte` guardan `fund_location`, con cuatro combinaciones de titular y medio. La clasificación de registros anteriores se obtiene de la cuenta vinculada y, para el historial de Laura, de la membresía que configura Miguel. Se conserva el método histórico. La consulta respeta la visibilidad por empresa y capturista antes de filtrar y paginar.

## Cuentas bancarias y efectivo en otras empresas

`financial_account` conserva las cuentas de débito y TDC de Miguel sin asociarlas a una empresa. Se pueden seleccionar dentro de empresas donde su titular tenga membresía OWNER activa. Esta disponibilidad automática es la regla inicial; la configuración individual por empresa y la vista corporativa quedan pendientes. Las cajas de efectivo sí tienen `company_id`, con `holder_id` opcional para distinguir efectivo de empresa y personal. La migración crea cajas para empresas y membresías existentes; un trigger privado las crea para nuevas membresías.

Cada cobro y gasto nuevo requiere `account_id`. Los registros históricos quedan sin cuenta hasta una decisión explícita de conciliación y no forman parte de los saldos de cuentas. Los cobros sólo admiten efectivo o débito. Los gastos a TDC incrementan la deuda. `credit_card_payment` descuenta la cuenta de origen y la deuda de la tarjeta sin crear otro gasto. Puede anularse con motivo, conservando auditoría e identidad inmutable. Los pagos superiores a la deuda generan saldo a favor; no existe control de límite, corte o vencimiento de tarjetas.

Los saldos inician en cero, se calculan con centavos enteros y se filtran por empresa: efectivo/débito = cobros vigentes − gastos activos − pagos de TDC; TDC = gastos activos − pagos de TDC. Gastos corregidos, cobros revertidos y pagos de TDC anulados recalculan el saldo. No se impide registrar egresos sin fondos porque la apertura inicia en cero y aún no hay conciliación ni aportaciones.

Sólo OWNER administra cuentas, consulta todos los movimientos y ve saldos de cuentas. Los demás miembros ven únicamente sus cobros y gastos; Ventas, Admin y Finanzas pueden registrarlos y corregirlos. Las políticas RLS aplican también a auditoría y reversos. Los pedidos permanecen visibles y utilizan funciones privadas de agregación que devuelven sólo el total cobrado, comprobando actor y empresa. Los bloqueos y triggers de pago/cancelación usan ese total para evitar sobrecobros al ocultar movimientos ajenos.
