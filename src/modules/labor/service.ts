import "server-only";
import { z } from "zod";
import { companyTransaction, audit, type Tx } from "@/shared/db/context";
import {
  id,
  text,
  positiveAmount,
  must,
  DomainError,
} from "@/shared/validation";
import { decimal } from "@/shared/money";
import { localInstant } from "@/shared/dates";
import {
  expenseSchema,
  saveExpenseInTransaction,
} from "@/modules/expenses/service";
import {
  employeeSchema,
  laborEntrySchema,
  dateValue,
  laborRange,
  laborTotal,
  laborSummary,
  workDate,
} from "./domain";

async function lockEmployee(tx: Tx, companyId: string, employeeId: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM employee WHERE company_id = ${companyId}::uuid AND id = ${employeeId}::uuid FOR UPDATE`;
  must(rows[0], "Empleado no disponible.");
  return must(
    await tx.employee.findFirst({
      where: { id: employeeId, company_id: companyId },
    }),
  );
}
export function saveEmployee(actor: string, slug: string, input: unknown) {
  const { id: recordId, ...data } = employeeSchema.parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const before = recordId
      ? await lockEmployee(tx, ctx.companyId, recordId)
      : null;
    const duplicate = await tx.employee.findFirst({
      where: {
        name: { equals: data.name, mode: "insensitive" },
        ...(recordId ? { id: { not: recordId } } : {}),
      },
    });
    if (duplicate)
      throw new DomainError("Ya existe un empleado con ese nombre.");
    const employee = recordId
      ? await tx.employee.update({ where: { id: recordId }, data })
      : await tx.employee.create({
          data: { ...data, company_id: ctx.companyId, created_by: actor },
        });
    await audit(
      tx,
      ctx,
      before ? "employee.updated" : "employee.created",
      employee.id,
      {
        before: before ? { name: before.name, active: before.active } : null,
        after: data,
      },
    );
    return employee;
  });
}
export function saveLaborEntry(actor: string, slug: string, input: unknown) {
  const {
    id: recordId,
    kilos,
    rate,
    worked_on,
    ...data
  } = laborEntrySchema.parse(input);
  const total_cents = laborTotal(rate, kilos);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const employee = await lockEmployee(tx, ctx.companyId, data.employee_id);
    const before = recordId
      ? must(await tx.laborEntry.findFirst({ where: { id: recordId } }))
      : null;
    if (before && before.employee_id !== employee.id)
      throw new DomainError(
        "El empleado de un registro existente no puede cambiar.",
      );
    if (before?.payment_id)
      throw new DomainError(
        "Anula el corte antes de corregir un trabajo pagado.",
      );
    if (!employee.active && !before)
      throw new DomainError("Selecciona un empleado activo.");
    const fields = {
      ...data,
      worked_on: dateValue(worked_on),
      quantity_milli: kilos,
      rate_cents: rate,
      total_cents,
    };
    const record = recordId
      ? await tx.laborEntry.update({ where: { id: recordId }, data: fields })
      : await tx.laborEntry.create({
          data: { ...fields, company_id: ctx.companyId, created_by: actor },
        });
    const snapshot = (row: typeof record) => ({
      employee_id: row.employee_id,
      worked_on: row.worked_on.toISOString(),
      product: row.product,
      quantity_milli: row.quantity_milli.toString(),
      rate_cents: row.rate_cents.toString(),
      total_cents: row.total_cents.toString(),
      active: row.active,
      notes: row.notes,
    });
    await audit(
      tx,
      ctx,
      before ? "labor.updated" : "labor.created",
      record.id,
      { before: before ? snapshot(before) : null, after: snapshot(record) },
    );
    return record;
  });
}
const paymentSchema = z.object({
  employee_id: id,
  start: workDate,
  end: workDate,
  entry_ids: z.array(id).min(1).max(10000),
  expected_total: positiveAmount,
  idempotency_key: id,
  spent_at: text,
  responsible: text,
  fund_location: expenseSchema.shape.fund_location,
  account_id: expenseSchema.shape.account_id,
});
export function payLabor(actor: string, slug: string, input: unknown) {
  const data = paymentSchema.parse(input);
  const range = laborRange(data.start, data.end);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const employee = await lockEmployee(tx, ctx.companyId, data.employee_id);
    const existing = await tx.laborPayment.findUnique({
      // Read timestamps as native columns: JSON joins can shift nested timestamptz
      // values when PostgreSQL runs in a non-UTC session timezone.
      relationLoadStrategy: "query",
      where: {
        company_id_idempotency_key: {
          company_id: ctx.companyId,
          idempotency_key: data.idempotency_key,
        },
      },
      include: { expense: true, entries: { select: { id: true } } },
    });
    if (existing) {
      const ids = new Set(data.entry_ids);
      if (
        existing.cancelled_at ||
        existing.employee_id !== employee.id ||
        existing.period_start.getTime() !== range.gte.getTime() ||
        existing.period_end.getTime() !== range.lte.getTime() ||
        existing.expense.amount_cents !== data.expected_total ||
        existing.expense.spent_at.getTime() !==
          localInstant(data.spent_at, ctx.timezone).getTime() ||
        existing.expense.responsible !== data.responsible ||
        existing.expense.fund_location !== data.fund_location ||
        existing.expense.account_id !== data.account_id ||
        ids.size !== data.entry_ids.length ||
        existing.entries.length !== ids.size ||
        existing.entries.some((entry) => !ids.has(entry.id))
      )
        throw new DomainError(
          "Este intento de pago ya fue utilizado con otros datos o fue anulado. Actualiza el corte.",
        );
      return existing;
    }
    const entries = await tx.laborEntry.findMany({
      where: {
        employee_id: employee.id,
        worked_on: range,
        active: true,
        payment_id: null,
      },
    });
    const total = laborSummary(entries).pending;
    const expected = new Set(data.entry_ids);
    if (
      !entries.length ||
      expected.size !== data.entry_ids.length ||
      entries.length !== expected.size ||
      entries.some((entry) => !expected.has(entry.id)) ||
      total !== data.expected_total
    )
      throw new DomainError(
        "El corte cambió. Revisa los trabajos y el total antes de registrar el pago.",
      );
    const expense = await saveExpenseInTransaction(tx, ctx, {
      concept: `Mano de obra · ${employee.name.slice(0, 120)} · ${data.start} al ${data.end}`,
      category: "Mano de obra",
      amount: decimal(total),
      spent_at: data.spent_at,
      responsible: data.responsible,
      fund_location: data.fund_location ?? "",
      account_id: data.account_id ?? "",
    });
    const payment = await tx.laborPayment.create({
      data: {
        company_id: ctx.companyId,
        employee_id: employee.id,
        expense_id: expense.id,
        period_start: dateValue(data.start),
        period_end: dateValue(data.end),
        idempotency_key: data.idempotency_key,
        created_by: actor,
      },
    });
    await tx.laborEntry.updateMany({
      where: { id: { in: entries.map((entry) => entry.id) }, payment_id: null },
      data: { payment_id: payment.id },
    });
    await audit(tx, ctx, "labor.paid", payment.id, {
      expense_id: expense.id,
      employee_id: employee.id,
      entry_ids: entries.map((entry) => entry.id),
      total_cents: total.toString(),
      start: data.start,
      end: data.end,
    });
    return payment;
  });
}
export function cancelLaborPayment(
  actor: string,
  slug: string,
  paymentId: string,
  reason: string,
) {
  id.parse(paymentId);
  const cancellation_reason = text.parse(reason);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const payment = must(
      await tx.laborPayment.findFirst({ where: { id: paymentId } }),
    );
    await lockEmployee(tx, ctx.companyId, payment.employee_id);
    const current = must(
      await tx.laborPayment.findFirst({ where: { id: paymentId } }),
    );
    if (current.cancelled_at) return current;
    const result = await tx.laborPayment.update({
      where: { id: paymentId },
      data: { cancelled_at: new Date(), cancellation_reason },
    });
    await tx.expense.update({
      where: { id: payment.expense_id },
      data: { active: false },
    });
    await tx.laborEntry.updateMany({
      where: { payment_id: payment.id },
      data: { payment_id: null },
    });
    await audit(tx, ctx, "labor.payment_cancelled", payment.id, {
      reason: cancellation_reason,
      expense_id: payment.expense_id,
    });
    return result;
  });
}
export function laborOverview(
  actor: string,
  slug: string,
  start: string,
  end: string,
  employeeId = "",
) {
  const range = laborRange(start, end);
  if (employeeId) id.parse(employeeId);
  return companyTransaction(actor, slug, "read", async (tx) => {
    const employees = await tx.employee.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
    });
    const entries = await tx.laborEntry.findMany({
      where: {
        worked_on: range,
        ...(employeeId ? { employee_id: employeeId } : {}),
      },
      include: { employee: true },
      orderBy: [{ worked_on: "desc" }, { created_at: "desc" }],
    });
    // Include payments of the selected work period even when the money was paid later.
    const payments = await tx.laborPayment.findMany({
      relationLoadStrategy: "query",
      where: {
        period_start: { lte: range.lte },
        period_end: { gte: range.gte },
        ...(employeeId ? { employee_id: employeeId } : {}),
      },
      include: { employee: true, expense: true },
      orderBy: { created_at: "desc" },
    });
    return { employees, entries, payments };
  });
}
