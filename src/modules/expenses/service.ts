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
import { decimal } from "@/shared/money";
import { expenseItemsSchema, expenseLineTotal, expenseTotal } from "./domain";
import { localInstant, localInput } from "@/shared/dates";
import {
  expenseCategories,
  expensePaymentTypes,
  expenseResponsibles,
  isCatalogValue,
} from "./catalog";
import { DomainError } from "@/shared/validation";
import type { Expense, ExpenseItem } from "@/generated/prisma/client";
function snapshot(value: Expense & { items: ExpenseItem[] }) {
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
    supplier_id: value.supplier_id,
    paid: value.paid,
    paid_at: value.paid_at?.toISOString() ?? null,
    due_date: value.due_date?.toISOString().slice(0, 10) ?? null,
    itemized: value.itemized,
    items: value.items.map((item) => ({
      concept_id: item.concept_id,
      concept_name: item.concept_name,
      category: item.category,
      unit: item.unit,
      quantity_milli: item.quantity_milli.toString(),
      price_cents: item.price_cents.toString(),
      total_cents: item.total_cents.toString(),
    })),
  };
}
export const expenseSchema = z.object({
  id: id.optional(),
  fund_location: fundLocationInput,
  account_id: z
    .union([id, z.literal("")])
    .optional()
    .transform((value) => value || null),
  supplier_id: z.union([id, z.literal("")]).optional(),
  paid: z.boolean().optional(),
  paid_at: z.string().optional(),
  due_date: z.union([z.iso.date(), z.literal("")]).optional(),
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
// Entry point for the UI: new manual expenses always require catalog items.
export function saveExpenseEntry(actor: string, slug: string, input: unknown) {
  const data = z
    .object({ id: id.optional(), items: z.unknown().optional() })
    .parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    if (data.items === undefined) {
      if (!data.id)
        throw new DomainError("Agrega al menos un concepto del catálogo.");
      return saveExpenseInTransaction(tx, ctx, input);
    }
    const lines = expenseItemsSchema.parse(data.items);
    const concepts = await tx.expenseConcept.findMany({
      where: { id: { in: lines.map((line) => line.concept_id) } },
    });
    const items = lines.map((line, position) => {
      const concept = must(
        concepts.find((c) => c.id === line.concept_id),
        "Selecciona un concepto de esta empresa.",
      );
      return {
        company_id: ctx.companyId,
        concept_id: concept.id,
        position,
        concept_name: concept.name,
        category: concept.category,
        unit: concept.unit,
        quantity_milli: line.quantity,
        price_cents: line.price,
        total_cents: expenseLineTotal(line.price, line.quantity, concept.unit),
      };
    });
    const names = [...new Set(items.map((item) => item.concept_name))];
    const category = items.every((item) => item.category === items[0].category)
      ? items[0].category
      : "Varias categorías";
    return writeExpense(
      tx,
      ctx,
      {
        ...(input as Record<string, unknown>),
        concept: names.join(", ").slice(0, 200),
        category,
        amount: decimal(expenseTotal(items.map((item) => item.total_cents))),
      },
      items,
    );
  });
}
type ItemData = Omit<ExpenseItem, "id" | "expense_id">;
export async function saveExpenseInTransaction(
  tx: Tx,
  ctx: CompanyContext,
  input: unknown,
) {
  return writeExpense(tx, ctx, input);
}
async function writeExpense(
  tx: Tx,
  ctx: CompanyContext,
  input: unknown,
  items?: ItemData[],
) {
  const actor = ctx.actorId;
  const {
    id: recordId,
    amount,
    spent_at,
    fund_location,
    account_id,
    payment_type,
    supplier_id,
    paid: paidInput,
    paid_at,
    due_date,
    ...data
  } = expenseSchema.parse(input);
  if (recordId)
    await tx.$queryRaw`SELECT id FROM expense WHERE id=${recordId}::uuid AND company_id=${ctx.companyId}::uuid FOR UPDATE`;
  const before = recordId
    ? must(
        await tx.expense.findFirst({
          where: { id: recordId },
          include: { items: { orderBy: { position: "asc" } } },
        }),
      )
    : null;
  if (
    before &&
    (await tx.laborPayment.findFirst({ where: { expense_id: before.id } }))
  )
    throw new DomainError(
      "Este gasto pertenece a un corte de mano de obra. Anula el corte desde Mano de obra para corregirlo.",
    );
  if (before && before.itemized !== (items !== undefined))
    throw new DomainError(
      "Conserva el formato original del gasto al corregirlo.",
    );
  if (
    !items &&
    !isCatalogValue(data.category, expenseCategories, before?.category)
  )
    throw new DomainError("Selecciona una categoría del catálogo.");
  if (
    !isCatalogValue(data.responsible, expenseResponsibles, before?.responsible)
  )
    throw new DomainError("Selecciona un responsable del catálogo.");
  const paid = paidInput ?? before?.paid ?? true;
  const supplierId =
    supplier_id === undefined
      ? (before?.supplier_id ?? null)
      : supplier_id || null;
  if (supplierId) {
    const supplier = must(
      await tx.supplier.findFirst({
        where: { id: supplierId, company_id: ctx.companyId },
      }),
      "Selecciona un proveedor de esta empresa.",
    );
    if (!supplier.active && supplier.id !== before?.supplier_id)
      throw new DomainError("Selecciona un proveedor activo.");
  }
  if (!paid && !supplierId)
    throw new DomainError(
      "Selecciona un proveedor para registrar una cuenta por pagar.",
    );
  const spentAt = localInstant(spent_at, ctx.timezone);
  const paidAt = paid
    ? paid_at
      ? localInstant(paid_at, ctx.timezone)
      : paid_at === ""
        ? spentAt
        : (before?.paid_at ?? spentAt)
    : null;
  if (paidAt && paidAt < spentAt)
    throw new DomainError("La fecha de pago no puede ser anterior al gasto.");
  const fields = {
    ...data,
    amount_cents: amount,
    spent_at: spentAt,
    supplier_id: supplierId,
    paid,
    paid_at: paidAt,
    due_date:
      due_date === undefined
        ? (before?.due_date ?? null)
        : due_date
          ? new Date(`${due_date}T00:00:00Z`)
          : null,
    account_id,
    payment_type,
    fund_location,
  };
  if (!paid) {
    fields.account_id = null;
    fields.payment_type = null;
    fields.fund_location = null;
  } else if (usesSimpleFinance(ctx.slug)) {
    if (!fund_location && (!before || !before.paid || before.fund_location))
      throw new DomainError("Selecciona el origen del dinero.");
    fields.account_id = before?.account_id ?? null;
    fields.payment_type = before?.payment_type ?? null;
  } else {
    if (fund_location)
      throw new DomainError("Selecciona una cuenta de origen.");
    if (!account_id && (!before || !before.paid || before.account_id))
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
        data: {
          ...fields,
          itemized: items !== undefined,
          company_id: ctx.companyId,
          created_by: actor,
        },
      });
  if (items) {
    await tx.expenseItem.deleteMany({ where: { expense_id: record.id } });
    await tx.expenseItem.createMany({
      data: items.map((item) => ({ ...item, expense_id: record.id })),
    });
  }
  const afterItems = items
    ? await tx.expenseItem.findMany({
        where: { expense_id: record.id },
        orderBy: { position: "asc" },
      })
    : [];
  await audit(
    tx,
    ctx,
    recordId ? "expense.updated" : "expense.created",
    record.id,
    {
      before: before ? snapshot(before) : null,
      after: snapshot({ ...record, items: afterItems }),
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
  supplier = "",
  status = "",
) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const history = await historicalFundLocations(tx, ctx);
    const expenses = await tx.expense.findMany({
      where: {
        ...(user ? { created_by: user } : {}),
        ...(supplier ? { supplier_id: id.parse(supplier) } : {}),
        ...(status === "pending"
          ? { paid: false, active: true }
          : status === "paid"
            ? { paid: true }
            : {}),
        ...fundLocationWhere(usesSimpleFinance(ctx.slug) ? fund : "", history),
      },
      include: {
        account: true,
        supplier: true,
        labor_payment: true,
        items: { orderBy: { position: "asc" } },
      },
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

// Totals include all visible pending invoices, independently of list pagination.
export function payableOverview(
  actor: string,
  slug: string,
  supplier = "",
  user = "",
) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const rows = await tx.expense.findMany({
      where: {
        active: true,
        paid: false,
        ...(supplier ? { supplier_id: id.parse(supplier) } : {}),
        ...(user ? { created_by: user } : {}),
      },
      include: { supplier: true },
      orderBy: [
        { due_date: { sort: "asc", nulls: "last" } },
        { spent_at: "asc" },
        { id: "asc" },
      ],
    });
    return {
      ctx,
      rows,
      total: rows.reduce((sum, row) => sum + row.amount_cents, 0n),
    };
  });
}

export function settleExpense(actor: string, slug: string, input: unknown) {
  const data = z
    .object({
      id,
      paid_at: text,
      account_id: z.union([id, z.literal("")]).optional(),
      fund_location: fundLocationInput,
    })
    .parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    await tx.$queryRaw`SELECT id FROM expense WHERE id=${data.id}::uuid AND company_id=${ctx.companyId}::uuid FOR UPDATE`;
    const expense = must(
      await tx.expense.findFirst({
        where: { id: data.id },
        include: { items: { orderBy: { position: "asc" } } },
      }),
    );
    if (expense.paid)
      throw new DomainError(
        "Este gasto ya está pagado. Revisa su historial antes de corregirlo.",
      );
    if (!expense.active)
      throw new DomainError("No se puede pagar un gasto inactivo.");
    const record = await writeExpense(
      tx,
      ctx,
      {
        ...data,
        fund_location: data.fund_location ?? "",
        paid: true,
        supplier_id: expense.supplier_id ?? "",
        concept: expense.concept,
        category: expense.category,
        amount: decimal(expense.amount_cents),
        spent_at: localInput(expense.spent_at, ctx.timezone),
        responsible: expense.responsible,
        active: expense.active,
        due_date: expense.due_date?.toISOString().slice(0, 10) ?? "",
      },
      expense.itemized
        ? expense.items.map((item) => ({
            company_id: item.company_id,
            concept_id: item.concept_id,
            position: item.position,
            concept_name: item.concept_name,
            category: item.category,
            unit: item.unit,
            quantity_milli: item.quantity_milli,
            price_cents: item.price_cents,
            total_cents: item.total_cents,
          }))
        : undefined,
    );
    await audit(tx, ctx, "expense.paid", record.id, {
      amount_cents: record.amount_cents.toString(),
      supplier_id: record.supplier_id,
      paid_at: record.paid_at!.toISOString(),
    });
    return record;
  });
}
