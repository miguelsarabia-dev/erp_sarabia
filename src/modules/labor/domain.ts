import { z } from "zod";
import {
  id,
  text,
  quantity,
  positiveAmount,
  optionalText,
  DomainError,
} from "@/shared/validation";
import { lineTotal } from "@/shared/money";

export const laborProducts = ["Nuez garapiñada", "Nuez con chocolate"] as const;
export const defaultLaborRate = "40.00";
export const workDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Selecciona una fecha válida.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }, "Selecciona una fecha válida.");
export const employeeSchema = z.object({
  id: id.optional(),
  name: text,
  active: z.boolean().default(true),
});
export const laborEntrySchema = z.object({
  id: id.optional(),
  employee_id: id,
  worked_on: workDate,
  product: z.enum(laborProducts),
  kilos: quantity,
  rate: positiveAmount,
  notes: optionalText,
  active: z.boolean().default(true),
});
export function laborTotal(rate: bigint, kilos: bigint) {
  const total = lineTotal(rate, kilos);
  if (total <= 0n)
    throw new DomainError("El total debe ser de al menos $0.01.");
  return total;
}
export function dateValue(value: string) {
  return new Date(`${workDate.parse(value)}T00:00:00Z`);
}
export function dateKey(value: Date) {
  return value.toISOString().slice(0, 10);
}
export function weekRange(value: string) {
  const start = dateValue(value);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return { start: dateKey(start), end: dateKey(end) };
}
export function laborRange(start: string, end: string) {
  const from = dateValue(start),
    to = dateValue(end);
  if (from > to)
    throw new DomainError(
      "La fecha inicial debe ser anterior o igual a la final.",
    );
  return { gte: from, lte: to };
}
export type LaborRow = {
  employee_id: string;
  worked_on: Date;
  product: string;
  quantity_milli: bigint;
  total_cents: bigint;
  active: boolean;
  payment_id: string | null;
};
export function laborSummary(rows: LaborRow[]) {
  return rows
    .filter((row) => row.active)
    .reduce(
      (summary, row) => ({
        kilos: summary.kilos + row.quantity_milli,
        total: summary.total + row.total_cents,
        paid: summary.paid + (row.payment_id ? row.total_cents : 0n),
        pending: summary.pending + (row.payment_id ? 0n : row.total_cents),
      }),
      { kilos: 0n, total: 0n, paid: 0n, pending: 0n },
    );
}
export function laborGroups(rows: LaborRow[], by: "day" | "week" | "product") {
  const groups = new Map<string, LaborRow[]>();
  for (const row of rows.filter((row) => row.active)) {
    const key =
      by === "product"
        ? row.product
        : by === "day"
          ? dateKey(row.worked_on)
          : weekRange(dateKey(row.worked_on)).start;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => ({ key, ...laborSummary(group) }));
}
