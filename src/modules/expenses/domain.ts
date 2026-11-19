import { z } from "zod";
import { sellableUnitValues } from "@/modules/catalog/catalog";
import {
  id,
  positiveAmount,
  quantity,
  text,
  DomainError,
} from "@/shared/validation";
import { lineTotal, orderTotals } from "@/shared/money";
import { expenseCategories } from "./catalog";

export const expenseConceptSchema = z.object({
  name: text,
  category: z.enum(expenseCategories),
  unit: z.enum(sellableUnitValues),
});
export type ExpenseConceptOption = {
  id: string;
  name: string;
  category: string;
  unit: string;
};
export const expenseItemsSchema = z
  .array(
    z.object({
      concept_id: id,
      quantity,
      price: positiveAmount,
    }),
  )
  .min(1, "Agrega al menos un concepto.")
  .max(100);
export const initialExpenseConcepts = [
  { name: "Nuez natural mitades", category: "Materia prima", unit: "kg" },
  { name: "Nuez natural pedacería", category: "Materia prima", unit: "kg" },
  { name: "Azúcar", category: "Materia prima", unit: "kg" },
  { name: "Chocolate", category: "Materia prima", unit: "kg" },
  { name: "Cajas blancas para envíos", category: "Empaque", unit: "pieza" },
] as const;
export function fractionalExpenseUnit(unit: string) {
  return ["kg", "g", "l", "ml"].includes(unit);
}
export function expenseLineTotal(
  price: bigint,
  quantity: bigint,
  unit: string,
) {
  if (!fractionalExpenseUnit(unit) && quantity % 1000n !== 0n)
    throw new DomainError("Esta unidad requiere cantidades enteras.");
  if (price <= 0n) throw new DomainError("El precio debe ser mayor a cero.");
  const total = lineTotal(price, quantity);
  if (total <= 0n)
    throw new DomainError("El importe debe ser de al menos $0.01.");
  return total;
}
export function expenseTotal(lines: bigint[]) {
  return orderTotals(lines, 0n, 0n).total;
}
