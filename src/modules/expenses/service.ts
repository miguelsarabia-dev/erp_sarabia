import "server-only";
import { z } from "zod";
import { companyTransaction, audit } from "@/shared/db/context";
import { id, positiveAmount, text, must } from "@/shared/validation";
import { localInstant } from "@/shared/dates";
import type { Expense } from "@/generated/prisma/client";
function snapshot(value: Expense) {
  return {
    concept: value.concept,
    category: value.category,
    amount_cents: value.amount_cents.toString(),
    spent_at: value.spent_at.toISOString(),
    responsible: value.responsible,
    active: value.active,
  };
}
export const expenseSchema = z.object({
  id: id.optional(),
  concept: text,
  category: text,
  amount: positiveAmount,
  spent_at: text,
  responsible: text,
  active: z.boolean().default(true),
});
export function saveExpense(actor: string, slug: string, input: unknown) {
  const {
    id: recordId,
    amount,
    spent_at,
    ...data
  } = expenseSchema.parse(input);
  return companyTransaction(actor, slug, "finance.write", async (tx, ctx) => {
    const before = recordId
      ? must(await tx.expense.findFirst({ where: { id: recordId } }))
      : null;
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
export function listExpenses(actor: string, slug: string, page = 1) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.expense.findMany({
      orderBy: { spent_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
