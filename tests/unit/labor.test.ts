import { describe, it, expect } from "vitest";
import { cents, milli } from "@/shared/money";
import {
  laborEntrySchema,
  laborTotal,
  laborSummary,
  laborGroups,
  weekRange,
  workDate,
  laborRange,
} from "@/modules/labor/domain";

describe("mano de obra por kilo", () => {
  it("calcula cinco kilos a cuarenta pesos y redondea fracciones a centavos", () => {
    expect(laborTotal(cents("40"), milli("5"))).toBe(20000n);
    expect(laborTotal(cents("40"), milli("0.125"))).toBe(500n);
    expect(laborTotal(cents("40.15"), milli("1.125"))).toBe(4517n);
    expect(() => laborTotal(1n, 1n)).toThrow("$0.01");
  });
  it("valida kilos, tarifa y productos sin aceptar totales del cliente", () => {
    const input = {
      employee_id: "20000000-0000-4000-8000-000000000001",
      worked_on: "2026-11-18",
      product: "Nuez garapiñada",
      kilos: "5",
      rate: "40",
      total_cents: "1",
    };
    expect(laborEntrySchema.parse(input)).not.toHaveProperty("total_cents");
    for (const invalid of [
      { kilos: "0" },
      { kilos: "-1" },
      { kilos: "1.0001" },
      { rate: "0" },
      { rate: "NaN" },
      { product: "Otro" },
    ])
      expect(laborEntrySchema.safeParse({ ...input, ...invalid }).success).toBe(
        false,
      );
  });
  it("agrupa semanas de lunes a domingo incluso entre años y rechaza fechas imposibles", () => {
    expect(weekRange("2027-01-01")).toEqual({
      start: "2026-12-28",
      end: "2027-01-03",
    });
    expect(weekRange("2026-11-22")).toEqual({
      start: "2026-11-16",
      end: "2026-11-22",
    });
    expect(workDate.safeParse("2026-02-30").success).toBe(false);
    expect(() => laborRange("2026-11-19", "2026-11-18")).toThrow();
  });
  it("suma ambos productos, separa pagos y pendientes y excluye trabajos inactivos", () => {
    const base = {
      employee_id: "employee",
      product: "Nuez garapiñada",
      worked_on: new Date("2026-11-18T00:00:00Z"),
      quantity_milli: 5000n,
      total_cents: 20000n,
      active: true,
      payment_id: null,
    };
    const rows = [
      base,
      {
        ...base,
        product: "Nuez con chocolate",
        quantity_milli: 1250n,
        total_cents: 5000n,
        payment_id: "paid",
      },
      { ...base, active: false },
    ];
    expect(laborSummary(rows)).toEqual({
      kilos: 6250n,
      total: 25000n,
      paid: 5000n,
      pending: 20000n,
    });
    expect(laborGroups(rows, "day")).toEqual([
      { key: "2026-11-18", ...laborSummary(rows) },
    ]);
    expect(laborGroups(rows, "week")[0].key).toBe("2026-11-16");
    expect(laborGroups(rows, "product")).toHaveLength(2);
  });
});
