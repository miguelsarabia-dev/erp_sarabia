import { describe, expect, it } from "vitest";
import { sellableUnitValues, skuPrefix } from "@/modules/catalog/catalog";

describe("catálogo de productos", () => {
  it("normaliza el nombre para formar el prefijo del SKU", () => {
    expect(skuPrefix("  Nuez Mitades / 1 kg  ")).toBe("NUEZ-MITADES-1-KG");
    expect(skuPrefix("Café y piñón")).toBe("CAFE-Y-PINON");
    expect(skuPrefix("!!!")).toBe("PRODUCTO");
  });

  it("contiene unidades vendibles sin valores duplicados", () => {
    expect(sellableUnitValues).toContain("kg");
    expect(new Set(sellableUnitValues).size).toBe(sellableUnitValues.length);
  });
});
