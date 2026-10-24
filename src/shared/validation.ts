import { z } from "zod";
import { cents, milli } from "./money";
export const id = z.uuid();
export const text = z
  .string()
  .trim()
  .min(1, "Este campo es obligatorio.")
  .max(200);
export const optionalText = z.string().trim().max(2000).default("");
export const amount = z.string().transform((v, ctx) => {
  try {
    return cents(v);
  } catch (e) {
    ctx.addIssue({ code: "custom", message: (e as Error).message });
    return z.NEVER;
  }
});
export const quantity = z.string().transform((v, ctx) => {
  try {
    const n = milli(v);
    if (!n) throw new Error("La cantidad debe ser mayor a cero.");
    return n;
  } catch (e) {
    ctx.addIssue({ code: "custom", message: (e as Error).message });
    return z.NEVER;
  }
});
export const positiveAmount = amount.refine(
  (v) => v > 0n,
  "El importe debe ser mayor a cero.",
);
export const role = z.enum(["OWNER", "ADMIN", "SALES", "FINANCE", "VIEWER"]);
export class DomainError extends Error {}
export function must<T>(
  value: T | null | undefined,
  message = "Registro no encontrado.",
): T {
  if (!value) throw new DomainError(message);
  return value;
}
