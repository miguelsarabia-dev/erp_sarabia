import { describe, it, expect } from "vitest";
import {
  expenseConceptSchema,
  expenseItemsSchema,
  expenseLineTotal,
  expenseTotal,
} from "@/modules/expenses/domain";

describe("desglose de gastos", () => {
  it("calcula kilos fraccionarios, piezas y el total sin perder centavos", () => {
    const nuts = expenseLineTotal(28500n, 14250n, "kg");
    const boxes = expenseLineTotal(4000n, 6000n, "pieza");
    expect(nuts).toBe(406125n);
    expect(boxes).toBe(24000n);
    expect(expenseTotal([nuts, boxes])).toBe(430125n);
    expect(expenseLineTotal(1n, 1500n, "kg")).toBe(2n);
  });
  it("rechaza piezas fraccionarias, ceros, totales menores a un centavo y desbordamientos", () => {
    expect(() => expenseLineTotal(100n, 1500n, "pieza")).toThrow("enteras");
    expect(() => expenseLineTotal(0n, 1000n, "kg")).toThrow();
    expect(() => expenseLineTotal(100n, 0n, "kg")).toThrow();
    expect(() => expenseLineTotal(1n, 1n, "kg")).toThrow("$0.01");
    expect(() => expenseLineTotal(9000000000000n, 2000n, "kg")).toThrow();
    expect(() => expenseTotal([9000000000000n, 1n])).toThrow();
  });
  it("valida catálogo, precisión y límites de renglones", () => {
    expect(
      expenseConceptSchema.parse({
        name: " Azúcar ",
        category: "Materia prima",
        unit: "kg",
      }).name,
    ).toBe("Azúcar");
    expect(
      expenseConceptSchema.safeParse({
        name: "Azúcar",
        category: "Inventada",
        unit: "kg",
      }).success,
    ).toBe(false);
    expect(
      expenseConceptSchema.safeParse({
        name: "Azúcar",
        category: "Materia prima",
        unit: "tonelada",
      }).success,
    ).toBe(false);
    const line = {
      concept_id: "10000000-0000-4000-8000-000000000001",
      quantity: "1.123",
      price: "12.34",
    };
    expect(expenseItemsSchema.parse([line])[0]).toMatchObject({
      quantity: 1123n,
      price: 1234n,
    });
    expect(expenseItemsSchema.safeParse([]).success).toBe(false);
    expect(expenseItemsSchema.safeParse(Array(101).fill(line)).success).toBe(
      false,
    );
    expect(
      expenseItemsSchema.safeParse([{ ...line, quantity: "1.1234" }]).success,
    ).toBe(false);
    expect(
      expenseItemsSchema.safeParse([{ ...line, price: "1.234" }]).success,
    ).toBe(false);
  });
});
