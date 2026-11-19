import { describe, it, expect } from "vitest";
import {
  reportWeek,
  validReportDate,
  selectedOwner,
  weeklyCut,
  type ReportMovement,
} from "@/modules/reports/domain";

describe("corte semanal por titular del dinero", () => {
  it("resuelve lunes a domingo, cruces de año y fechas inválidas", () => {
    const week = reportWeek("2027-01-01");
    expect(week.start).toBe("2026-12-28");
    expect(week.end).toBe("2027-01-03");
    expect(week.previous).toBe("2026-12-21");
    expect(week.next).toBe("2027-01-04");
    expect(week.days).toHaveLength(7);
    expect(validReportDate("2026-02-30")).toBe(false);
    expect(validReportDate("2028-02-29")).toBe(true);
    expect(() => reportWeek("not-a-date")).toThrow();
    expect(selectedOwner("inventado")).toBe("all");
  });
  const days = reportWeek("2026-11-18").days;
  const movements: ReportMovement[] = [
    {
      kind: "sale",
      amount: 10001n,
      day: days[0],
      location: "OWNER_BANK",
      category: "Ventas",
    },
    {
      kind: "sale",
      amount: 20000n,
      day: days[1],
      location: "LAURA_CASH",
      category: "Ventas",
    },
    {
      kind: "expense",
      amount: 5000n,
      day: days[2],
      location: "OWNER_CASH",
      category: "Mano de obra",
    },
    {
      kind: "expense",
      amount: 21000n,
      day: days[3],
      location: "LAURA_BANK",
      category: "Materia prima",
    },
    {
      kind: "expense",
      amount: 100n,
      day: days[6],
      location: null,
      category: "Histórico",
    },
    {
      kind: "sale",
      amount: 999999n,
      day: "2026-11-23",
      location: "OWNER_BANK",
      category: "Fuera del corte",
    },
  ];
  it("conserva centavos y concilia el general con titulares, medios y días, incluyendo sin clasificar", () => {
    const cut = weeklyCut(movements, days);
    expect(cut.total).toEqual({
      sales: 30001n,
      expenses: 26100n,
      profit: 3901n,
      salesCount: 2,
      expensesCount: 3,
    });
    for (const rows of [cut.owners, cut.locations, cut.days]) {
      expect(rows.reduce((sum, row) => sum + row.sales, 0n)).toBe(
        cut.total.sales,
      );
      expect(rows.reduce((sum, row) => sum + row.expenses, 0n)).toBe(
        cut.total.expenses,
      );
      expect(rows.reduce((sum, row) => sum + row.profit, 0n)).toBe(
        cut.total.profit,
      );
    }
    expect(cut.owners.find((row) => row.key === "unclassified")?.expenses).toBe(
      100n,
    );
    expect(cut.categories.reduce((sum, row) => sum + row.expenses, 0n)).toBe(
      cut.total.expenses,
    );
    expect(
      cut.categories.find((row) => row.key === "Mano de obra")?.expenses,
    ).toBe(5000n);
  });
  it("filtra Miguel y Laura por origen/destino y conserva las pérdidas", () => {
    const owner = weeklyCut(movements, days, "owner");
    expect(owner.total.profit).toBe(5001n);
    expect(owner.locations.map((row) => row.key)).toEqual([
      "OWNER_BANK",
      "OWNER_CASH",
    ]);
    const laura = weeklyCut(movements, days, "laura");
    expect(laura.total.profit).toBe(-1000n);
    expect(laura.categories).toHaveLength(1);
    expect(weeklyCut(movements, days, "unclassified").total.profit).toBe(-100n);
  });
  it("muestra ceros y los siete días cuando no hay movimientos", () => {
    const cut = weeklyCut([], days);
    expect(cut.total.profit).toBe(0n);
    expect(cut.days).toHaveLength(7);
    expect(cut.categories).toHaveLength(0);
  });
});

describe("gastos con varias categorías", () => {
  it("reparte los importes por categoría y cuenta una sola compra", () => {
    const week = reportWeek("2026-11-18");
    const cut = weeklyCut(
      [
        {
          kind: "expense",
          amount: 430125n,
          day: week.start,
          location: "OWNER_BANK",
          category: "Varias categorías",
          categoryParts: [
            { category: "Materia prima", amount: 400000n },
            { category: "Materia prima", amount: 6125n },
            { category: "Empaque", amount: 24000n },
          ],
        },
      ],
      week.days,
    );
    expect(cut.total).toMatchObject({ expenses: 430125n, expensesCount: 1 });
    expect(cut.owners.find((row) => row.key === "owner")).toMatchObject({
      expenses: 430125n,
      expensesCount: 1,
    });
    expect(cut.categories).toMatchObject([
      { key: "Empaque", expenses: 24000n, expensesCount: 1 },
      { key: "Materia prima", expenses: 406125n, expensesCount: 1 },
    ]);
    expect(cut.categories.reduce((sum, row) => sum + row.expenses, 0n)).toBe(
      cut.total.expenses,
    );
  });
});
