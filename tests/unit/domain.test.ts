import { describe, it, expect } from "vitest";
import {
  cents,
  milli,
  lineTotal,
  orderTotals,
  decimal,
  money,
} from "@/shared/money";
import { can, type Role } from "@/shared/permissions";
import { localInstant, period, validTimezone } from "@/shared/dates";
import { orderSchema, deliverySchema } from "@/modules/orders/service";
describe("dinero y cantidades exactas", () => {
  it("convierte MXN y cantidades sin punto flotante", () => {
    expect(cents("123456.78")).toBe(12345678n);
    expect(milli("0.750")).toBe(750n);
    expect(decimal(750n, 3)).toBe("0.750");
  });
  it.each([
    "-1",
    "1e3",
    "NaN",
    "Infinity",
    "1.001",
    "1,00",
    "1.",
    "  ",
    "01.00",
  ])("rechaza dinero ambiguo %s", (v) => expect(() => cents(v)).toThrow());
  it("redondea medio centavo hacia arriba por línea", () => {
    expect(lineTotal(1n, 500n)).toBe(1n);
    expect(lineTotal(1n, 499n)).toBe(0n);
    expect(lineTotal(12999n, 750n)).toBe(9749n);
  });
  it("no pierde centavos al sumar líneas, descuento y envío", () =>
    expect(
      orderTotals([lineTotal(101n, 500n), lineTotal(101n, 500n)], 2n, 100n),
    ).toEqual({ subtotal: 102n, total: 200n }));
  it("bloquea descuentos excesivos y desbordamientos", () => {
    expect(() => orderTotals([100n], 101n, 0n)).toThrow();
    expect(() => cents("99999999999999999")).toThrow();
    expect(() => lineTotal(9000000000000n, 9000000000000n)).toThrow();
  });
  it("formatea enteros grandes sin conversión a Number", () =>
    expect(money(1234567890123n)).toBe("$12,345,678,901.23"));
});
describe("autorización por rol", () => {
  const roles: Role[] = ["OWNER", "ADMIN", "SALES", "FINANCE", "VIEWER"];
  it.each(roles)("%s puede consultar", (role) =>
    expect(can(role, "read")).toBe(true),
  );
  it("separa ventas, finanzas y configuración", () => {
    expect(can("SALES", "finance.write")).toBe(false);
    expect(can("FINANCE", "sales.write")).toBe(false);
    expect(can("VIEWER", "members.write")).toBe(false);
    expect(can("ADMIN", "company.write")).toBe(false);
    expect(can("OWNER", "company.write")).toBe(true);
  });
});
describe("fechas empresariales", () => {
  it("agrupa un día local usando límites UTC correctos", () => {
    const p = period("2026-10-24", "2026-10-24", "America/Chihuahua");
    expect(p.from.toISOString()).toBe("2026-10-24T06:00:00.000Z");
    expect(p.to.toISOString()).toBe("2026-10-25T06:00:00.000Z");
  });
  it("rechaza periodos invertidos, zonas y fechas inexistentes", () => {
    expect(validTimezone("invented/zone")).toBe(false);
    expect(() =>
      period("2026-10-25", "2026-10-24", "America/Chihuahua"),
    ).toThrow();
    expect(() =>
      localInstant("2026-02-30T10:00", "America/Chihuahua"),
    ).toThrow();
  });
});
it("valida los datos de pedido y descarta company_id del cliente", () => {
  const parsed = orderSchema.parse({
    company_id: "attacker",
    customer_id: "10000000-0000-4000-8000-000000000001",
    discount: "0",
    shipping: "0",
    items: [
      {
        product_id: "10000000-0000-4000-8000-000000000002",
        quantity: "0.750",
        price: "10.00",
      },
    ],
  });
  expect(parsed).not.toHaveProperty("company_id");
  expect(parsed.items[0].quantity).toBe(750n);
});

describe("entrega de pedidos", () => {
  const delivery = {
    version: "0",
    delivery_status: "PENDING",
    delivery_method: "HOME",
    delivery_address: "Calle 1",
    delivery_date: "2026-10-29",
  };
  it("requiere dirección para entrega a domicilio", () => {
    expect(
      deliverySchema.safeParse({ ...delivery, delivery_address: "  " }).success,
    ).toBe(false);
    expect(deliverySchema.safeParse(delivery).success).toBe(true);
  });
  it("admite puntos de entrega y rechaza fechas o estatus inválidos", () => {
    expect(
      deliverySchema.safeParse({
        ...delivery,
        delivery_method: "LA_42",
        delivery_address: "",
      }).success,
    ).toBe(true);
    expect(
      deliverySchema.safeParse({
        ...delivery,
        delivery_method: "VERTICE",
        delivery_date: "",
      }).success,
    ).toBe(true);
    expect(
      deliverySchema.safeParse({ ...delivery, delivery_date: "2026-02-30" })
        .success,
    ).toBe(false);
    expect(
      deliverySchema.safeParse({ ...delivery, delivery_status: "UNKNOWN" })
        .success,
    ).toBe(false);
  });
});
