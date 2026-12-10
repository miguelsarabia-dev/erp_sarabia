import { z } from "zod";
import type { FundLocation } from "@/generated/prisma/client";
import { fundLocations } from "@/modules/funds/locations";

const reportDate = z.iso
  .date()
  .refine(
    (value) => value >= "1900-01-01" && value <= "9998-12-31",
    "Selecciona una fecha entre 1900 y 9998.",
  );
export const moneyOwners = {
  all: "General",
  owner: "Miguel",
  laura: "Laura",
  custody: "Custodia de distribuidor",
  unclassified: "Sin clasificar",
} as const;
export type MoneyOwner = Exclude<keyof typeof moneyOwners, "all">;
export type OwnerFilter = keyof typeof moneyOwners;
export function selectedOwner(value?: string): OwnerFilter {
  return value && Object.hasOwn(moneyOwners, value)
    ? (value as OwnerFilter)
    : "all";
}
export function fundOwner(location: FundLocation | null): MoneyOwner {
  if (location === "OWNER_BANK" || location === "OWNER_CASH") return "owner";
  if (location === "LAURA_BANK" || location === "LAURA_CASH") return "laura";
  if (location === "DISTRIBUTOR_CUSTODY") return "custody";
  return "unclassified";
}
function shift(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function reportWeek(value: string) {
  reportDate.parse(value);
  const date = new Date(`${value}T12:00:00Z`);
  const start = shift(value, -((date.getUTCDay() + 6) % 7));
  return {
    start,
    end: shift(start, 6),
    previous: shift(start, -7),
    next: shift(start, 7),
    days: Array.from({ length: 7 }, (_, index) => shift(start, index)),
  };
}
export function validReportDate(value?: string) {
  return reportDate.safeParse(value).success;
}
export type ReportMovement = {
  kind: "sale" | "expense";
  amount: bigint;
  day: string;
  location: FundLocation | null;
  category: string;
  categoryParts?: { category: string; amount: bigint }[];
};
export type CutTotals = {
  sales: bigint;
  expenses: bigint;
  profit: bigint;
  salesCount: number;
  expensesCount: number;
};
export function cutTotals(movements: readonly ReportMovement[]): CutTotals {
  const result = {
    sales: 0n,
    expenses: 0n,
    profit: 0n,
    salesCount: 0,
    expensesCount: 0,
  };
  for (const movement of movements) {
    if (movement.kind === "sale") {
      result.sales += movement.amount;
      result.salesCount++;
    } else {
      result.expenses += movement.amount;
      result.expensesCount++;
    }
  }
  result.profit = result.sales - result.expenses;
  return result;
}
export function weeklyCut(
  movements: readonly ReportMovement[],
  days: readonly string[],
  owner: OwnerFilter = "all",
) {
  const daySet = new Set(days);
  const visible = movements.filter(
    (movement) =>
      daySet.has(movement.day) &&
      (owner === "all" || fundOwner(movement.location) === owner),
  );
  const owners = (
    Object.keys(moneyOwners).filter((key) => key !== "all") as MoneyOwner[]
  )
    .filter((key) => owner === "all" || key === owner)
    .map((key) => ({
      key,
      label: moneyOwners[key],
      ...cutTotals(
        visible.filter((movement) => fundOwner(movement.location) === key),
      ),
    }));
  const locations = [...(Object.keys(fundLocations) as FundLocation[]), null]
    .filter((location) => owner === "all" || fundOwner(location) === owner)
    .map((location) => ({
      key: location ?? "unclassified",
      label: location ? fundLocations[location] : "Sin clasificar",
      ...cutTotals(
        visible.filter((movement) => movement.location === location),
      ),
    }));
  // Allocate category amounts without turning a multi-line purchase into multiple expenses.
  const categoryMovements = visible
    .filter((movement) => movement.kind === "expense")
    .flatMap((movement) => {
      const amounts = new Map<string, bigint>();
      for (const part of movement.categoryParts ?? [
        { category: movement.category, amount: movement.amount },
      ])
        amounts.set(
          part.category,
          (amounts.get(part.category) ?? 0n) + part.amount,
        );
      return [...amounts].map(([category, amount]) => ({
        ...movement,
        category,
        amount,
      }));
    });
  const categories = [
    ...new Set(categoryMovements.map((movement) => movement.category)),
  ]
    .sort((a, b) => a.localeCompare(b, "es"))
    .map((category) => ({
      key: category,
      label: category,
      ...cutTotals(
        categoryMovements.filter((movement) => movement.category === category),
      ),
    }));
  return {
    total: cutTotals(visible),
    owners,
    locations,
    categories,
    days: days.map((day) => ({
      key: day,
      label: day,
      ...cutTotals(visible.filter((movement) => movement.day === day)),
    })),
  };
}
