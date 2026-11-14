import { test, expect } from "@playwright/test";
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
  await page.getByLabel("Correo del dueño").fill("owner@example.test");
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
  await owner.getByRole("link", { name: "Cuentas", exact: true }).click();
  await owner.getByRole("button", { name: /Cargar mis cuentas/ }).click();
  await expect(
    owner.getByRole("heading", { name: "BBVA · Débito", exact: true }),
  ).toBeVisible();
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
  await owner.getByLabel("Importe (MXN)", { exact: true }).fill("60.00");
  await owner.getByLabel("Método de pago").selectOption("Transferencia");
  await owner
    .getByLabel("Cuenta o efectivo de destino")
    .selectOption({ label: "BBVA · Débito" });
  await owner.getByRole("button", { name: "Registrar pago" }).click();
  await expect(owner.getByText("$100.00", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: "Gastos", exact: true }).click();
  await owner.getByText("Registrar un gasto", { exact: true }).click();
  await owner.getByLabel("Concepto", { exact: true }).fill("Entrega local");
  await owner
    .getByLabel("Categoría", { exact: true })
    .selectOption("Transporte y logística");
  await owner.getByLabel("Importe (MXN)").fill("12.34");
  await owner.getByLabel("Responsable").selectOption("Laura");
  await owner
    .getByLabel("Cuenta o efectivo de origen")
    .selectOption({ label: "BBVA · Crédito" });
  await owner.getByRole("button", { name: "Registrar gasto" }).click();
  await expect(
    owner.getByText(/Tarjeta de crédito · BBVA · Crédito/),
  ).toBeVisible();
  await owner.getByRole("link", { name: "Cuentas", exact: true }).click();
  await expect(
    owner
      .locator("details")
      .filter({
        has: owner.getByRole("heading", {
          name: "BBVA · Crédito",
          exact: true,
        }),
      })
      .getByText("$12.34", { exact: true }),
  ).toBeVisible();
  await owner
    .getByLabel("Cuenta o efectivo de origen", { exact: true })
    .selectOption({ label: "BBVA · Débito" });
  await owner
    .getByLabel("Tarjeta a pagar")
    .selectOption({ label: "BBVA · Crédito" });
  await owner.getByLabel("Importe del pago (MXN)").fill("10.00");
  await owner
    .getByRole("button", { name: "Registrar pago de tarjeta", exact: true })
    .click();
  await expect(
    owner
      .locator("details")
      .filter({
        has: owner.getByRole("heading", {
          name: "BBVA · Crédito",
          exact: true,
        }),
      })
      .getByText("$2.34", { exact: true }),
  ).toBeVisible();
  await expect(
    owner
      .locator("details")
      .filter({
        has: owner.getByRole("heading", { name: "BBVA · Débito", exact: true }),
      })
      .getByText("$50.00", { exact: true }),
  ).toBeVisible();
  await owner.screenshot({
    path: "test-results/accounts-desktop.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 390, height: 844 });
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await owner.screenshot({
    path: "test-results/accounts-mobile.png",
    fullPage: true,
  });
  await owner.setViewportSize({ width: 1280, height: 900 });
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
  await sales.goto(orderUrl);
  await expect(
    sales.getByRole("button", { name: "Registrar pago", exact: true }),
  ).toBeVisible();
  await expect(sales.getByText("$100.00", { exact: true })).toBeVisible();
  await expect(sales.getByText("BBVA · Débito", { exact: true })).toHaveCount(
    1,
  );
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
    .getByLabel("Cuenta o efectivo de origen", { exact: true })
    .selectOption({ label: "Plata · Crédito" });
  await sales
    .getByRole("button", { name: "Registrar gasto", exact: true })
    .click();
  await expect(
    sales.getByRole("heading", { name: "Gasto Laura", exact: true }),
  ).toBeVisible();
  await sales.getByRole("link", { name: "Cuentas", exact: true }).click();
  await expect(
    sales.getByRole("button", { name: /Cargar mis cuentas/ }),
  ).toHaveCount(0);
  await expect(sales.getByText("$50.00", { exact: true })).toHaveCount(0);
  await salesContext.close();
  await page.getByLabel("Nombre", { exact: true }).fill("Otra empresa");
  await page.getByLabel("Identificador de URL").fill("otra-empresa");
  await page.getByLabel("Correo del dueño").fill("owner@example.test");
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
  await owner.getByRole("link", { name: "Pedidos", exact: true }).click();
  await expect(owner.getByText("Tu primer pedido empieza")).toBeVisible();
  await owner.goto(orderUrl.replace("nueces-delitte", "otra-empresa"));
  await expect(
    owner.getByRole("heading", { name: "No pudimos completar esta consulta" }),
  ).toBeVisible();
  await owner.goto(orderUrl);
  await owner.getByRole("link", { name: "Pagos", exact: true }).click();
  await owner.getByText("$60.00 · Transferencia").click();
  await owner.getByLabel("Motivo de la corrección").fill("Error de captura");
  await owner.getByRole("button", { name: "Revertir pago" }).click();
  await expect(owner.getByText("Revertido", { exact: true })).toBeVisible();
  await owner.goto(orderUrl);
  await owner.getByText("Cancelar pedido", { exact: true }).click();
  await owner.getByRole("button", { name: "Sí, cancelar pedido" }).click();
  await expect(owner.getByText("Cancelado", { exact: true })).toBeVisible();
  await context.close();
});
