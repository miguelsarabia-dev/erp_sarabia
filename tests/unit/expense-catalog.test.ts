import { describe, expect, it } from "vitest";
import {
  expenseCategories,
  expensePaymentTypes,
  expenseResponsibles,
  isCatalogValue,
} from "@/modules/expenses/catalog";

describe("catálogos de gastos", () => {
  it("limita los nuevos valores a las opciones del catálogo", () => {
    expect(expensePaymentTypes).toEqual([
      "Efectivo",
      "Tarjeta de crédito",
      "Tarjeta de débito",
      "Transferencia",
    ]);
    expect(isCatalogValue("Tarjeta", expensePaymentTypes)).toBe(false);
    expect(isCatalogValue("Tarjeta", expensePaymentTypes, "Tarjeta")).toBe(
      true,
    );
    expect(isCatalogValue("Laura", expenseResponsibles)).toBe(true);
    expect(isCatalogValue("Otra persona", expenseResponsibles)).toBe(false);
    expect(isCatalogValue("Materia prima", expenseCategories)).toBe(true);
    expect(isCatalogValue("Categoría inventada", expenseCategories)).toBe(
      false,
    );
  });

  it("permite conservar un valor histórico solamente en su propio registro", () => {
    expect(isCatalogValue("Antiguo", expenseCategories, "Antiguo")).toBe(true);
    expect(isCatalogValue("Otro", expenseCategories, "Antiguo")).toBe(false);
  });
});
