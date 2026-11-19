import "server-only";
import { z } from "zod";
import {
  companyTransaction,
  audit,
  type Tx,
  type CompanyContext,
} from "@/shared/db/context";
import { id, positiveAmount, text, must } from "@/shared/validation";
import { requireAccount } from "@/modules/accounts/service";
import { usesSimpleFinance, type FundFilter } from "@/modules/funds/locations";
import {
  fundLocationInput,
  fundLocationWhere,
  historicalFundLocations,
  movementFundLocation,
} from "@/modules/funds/service";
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
    fund_location: value.fund_location,
    active: value.active,
  };
}
export const expenseSchema = z.object({
  id: id.optional(),
  fund_location: fundLocationInput,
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
  return companyTransaction(actor, slug, "cash.write", (tx, ctx) =>
    saveExpenseInTransaction(tx, ctx, input),
  );
}
export async function saveExpenseInTransaction(
  tx: Tx,
  ctx: CompanyContext,
  input: unknown,
) {
  const actor = ctx.actorId;
  const {
    id: recordId,
    amount,
    spent_at,
    fund_location,
    account_id,
    payment_type,
    ...data
  } = expenseSchema.parse(input);
  const before = recordId
    ? must(await tx.expense.findFirst({ where: { id: recordId } }))
    : null;
  if (
    before &&
    (await tx.laborPayment.findFirst({ where: { expense_id: before.id } }))
  )
    throw new DomainError(
      "Este gasto pertenece a un corte de mano de obra. Anula el corte desde Mano de obra para corregirlo.",
    );
  if (!isCatalogValue(data.category, expenseCategories, before?.category))
    throw new DomainError("Selecciona una categoría del catálogo.");
  if (
    !isCatalogValue(data.responsible, expenseResponsibles, before?.responsible)
  )
    throw new DomainError("Selecciona un responsable del catálogo.");
  const fields = {
    ...data,
    amount_cents: amount,
    spent_at: localInstant(spent_at, ctx.timezone),
    account_id,
    payment_type,
    fund_location,
  };
  if (usesSimpleFinance(ctx.slug)) {
    if (!fund_location && (!before || before.fund_location))
      throw new DomainError("Selecciona el origen del dinero.");
    fields.account_id = before?.account_id ?? null;
    fields.payment_type = before?.payment_type ?? null;
  } else {
    if (fund_location)
      throw new DomainError("Selecciona una cuenta de origen.");
    if (!account_id && (!before || before.account_id))
      throw new DomainError("Selecciona de dónde salió el dinero.");
    if (account_id) {
      const account = await requireAccount(
        tx,
        ctx.companyId,
        account_id,
        false,
        before?.account_id,
      );
      fields.payment_type =
        account.type === "CASH"
          ? "Efectivo"
          : account.type === "CREDIT"
            ? "Tarjeta de crédito"
            : "Tarjeta de débito";
    }
    if (!fields.payment_type && (!before || before.payment_type))
      throw new DomainError("Selecciona un tipo de pago.");
    if (
      fields.payment_type &&
      !isCatalogValue(
        fields.payment_type,
        expensePaymentTypes,
        before?.payment_type ?? undefined,
      )
    )
      throw new DomainError("Selecciona un tipo de pago del catálogo.");
  }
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
}
export function listExpenses(
  actor: string,
  slug: string,
  page = 1,
  user = "",
  fund: FundFilter = "",
) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const history = await historicalFundLocations(tx, ctx);
    const expenses = await tx.expense.findMany({
      where: {
        ...(user ? { created_by: user } : {}),
        ...fundLocationWhere(usesSimpleFinance(ctx.slug) ? fund : "", history),
      },
      include: { account: true, labor_payment: true },
      orderBy: [{ spent_at: "desc" }, { id: "desc" }],
      take: 200,
      skip: (page - 1) * 200,
    });
    return expenses.map((expense) => ({
      ...expense,
      origin: movementFundLocation(expense, history),
    }));
  });
}
