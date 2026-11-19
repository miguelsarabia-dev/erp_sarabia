# Guía de usuario · Delitte Administración

Esta guía describe las funciones disponibles actualmente en el sistema. Está dirigida al dueño de la empresa y a las personas que invite a su equipo. La dirección del sistema se la proporciona el administrador; en los ejemplos, `https://tu-sistema` representa esa dirección.

## 1. Primer acceso del dueño

El dueño **no crea la empresa desde su cuenta**. Un operador de plataforma registra la empresa y envía la primera invitación al correo del dueño.

1. Abre el correo de invitación y pulsa el enlace para aceptar.
2. Comprueba que la pantalla **Aceptar invitación** muestre el correo con el que fuiste invitado. El enlace corresponde a ese correo y dura **7 días**.
3. Escribe una contraseña de **al menos 12 caracteres** y pulsa **Unirme a la empresa**. Si ya tenías una cuenta, esta acción también actualiza su contraseña.
4. Al terminar, se abre el **Resumen general** de la empresa.

Para volver a entrar después, abre `https://tu-sistema/login`, escribe el mismo correo y tu contraseña y pulsa **Iniciar sesión**. Si tienes acceso a varias empresas, la pantalla **Tus empresas** te permite elegir una. Dentro de una empresa puedes usar **Cambiar empresa** para volver a esa lista. Para salir, pulsa **Salir** o **Cerrar sesión**.

### Si no recibiste el correo o el enlace dejó de funcionar

- Revisa la carpeta de correo no deseado y confirma que se usó el correo correcto.
- Si la invitación inicial del dueño venció y todavía no se ha aceptado, pide al operador de plataforma que pulse **Reenviar invitación del dueño** en **Administrar plataforma**. Si ya la aceptaste, entra con tu correo y contraseña o usa la recuperación de contraseña.
- Si ya aceptaste la invitación y olvidaste la contraseña, abre **¿Olvidaste tu contraseña?** en la pantalla de acceso, escribe tu correo y pulsa **Enviar enlace**. Sigue el correo recibido para definir una contraseña nueva de al menos 12 caracteres.
- Si ves **Invitación no disponible**, confirma que abriste el enlace más reciente con el correo invitado. Solicita una nueva invitación si venció o fue revocada.

## 2. Conoce tu espacio de trabajo

El menú de Nueces Delitte contiene **Resumen**, **Clientes**, **Productos**, **Pedidos**, **Pagos**, **Gastos** y **Configuración**. En la parte superior se muestra tu correo y tu rol. Cada empresa tiene sus propios datos y permisos.

Todos los importes se manejan en **pesos mexicanos (MXN)**. Las fechas y horas se muestran según la zona horaria configurada para la empresa.

## 3. Invitar usuarios y administrar accesos

El **dueño** y los **administradores** pueden invitar personas y gestionar miembros que no sean dueños.

### Enviar una invitación

1. Entra a la empresa y abre **Configuración**.
2. En **Invitar a tu equipo**, escribe el **Correo electrónico** de la persona.
3. Selecciona el **Rol**. El valor inicial es **Ventas**.
4. Pulsa **Enviar invitación**. El enlace enviado vence en **7 días**.
5. La persona abre el correo, verifica el correo mostrado en **Aceptar invitación**, define una contraseña de al menos 12 caracteres y pulsa **Unirme a la empresa**.

El rol **Dueño** sólo se asigna en la invitación inicial desde la plataforma; no aparece entre los roles que se pueden invitar aquí. Si falla el envío del correo, la invitación puede quedar pendiente: vuelve a invitar a esa persona para generar y enviar un enlace nuevo.

### Revisar o cambiar accesos

- En **Configuración → Miembros**, abre el registro de una persona. Puedes cambiar su **Rol**, activar o desactivar **Acceso activo**, y pulsar **Actualizar acceso**.
- La membresía del dueño está protegida. Tampoco puedes modificar tu propia membresía desde esta pantalla.
- En **Configuración → Invitaciones** puedes ver el correo, rol y estado de los enlaces. Una invitación vigente de un miembro que aún no se acepta puede anularse con **Revocar enlace**. Para reenviar a un miembro, crea una invitación nueva con su correo; el enlace pendiente anterior deja de estar vigente.
- Desactivar el acceso de un miembro impide que entre a esa empresa. Para devolverle acceso a una membresía revocada, vuelve a activar **Acceso activo** en **Miembros**.

### Qué permite cada rol

| Rol               | Consultar datos | Clientes, productos y pedidos | Pagos y gastos       | Miembros e invitaciones | Datos de la empresa |
| ----------------- | --------------- | ----------------------------- | -------------------- | ----------------------- | ------------------- |
| **Dueño**         | Sí              | Crear y editar                | Registrar y corregir | Gestionar               | Editar              |
| **Administrador** | Sí              | Crear y editar                | Registrar y corregir | Gestionar               | Consultar           |
| **Ventas**        | Sí              | Crear y editar                | Registrar y corregir propios | —                       | Consultar           |
| **Finanzas**      | Sí              | Consultar                     | Registrar y corregir | —                       | Consultar           |
| **Consulta**      | Sí              | Consultar                     | Consultar            | —                       | Consultar           |

## 4. Preparar clientes y productos

Necesitas **al menos un cliente activo y un producto activo** para crear un pedido.

### Clientes

1. Abre **Clientes** y despliega **Nuevo cliente → Agregar un cliente**.
2. Escribe el **Nombre del cliente**. También puedes añadir correo, teléfono, dirección y notas.
3. Deja marcada la opción **Cliente activo** si se podrá usar en pedidos y pulsa **Crear cliente**.
4. Para corregir datos, abre el cliente en el directorio, edita sus campos y pulsa **Guardar cambios**. Puedes desactivar un cliente sin borrar sus pedidos anteriores.

El cuadro de búsqueda permite localizar clientes por nombre. Usa la paginación para recorrer más resultados.

### Productos

1. Abre **Productos** y despliega **Nuevo producto → Agregar al catálogo**.
2. Captura **Nombre del producto**, **SKU**, **Precio por unidad (MXN)** y **Unidad vendible** (por ejemplo, pieza, paquete o kg).
3. Marca **Admite cantidades con hasta 3 decimales** si se venderá por cantidades fraccionarias; de lo contrario, los pedidos exigirán cantidades enteras.
4. Deja marcada **Producto activo** y pulsa **Crear producto**.
5. Para cambiar un producto, ábrelo en el catálogo, edita los campos y pulsa **Guardar cambios**. El SKU debe ser único dentro de la empresa.

Puedes buscar productos por nombre. Desactivar un producto evita utilizarlo en nuevos pedidos y conserva la información histórica de los pedidos confirmados.

## 5. Crear y gestionar pedidos

1. Abre **Pedidos** y pulsa **Nuevo pedido**. También puedes usar **Nuevo pedido** desde **Resumen**.
2. Selecciona un **Cliente** y, si hace falta, escribe **Notas del pedido**.
3. Selecciona cada producto, indica **Cantidad** y revisa o ajusta **Precio MXN**. Usa **Agregar producto** para añadir líneas; puedes quitar una línea con **×** mientras quede al menos una.
4. Captura **Descuento fijo (MXN)** y **Envío (MXN)**. Revisa el subtotal y el total calculados en pantalla.
5. Pulsa **Guardar borrador**. El sistema abre el detalle del pedido, donde puedes revisar y editar el borrador.
6. Cuando esté correcto, pulsa **Confirmar pedido**. Después de confirmarlo, ya no se puede editar el pedido. Entonces se pueden registrar cobros.

El descuento no puede superar el subtotal. El pedido admite entre 1 y 100 líneas. Si el sistema indica que el pedido cambió, recarga la página antes de editar otra vez.

### Estados y cancelación

- **Borrador:** se puede editar y confirmar; todavía no admite pagos.
- **Confirmado:** conserva los datos del pedido y admite pagos hasta cubrir el saldo.
- **Cancelado:** es un estado definitivo. Para cancelar un pedido con pagos vigentes, primero hay que revertirlos en **Pagos**. Puedes revertir tus propios cobros; el dueño puede revertir los de cualquier usuario.

La lista **Pedidos** muestra número, cliente, fecha, estado, total y saldo por cobrar de cada pedido confirmado. Abre el número para ver el detalle.

## 6. Registrar y corregir pagos

Los pagos se capturan **manualmente** desde un pedido confirmado.

1. Abre **Pedidos** y entra al pedido correspondiente.
2. En **Cobros del pedido**, revisa **Cobrado** y **Pendiente**.
3. Captura **Importe (MXN)**, **Destino del dinero**, **Fecha y hora** y, si la tienes, **Referencia**. Para el destino, elige **Banco de Dueño**, **Efectivo de Dueño**, **Banco de Laura** o **Efectivo de Laura**.
4. Pulsa **Registrar pago**. El importe debe ser positivo y no puede superar el saldo pendiente.

Abre **Pagos** para revisar el historial y filtrar por destino. Cada registro muestra el importe, el destino, quién capturó el cobro, el pedido y el estado. Los cobros anteriores conservan su método de pago.

Si capturaste un pago incorrecto, abre el registro en **Pagos**, escribe el **Motivo de la corrección** y pulsa **Revertir pago**. El sistema conserva el pago y el motivo en el historial, y vuelve a mostrar ese importe como saldo pendiente. **Revertir un registro no realiza una devolución bancaria**; cualquier devolución real debe gestionarse fuera del sistema.

## 7. Registrar gastos

1. Abre **Gastos** y despliega **Nuevo gasto → Registrar un gasto**.
2. Escribe **Concepto**, **Importe (MXN)** y **Fecha y hora**. Selecciona la **Categoría**, la persona que hizo el gasto en **Responsable** y de dónde salió el dinero en **Origen del dinero**. Puedes elegir, por ejemplo, **Laura** como responsable y **Banco de Dueño** como origen.
3. Deja marcada **Incluir en gastos activos** si debe aparecer en los totales y pulsa **Registrar gasto**.

Para corregir un gasto, ábrelo en el historial, cambia los campos y pulsa **Guardar corrección**. Si desmarcas **Incluir en gastos activos**, el gasto permanece en el historial, pero deja de contar en los totales de gastos.

En Gastos y Pagos, el dueño puede combinar el filtro de origen o destino con **Usuario**, que identifica a quien capturó el movimiento. Laura puede filtrar sus propios movimientos aunque haya usado dinero del dueño. Los movimientos anteriores cuyo titular o medio no se puede confirmar aparecen como **Sin clasificar**.

## 8. Leer el Resumen general

Abre **Resumen** para consultar la actividad de la empresa. Por defecto, el periodo va desde el primer día del mes actual hasta hoy, según la zona horaria de la empresa. Puedes cambiar **Desde** y **Hasta** y pulsar **Aplicar periodo**.

| Indicador               | Qué muestra                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| **Pedidos confirmados** | Importe total y cantidad de pedidos confirmados en el periodo.                            |
| **Cobros netos**        | Pagos con fecha dentro del periodo que no se han revertido.                               |
| **Por cobrar**          | Saldo acumulado de pedidos confirmados hasta el cierre del periodo, menos pagos vigentes. |
| **Gastos**              | Gastos activos con fecha dentro del periodo.                                              |

Debajo de los indicadores aparecen pedidos del periodo y gastos recientes, con enlaces a sus secciones. Los importes pueden cambiar al corregir gastos, revertir pagos o cancelar pedidos.

## 9. Consultar el corte semanal

1. Abre **Reportes → Corte semanal** desde el submenú.
2. En **Fecha de la semana**, elige cualquier día de la semana que quieres consultar. El corte abarca de lunes a domingo en la zona horaria de la empresa.
3. Selecciona **General**, **Dueño**, **Laura** o **Sin clasificar** en **Dueño del dinero** y pulsa **Consultar corte**. También puedes navegar entre semanas con los enlaces anterior, actual y siguiente.

El reporte muestra **Ventas cobradas**, **Gastos** y **Utilidad del corte = ventas cobradas − gastos**. Las ventas se cuentan cuando se cobra el dinero, aunque el pedido corresponda a otra semana. Los gastos incluyen la mano de obra cuyo pago ya fue registrado como gasto.

El desglose usa el destino de cada cobro y el origen de cada gasto. Por ejemplo, un gasto capturado por Laura con origen **Banco de Dueño** se suma al dinero del dueño; la persona seleccionada en **Responsable** no cambia esta clasificación. Debajo aparecen los desgloses por dueño del dinero, banco/efectivo, categoría de gasto y día. Los movimientos históricos que no se pueden clasificar permanecen en **Sin clasificar** y forman parte del total general.

El dueño puede consultar todos los movimientos de la empresa. Los demás usuarios ven sus propios registros y una indicación de vista limitada. Los pagos revertidos y los gastos inactivos se excluyen; las correcciones actualizan el corte consultado.

## 10. Configuración de la empresa

En **Configuración → Empresa**, el dueño puede cambiar el **Nombre de la empresa** y la **Zona horaria IANA**, y luego pulsar **Guardar configuración**. La moneda es MXN. Los demás roles pueden consultar estos datos.

En **Configuración → Usuario de Laura**, el dueño puede elegir el usuario de Laura y pulsar **Guardar usuario de Laura**. Esto permite clasificar movimientos anteriores vinculados a sus cuentas de débito o efectivo personal.

## 11. Alcance actual

El sistema permite gestionar empresas, accesos, clientes, productos, pedidos, pagos manuales, reversos, gastos y un resumen de actividad. Actualmente **no** lleva inventario, facturas CFDI, impuestos, reembolsos bancarios, saldos a favor, costos ni márgenes. El resumen es una vista operativa, no un cierre contable.


## Cuentas bancarias, efectivo y tarjetas de crédito en otras empresas

En **Cuentas**, el dueño puede cargar las cuentas iniciales con **Cargar mis cuentas iniciales**. El botón crea cuatro cuentas de débito (BBVA, Nu, Scotiabank, Banco Azteca) y tres TDC (BBVA, Scotiabank, Plata). Puede usarse otra vez sin duplicarlas. También se pueden agregar cuentas, renombrarlas o desactivarlas para nuevos movimientos.

Hay efectivo de empresa y efectivo personal para cada usuario. Al registrar un cobro, indica dónde ingresó el dinero; al registrar un gasto, indica de dónde salió. La misma cuenta bancaria puede usarse en varias empresas del dueño, pero sus saldos se calculan por separado. Todos comienzan en cero. Los registros anteriores sin cuenta asignada permanecen fuera de estos saldos.

Una compra pagada con TDC se registra como gasto y aumenta lo pendiente de esa tarjeta. Cuando pagues la tarjeta, abre **Cuentas → Registrar pago de tarjeta de crédito**, elige el origen, la tarjeta, el importe y la fecha. Ese pago disminuye ambos saldos y no vuelve a sumarse a Gastos. Puedes anular un pago equivocado indicando el motivo. Un pago mayor a lo pendiente muestra saldo a favor.

Los colaboradores ven sus propios cobros y gastos y pueden seleccionar las cuentas del dueño disponibles en la empresa. El dueño ve todos los movimientos, administra cuentas y consulta los saldos. El total cobrado y pendiente del pedido considera todos los cobros vigentes.

La vista corporativa y la selección de qué cuentas habilitar en cada empresa quedan para una etapa posterior.
