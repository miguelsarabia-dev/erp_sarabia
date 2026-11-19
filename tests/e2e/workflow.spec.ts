import { test, expect } from "@playwright/test";
const destinations = [
  "Banco de Miguel",
  "Efectivo de Miguel",
  "Banco de Laura",
  "Efectivo de Laura",
];
test("invitación → empresa → catálogo → pedido → cobros → gasto → dashboard y aislamiento", async ({
  page,
  browser,
  request,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("Correo electrónico", { exact: true })
    .fill("operator@example.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByRole("link", { name: "Administrar plataforma" }).click();
  await page.getByLabel("Correo de Miguel").fill("owner@example.test");
  await page.getByRole("button", { name: "Crear empresa e invitar" }).click();
  await expect(
    page.getByText("nueces-delitte · America/Chihuahua"),
  ).toBeVisible();
  const messages = await (
    await request.get(`${process.env.E2E_AUTH_URL}/__test/mail`)
  ).json();
  const context = await browser.newContext();
  const owner = await context.newPage();
  await owner.goto(messages[0].url);
  await owner.getByLabel("Contraseña de tu cuenta").fill("owner-password-123");
  await owner.getByRole("button", { name: "Unirme a la empresa" }).click();
  await expect(
    owner.getByRole("heading", { name: "Resumen general" }),
  ).toBeVisible();
  await expect(
    owner.getByRole("link", { name: "Cuentas", exact: true }),
  ).toHaveCount(0);
  await owner.goto("/nueces-delitte/cuentas");
  await expect(owner).toHaveURL(/\/nueces-delitte\/pagos$/);
  await owner.getByRole("link", { name: "Clientes", exact: true }).click();
  await owner.getByText("Agregar un cliente", { exact: true }).click();
  await owner.getByLabel("Nombre del cliente").fill("Café Central");
  await owner.getByLabel("Correo electrónico").fill("cafe@example.test");
  await owner.getByRole("button", { name: "Crear cliente" }).click();
  await expect(
    owner.getByRole("heading", { name: "Café Central" }),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Productos", exact: true }).click();
  await owner.getByText("Agregar al catálogo").click();
  await owner.getByLabel("Nombre del producto").fill("Nuez premium");
  await expect(owner.getByLabel("SKU", { exact: true })).toHaveValue(
    "Se generará automáticamente",
  );
  await owner.getByLabel("Precio por unidad (MXN)").fill("200.00");
  await owner.getByLabel("Unidad vendible").selectOption("kg");
  await owner.getByLabel("Admite cantidades").check();
  await owner.getByRole("button", { name: "Crear producto" }).click();
  await owner.getByRole("link", { name: "Pedidos", exact: true }).click();
  await owner.getByRole("link", { name: "Nuevo pedido" }).click();
  await owner.getByLabel("Cantidad 1", { exact: true }).fill("0.750");
  await owner.getByLabel("Descuento fijo").fill("10.00");
  await owner.getByLabel("Envío (MXN)").fill("20.00");
  await owner.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(
    owner.getByRole("heading", { name: "Pedido #0001" }),
  ).toBeVisible();
  await owner.getByRole("button", { name: "Confirmar pedido" }).click();
  await expect(
    owner.getByText("Confirmado", { exact: true }).first(),
  ).toBeVisible();
  const orderUrl = owner.url();
  const destination = owner.getByLabel("Destino del dinero");
  await expect(destination).toHaveValue("");
  await expect(destination.locator("option:not([disabled])")).toHaveText(
    destinations,
  );
  await expect(owner.getByLabel("Método de pago")).toHaveCount(0);
  for (let index = 0; index < destinations.length; index++) {
    const label = destinations[index];
    await owner
      .getByLabel("Importe (MXN)", { exact: true })
      .fill(`${12 + index * 2}.00`);
    await destination.selectOption({ label });
    await owner.getByRole("button", { name: "Registrar pago" }).click();
    await expect(
      owner.getByRole("cell", { name: label, exact: true }),
    ).toBeVisible();
  }
  await expect(owner.getByText("$100.00", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: "Gastos", exact: true }).click();
  await owner.getByText("Registrar un gasto", { exact: true }).click();
  await owner.getByLabel("Concepto", { exact: true }).fill("Entrega local");
  await owner
    .getByLabel("Categoría", { exact: true })
    .selectOption("Transporte y logística");
  await owner.getByLabel("Importe (MXN)").fill("12.34");
  await owner.getByLabel("Responsable").selectOption("Laura");
  await expect(owner.getByLabel("Origen del dinero")).toHaveValue("");
  await owner
    .getByLabel("Origen del dinero")
    .selectOption({ label: "Efectivo de Laura" });
  await owner.getByRole("button", { name: "Registrar gasto" }).click();
  await expect(
    owner.getByText(/Responsable: Laura · Origen: Efectivo de Laura/),
  ).toBeVisible();
  const deliveryCost = owner.locator("details", {
    has: owner.getByRole("heading", { name: "Entrega local" }),
  });
  await deliveryCost.locator("summary").click();
  await deliveryCost
    .getByLabel("Origen del dinero")
    .selectOption({ label: "Banco de Laura" });
  await deliveryCost
    .getByRole("button", { name: "Guardar corrección" })
    .click();
  await expect(
    owner.getByText(/Responsable: Laura · Origen: Banco de Laura/),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Resumen", exact: true }).click();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Cobros netos" })
      .getByText("$60.00", { exact: true }),
  ).toBeVisible();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Por cobrar" })
      .getByText("$100.00", { exact: true }),
  ).toBeVisible();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Gastos" })
      .getByText("$12.34", { exact: true }),
  ).toBeVisible();
  await owner.screenshot({
    path: "test-results/dashboard-desktop.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 390, height: 844 });
  await expect(
    owner.getByRole("heading", { name: "Resumen general" }),
  ).toBeVisible();
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await owner.screenshot({
    path: "test-results/dashboard-mobile.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 1280, height: 900 });
  await owner.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(
    owner.getByRole("heading", { name: "Métodos de pago" }),
  ).toHaveCount(0);
  await owner.getByLabel("Correo electrónico").fill("sales@example.test");
  await owner.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(
    owner.getByRole("cell", { name: "sales@example.test", exact: true }),
  ).toBeVisible();
  const invites = await (
    await request.get(`${process.env.E2E_AUTH_URL}/__test/mail`)
  ).json();
  const salesContext = await browser.newContext();
  const sales = await salesContext.newPage();
  await sales.goto(invites.at(-1).url);
  await sales.getByLabel("Contraseña de tu cuenta").fill("sales-password-123");
  await sales.getByRole("button", { name: "Unirme a la empresa" }).click();
  await expect(
    sales.getByRole("heading", { name: "Resumen general" }),
  ).toBeVisible();
  await owner.reload();
  const lauraUser = owner.getByLabel("Usuario de Laura");
  await lauraUser.selectOption({ label: "sales@example.test" });
  await owner.getByRole("button", { name: "Guardar usuario de Laura" }).click();
  await expect(lauraUser.locator("option:checked")).toHaveText(
    "sales@example.test",
  );
  await sales.goto(orderUrl);
  await expect(
    sales.getByRole("button", { name: "Registrar pago", exact: true }),
  ).toBeVisible();
  await expect(sales.getByText("$100.00", { exact: true })).toBeVisible();
  await expect(
    sales.getByRole("cell", { name: "Banco de Miguel", exact: true }),
  ).toHaveCount(0);
  await sales.getByRole("link", { name: "Pagos", exact: true }).click();
  await expect(
    sales.getByText("Los pagos de tus pedidos aparecerán aquí."),
  ).toBeVisible();
  await sales.getByRole("link", { name: "Gastos", exact: true }).click();
  await expect(sales.getByText("Entrega local", { exact: true })).toHaveCount(
    0,
  );
  await sales.getByText("Registrar un gasto", { exact: true }).click();
  await sales.getByLabel("Concepto", { exact: true }).fill("Gasto Laura");
  await sales.getByLabel("Categoría", { exact: true }).selectOption("Otros");
  await sales.getByLabel("Responsable", { exact: true }).selectOption("Laura");
  await sales.getByLabel("Importe (MXN)", { exact: true }).fill("5.00");
  await sales
    .getByLabel("Origen del dinero", { exact: true })
    .selectOption({ label: "Banco de Miguel" });
  await sales
    .getByRole("button", { name: "Registrar gasto", exact: true })
    .click();
  await expect(
    sales.getByRole("heading", { name: "Gasto Laura", exact: true }),
  ).toBeVisible();
  await expect(
    sales.getByText(/Responsable: Laura · Origen: Banco de Miguel/),
  ).toBeVisible();
  await sales
    .getByLabel("Filtrar por origen")
    .selectOption({ label: "Banco de Laura" });
  await sales.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(sales.getByRole("heading", { name: "Gasto Laura" })).toHaveCount(
    0,
  );
  await expect(
    sales.getByRole("heading", { name: "Entrega local" }),
  ).toHaveCount(0);
  await owner.getByRole("link", { name: "Gastos", exact: true }).click();
  await owner
    .getByLabel("Usuario", { exact: true })
    .selectOption({ label: "sales@example.test" });
  await owner
    .getByLabel("Filtrar por origen")
    .selectOption({ label: "Banco de Miguel" });
  await owner.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(
    owner.getByRole("heading", { name: "Gasto Laura" }),
  ).toBeVisible();
  await expect(
    owner.getByRole("heading", { name: "Entrega local" }),
  ).toHaveCount(0);
  const firstExpensePage = new URL(owner.url());
  const nextExpensePage = new URL(firstExpensePage);
  nextExpensePage.searchParams.set("page", "2");
  await owner.goto(nextExpensePage.toString());
  await expect(owner.getByRole("heading", { name: "Gasto Laura" })).toHaveCount(
    0,
  );
  await owner.getByRole("link", { name: /Anterior/ }).click();
  await expect(
    owner.getByRole("heading", { name: "Gasto Laura" }),
  ).toBeVisible();
  expect(new URL(owner.url()).searchParams.get("user")).toBe(
    firstExpensePage.searchParams.get("user"),
  );
  expect(new URL(owner.url()).searchParams.get("fund")).toBe("OWNER_BANK");
  await owner.getByRole("link", { name: "Reportes", exact: true }).click();
  await expect(
    owner.getByRole("heading", { name: "Reportes", exact: true }),
  ).toBeVisible();
  await owner
    .getByRole("group", { name: "Submenú de reportes" })
    .getByRole("link", { name: "Corte semanal", exact: true })
    .click();
  await expect(
    owner.getByRole("heading", { name: "Corte semanal", exact: true }),
  ).toBeVisible();
  const reportMetric = (label: string) =>
    owner
      .locator(".metric")
      .filter({ has: owner.getByText(label, { exact: true }) });
  await expect(
    reportMetric("Ventas cobradas").getByText("$60.00", { exact: true }),
  ).toBeVisible();
  await expect(
    reportMetric("Gastos").getByText("$17.34", { exact: true }),
  ).toBeVisible();
  await expect(
    reportMetric("Utilidad del corte").getByText("$42.66", { exact: true }),
  ).toBeVisible();
  const byOwner = owner
    .locator("section.panel")
    .filter({
      has: owner.getByRole("heading", {
        name: "Desglose por titular del dinero",
        exact: true,
      }),
    });
  await expect(
    byOwner
      .getByRole("row")
      .filter({
        has: owner.getByRole("rowheader", { name: "Miguel", exact: true }),
      }),
  ).toHaveText(/Miguel\s*\$26\.00\s*\$5\.00\s*\$21\.00/);
  await expect(
    byOwner
      .getByRole("row")
      .filter({
        has: owner.getByRole("rowheader", { name: "Laura", exact: true }),
      }),
  ).toHaveText(/Laura\s*\$34\.00\s*\$12\.34\s*\$21\.66/);
  await owner
    .getByLabel("Titular del dinero", { exact: true })
    .selectOption("laura");
  await owner.getByRole("button", { name: "Consultar corte" }).click();
  await expect(
    reportMetric("Utilidad del corte").getByText("$21.66", { exact: true }),
  ).toBeVisible();
  await owner.getByRole("link", { name: "← Semana anterior" }).click();
  await expect(
    owner.getByLabel("Titular del dinero", { exact: true }),
  ).toHaveValue("laura");
  await expect(
    owner.getByText(
      "No hay cobros ni gastos para esta semana y el titular del dinero seleccionado.",
    ),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Semana actual", exact: true }).click();
  await owner
    .getByLabel("Titular del dinero", { exact: true })
    .selectOption("all");
  await owner.getByRole("button", { name: "Consultar corte" }).click();
  await expect(
    reportMetric("Utilidad del corte").getByText("$42.66", { exact: true }),
  ).toBeVisible();
  await owner.screenshot({
    path: "test-results/weekly-report-desktop.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 390, height: 844 });
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await owner.screenshot({
    path: "test-results/weekly-report-mobile.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 1280, height: 900 });
  await sales.goto("/nueces-delitte/reportes/corte-semanal");
  await expect(sales.getByText(/Vista limitada: solo incluye/)).toBeVisible();
  await expect(
    sales
      .locator(".metric")
      .filter({ has: sales.getByText("Gastos", { exact: true }) })
      .getByText("$5.00", { exact: true }),
  ).toBeVisible();
  await salesContext.close();
  await page.getByLabel("Nombre", { exact: true }).fill("Otra empresa");
  await page.getByLabel("Identificador de URL").fill("otra-empresa");
  await page.getByLabel("Correo de Miguel").fill("owner@example.test");
  await page.getByRole("button", { name: "Crear empresa e invitar" }).click();
  await expect(
    page.getByText("otra-empresa · America/Chihuahua"),
  ).toBeVisible();
  const otherMessages = await (
    await request.get(`${process.env.E2E_AUTH_URL}/__test/mail`)
  ).json();
  await owner.goto(otherMessages.at(-1).url);
  await owner.getByLabel("Contraseña de tu cuenta").fill("owner-password-123");
  await owner.getByRole("button", { name: "Unirme a la empresa" }).click();
  await owner.getByRole("link", { name: "Cuentas", exact: true }).click();
  await owner.getByRole("button", { name: /Cargar mis cuentas/ }).click();
  await expect(
    owner.getByRole("heading", { name: "BBVA · Débito", exact: true }),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Pedidos", exact: true }).click();
  await expect(owner.getByText("Tu primer pedido empieza")).toBeVisible();
  await owner.goto(orderUrl.replace("nueces-delitte", "otra-empresa"));
  await expect(
    owner.getByRole("heading", { name: "No pudimos completar esta consulta" }),
  ).toBeVisible();
  await owner.goto(orderUrl);
  await owner.getByRole("link", { name: "Pagos", exact: true }).click();
  await owner
    .getByLabel("Filtrar por destino")
    .selectOption({ label: "Banco de Miguel" });
  await owner.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(
    owner.getByText("Destino: Banco de Miguel", { exact: false }),
  ).toBeVisible();
  await expect(
    owner.getByText("Destino: Efectivo de Laura", { exact: false }),
  ).toHaveCount(0);
  await owner.getByLabel("Filtrar por destino").selectOption("");
  await owner.getByRole("button", { name: "Filtrar", exact: true }).click();
  for (const [index, label] of destinations.entries()) {
    const payment = owner.locator("details", { hasText: `Destino: ${label}` });
    await payment.locator("summary").click();
    await payment
      .getByLabel("Motivo de la corrección")
      .fill("Error de captura");
    await payment.getByRole("button", { name: "Revertir pago" }).click();
    await expect(owner.getByText("Revertido", { exact: true })).toHaveCount(
      index + 1,
    );
  }
  await owner.goto(orderUrl);
  await expect(
    owner.getByText("$160.00", { exact: true }).last(),
  ).toBeVisible();
  await owner.getByText("Cancelar pedido", { exact: true }).click();
  await owner.getByRole("button", { name: "Sí, cancelar pedido" }).click();
  await expect(owner.getByText("Cancelado", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: "Mano de obra", exact: true }).click();
  const employees = owner.locator("section.panel").filter({
    has: owner.getByRole("heading", { name: "Empleados", exact: true }),
  });
  await employees
    .locator("summary")
    .filter({ hasText: "Agregar empleado" })
    .click();
  await employees.getByLabel("Nombre del empleado").fill("Ana producción");
  await employees
    .getByRole("button", { name: "Agregar empleado", exact: true })
    .click();
  await expect(
    employees.locator("summary").filter({ hasText: "Ana producción" }),
  ).toBeVisible();
  await owner.goto(
    "/nueces-delitte/mano-de-obra?start=2026-11-16&end=2026-11-22",
  );
  const production = owner.locator("section.panel").filter({
    has: owner.getByRole("heading", {
      name: "Registrar mano de obra",
      exact: true,
    }),
  });
  await production
    .getByLabel("Empleado", { exact: true })
    .selectOption({ label: "Ana producción" });
  await production.getByLabel("Fecha de trabajo").fill("2026-11-18");
  await production.getByLabel("Kilos elaborados").fill("5");
  await expect(production.getByLabel("Pago por kilo (MXN)")).toHaveValue(
    "40.00",
  );
  await expect(production.getByLabel("Total de mano de obra")).toHaveText(
    "$200.00",
  );
  await production
    .getByRole("button", { name: "Registrar trabajo", exact: true })
    .click();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Pendiente de pago" })
      .getByText("$200.00", { exact: true }),
  ).toBeVisible();
  await production
    .getByLabel("Empleado", { exact: true })
    .selectOption({ label: "Ana producción" });
  await production.getByLabel("Fecha de trabajo").fill("2026-11-18");
  await production
    .getByLabel("Producto elaborado")
    .selectOption("Nuez con chocolate");
  await production.getByLabel("Kilos elaborados").fill("1.25");
  await production
    .getByRole("button", { name: "Registrar trabajo", exact: true })
    .click();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Pendiente de pago" })
      .getByText("$250.00", { exact: true }),
  ).toBeVisible();
  await owner.getByLabel("Agrupar reporte").selectOption("week");
  await owner.getByRole("button", { name: "Ver corte", exact: true }).click();
  await expect(
    owner.getByRole("heading", {
      name: "Reporte por semana · lunes a domingo",
    }),
  ).toBeVisible();
  await owner.screenshot({
    path: "test-results/labor-desktop.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 390, height: 844 });
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await owner.screenshot({
    path: "test-results/labor-mobile.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 1280, height: 900 });
  const cut = owner.locator("section.panel").filter({
    has: owner.getByRole("heading", {
      name: "Corte por empleado",
      exact: true,
    }),
  });
  await cut.locator("summary").click();
  await cut.getByLabel("Responsable del pago").selectOption("Miguel");
  await cut.getByLabel("Origen del dinero").selectOption("OWNER_CASH");
  await cut.getByRole("button", { name: "Registrar pago y gasto" }).click();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Pendiente de pago" })
      .getByText("$0.00", { exact: true }),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Gastos", exact: true }).click();
  const laborExpense = owner.locator("details").filter({
    has: owner.getByRole("heading", {
      name: "Mano de obra · Ana producción · 2026-11-16 al 2026-11-22",
      exact: true,
    }),
  });
  await expect(
    laborExpense.getByText("$250.00", { exact: true }),
  ).toBeVisible();
  await laborExpense.locator("summary").click();
  await laborExpense
    .getByRole("link", { name: "Ver corte o anular para corregir" })
    .click();
  const payrollPayments = owner.locator("section.panel").filter({
    has: owner.getByRole("heading", {
      name: "Pagos de mano de obra",
      exact: true,
    }),
  });
  await payrollPayments.locator("summary").click();
  await payrollPayments
    .getByLabel("Motivo de anulación")
    .fill("Corregir captura");
  await payrollPayments
    .getByRole("button", { name: "Anular corte y gasto" })
    .click();
  await expect(
    owner
      .locator(".metric")
      .filter({ hasText: "Pendiente de pago" })
      .getByText("$250.00", { exact: true }),
  ).toBeVisible();
  await expect(
    payrollPayments.getByRole("heading", { name: "Ana producción · Anulado" }),
  ).toBeVisible();
  await owner.goto("/otra-empresa/mano-de-obra");
  await expect(owner.getByText("Ana producción", { exact: true })).toHaveCount(
    0,
  );
  await context.close();
});
