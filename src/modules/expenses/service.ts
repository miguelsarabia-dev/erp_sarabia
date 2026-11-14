import "server-only";
import { z } from "zod";
import { companyTransaction, audit } from "@/shared/db/context";
import { id, positiveAmount, text, must } from "@/shared/validation";
import { requireAccount } from "@/modules/accounts/service";
import { localInstant } from "@/shared/dates";
import {
  expenseCategories,
  expensePaymentTypes,
  expenseResponsibles,
  isCatalogValue,
} from "./catalog";
import { DomainError } from "@/shared/validation";
import type { Expense } from "@/generated/prisma/client";
function snapshot(value: Expense) {
  return {
    concept: value.concept,
    category: value.category,
    amount_cents: value.amount_cents.toString(),
    spent_at: value.spent_at.toISOString(),
    responsible: value.responsible,
    payment_type: value.payment_type,
    account_id: value.account_id,
    active: value.active,
  };
}
export const expenseSchema = z.object({
  id: id.optional(),
  account_id: z
    .union([id, z.literal("")])
    .optional()
    .transform((value) => value || null),
  concept: text,
  category: text,
  amount: positiveAmount,
  spent_at: text,
  responsible: text,
  payment_type: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => value || null),
  active: z.boolean().default(true),
});
export function saveExpense(actor: string, slug: string, input: unknown) {
  const {
    id: recordId,
    amount,
    spent_at,
    ...data
  } = expenseSchema.parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const before = recordId
      ? must(await tx.expense.findFirst({ where: { id: recordId } }))
      : null;
    if (!isCatalogValue(data.category, expenseCategories, before?.category))
      throw new DomainError("Selecciona una categoría del catálogo.");
    if (
      !isCatalogValue(
        data.responsible,
        expenseResponsibles,
        before?.responsible,
      )
    )
      throw new DomainError("Selecciona un responsable del catálogo.");
    if (!data.account_id && (!before || before.account_id))
      throw new DomainError("Selecciona de dónde salió el dinero.");
    if (data.account_id) {
      const account = await requireAccount(
        tx,
        ctx.companyId,
        data.account_id,
        false,
        before?.account_id,
      );
      data.payment_type =
        account.type === "CASH"
          ? "Efectivo"
          : account.type === "CREDIT"
            ? "Tarjeta de crédito"
            : "Tarjeta de débito";
    }
    if (!data.payment_type && (!before || before.payment_type))
      throw new DomainError("Selecciona un tipo de pago.");
    if (
      data.payment_type &&
      !isCatalogValue(
        data.payment_type,
        expensePaymentTypes,
        before?.payment_type ?? undefined,
      )
    )
      throw new DomainError("Selecciona un tipo de pago del catálogo.");
    const fields = {
      ...data,
      amount_cents: amount,
      spent_at: localInstant(spent_at, ctx.timezone),
    };
    const record = recordId
      ? await tx.expense.update({
          where: { company_id_id: { company_id: ctx.companyId, id: recordId } },
          data: fields,
        })
      : await tx.expense.create({
          data: { ...fields, company_id: ctx.companyId, created_by: actor },
        });
    await audit(
      tx,
      ctx,
      recordId ? "expense.updated" : "expense.created",
      record.id,
      {
        before: before ? snapshot(before) : null,
        after: snapshot(record),
      },
    );
    return record;
  });
}
export function listExpenses(actor: string, slug: string, page = 1, user = "") {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.expense.findMany({
      where: user ? { created_by: user } : {},
      include: { account: true },
      orderBy: { spent_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
