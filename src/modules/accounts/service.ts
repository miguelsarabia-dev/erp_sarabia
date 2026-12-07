import "server-only";
import { z } from "zod";
import {
  companyTransaction,
  audit,
  type Tx,
  type CompanyContext,
} from "@/shared/db/context";
import {
  id,
  text,
  optionalText,
  positiveAmount,
  must,
  DomainError,
} from "@/shared/validation";
import { localInstant } from "@/shared/dates";
import { accountBalance } from "./balances";
import { requireAccountFinance } from "@/modules/funds/service";

export const accountTypeNames = {
  CASH: "Efectivo",
  DEBIT: "Débito / cuenta bancaria",
  CREDIT: "Tarjeta de crédito",
} as const;
export const accountOptions = (actor: string, slug: string) =>
  companyTransaction(actor, slug, "read", (tx) =>
    tx.financialAccount.findMany({
      orderBy: [{ type: "asc" }, { name: "asc" }],
      select: { id: true, name: true, type: true, active: true },
    }),
  );

export async function requireAccount(
  tx: Tx,
  companyId: string,
  accountId: string,
  receipt = false,
  previousId?: string | null,
) {
  const available = await tx.$queryRaw<
    { allowed: boolean }[]
  >`SELECT erp_private.account_available(${accountId}::uuid,${companyId}::uuid) AS allowed`;
  if (!available[0]?.allowed)
    throw new DomainError(
      "Selecciona una cuenta disponible para esta empresa.",
    );
  const account = must(
    await tx.financialAccount.findFirst({ where: { id: accountId } }),
  );
  if (!account.active && previousId !== accountId)
    throw new DomainError("Selecciona una cuenta activa.");
  if (receipt && account.type === "CREDIT")
    throw new DomainError(
      "Una venta debe ingresar a efectivo o a una cuenta bancaria.",
    );
  return account;
}
export function saveAccount(actor: string, slug: string, input: unknown) {
  const data = z
    .object({
      id: id.optional(),
      name: text,
      type: z.enum(["CASH", "DEBIT", "CREDIT"]),
      holder_id: z.union([id, z.literal("")]).optional(),
      active: z.boolean(),
    })
    .parse(input);
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    requireAccountFinance(ctx.slug);
    if (data.id) {
      const before = must(
        await tx.financialAccount.findFirst({ where: { id: data.id } }),
      );
      if (before.type !== data.type)
        throw new DomainError(
          "El tipo de una cuenta existente no puede cambiar.",
        );
      const record = await tx.financialAccount.update({
        where: { id: before.id },
        data: { name: data.name, active: data.active },
      });
      await audit(tx, ctx, "account.updated", record.id, {
        before: { name: before.name, active: before.active },
        after: { name: record.name, active: record.active },
      });
      return record;
    }
    const holder = data.type === "CASH" ? data.holder_id || null : actor;
    if (holder && data.type === "CASH")
      must(
        await tx.membership.findFirst({
          where: { company_id: ctx.companyId, user_id: holder, active: true },
        }),
        "Selecciona un usuario activo.",
      );
    const record = await tx.financialAccount.create({
      data: {
        name: data.name,
        type: data.type,
        holder_id: holder,
        company_id: data.type === "CASH" ? ctx.companyId : null,
        active: data.active,
      },
    });
    await audit(tx, ctx, "account.created", record.id, {
      name: record.name,
      type: record.type,
    });
    return record;
  });
}
export function initializeOwnerAccounts(actor: string, slug: string) {
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    requireAccountFinance(ctx.slug);
    for (const [type, banks] of [
      ["DEBIT", ["BBVA", "Nu", "Scotiabank", "Banco Azteca"]],
      ["CREDIT", ["BBVA", "Scotiabank", "Plata"]],
    ] as const) {
      for (const bank of banks) {
        const code = `owner:${actor}:${type}:${bank}`;
        await tx.financialAccount.upsert({
          where: { code },
          create: {
            code,
            name: `${bank} · ${type === "DEBIT" ? "Débito" : "Crédito"}`,
            type,
            holder_id: actor,
          },
          update: {},
        });
      }
    }
    await audit(tx, ctx, "accounts.initialized", actor);
  });
}
async function balances(tx: Tx, ctx: CompanyContext) {
  const accounts = await tx.financialAccount.findMany({
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  if (ctx.role !== "OWNER")
    return accounts.map((a) => ({ ...a, balance: null }));
  const [receipts, expenses, payments] = await Promise.all([
    tx.payment.groupBy({
      by: ["account_id"],
      where: {
        company_id: ctx.companyId,
        reversal: null,
        account_id: { not: null },
      },
      _sum: { amount_cents: true },
    }),
    tx.expense.groupBy({
      by: ["account_id"],
      where: {
        company_id: ctx.companyId,
        active: true,
        paid: true,
        account_id: { not: null },
      },
      _sum: { amount_cents: true },
    }),
    tx.creditCardPayment.findMany({
      where: { company_id: ctx.companyId, active: true },
    }),
  ]);
  const movements = (items: typeof receipts) =>
    items.map((i) => ({
      companyId: ctx.companyId,
      accountId: i.account_id!,
      amountCents: i._sum.amount_cents ?? 0n,
    }));
  return accounts.map((a) => ({
    ...a,
    balance: accountBalance(
      ctx.companyId,
      a.id,
      a.type,
      movements(receipts),
      movements(expenses),
      payments.map((p) => ({
        companyId: p.company_id,
        sourceAccountId: p.source_account_id,
        creditAccountId: p.credit_account_id,
        amountCents: p.amount_cents,
      })),
    ),
  }));
}
export function accountOverview(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => ({
    ctx,
    accounts: await balances(tx, ctx),
    cardPayments:
      ctx.role === "OWNER"
        ? await tx.creditCardPayment.findMany({
            where: { company_id: ctx.companyId },
            include: { source: true, card: true },
            orderBy: { created_at: "desc" },
            take: 100,
          })
        : [],
  }));
}
export function payCreditCard(actor: string, slug: string, input: unknown) {
  const data = z
    .object({
      source_account_id: id,
      credit_account_id: id,
      amount: positiveAmount,
      paid_at: text,
      reference: optionalText,
      idempotency_key: id,
    })
    .parse(input);
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    requireAccountFinance(ctx.slug);
    // Serialize submissions against the same company, including retries.
    await tx.$queryRaw`SELECT id FROM company WHERE id=${ctx.companyId}::uuid FOR UPDATE`;
    const paidAt = localInstant(data.paid_at, ctx.timezone);
    const prior = await tx.creditCardPayment.findUnique({
      where: {
        company_id_idempotency_key: {
          company_id: ctx.companyId,
          idempotency_key: data.idempotency_key,
        },
      },
    });
    if (prior) {
      if (
        prior.source_account_id !== data.source_account_id ||
        prior.credit_account_id !== data.credit_account_id ||
        prior.amount_cents !== data.amount ||
        prior.reference !== data.reference ||
        prior.paid_at.getTime() !== paidAt.getTime()
      )
        throw new DomainError("La solicitud ya fue utilizada con otros datos.");
      return prior;
    }
    const source = await requireAccount(
      tx,
      ctx.companyId,
      data.source_account_id,
    );
    const card = await requireAccount(
      tx,
      ctx.companyId,
      data.credit_account_id,
    );
    if (source.type === "CREDIT" || card.type !== "CREDIT")
      throw new DomainError(
        "Elige efectivo o débito como origen y una tarjeta de crédito como destino.",
      );
    const record = await tx.creditCardPayment.create({
      data: {
        company_id: ctx.companyId,
        source_account_id: source.id,
        credit_account_id: card.id,
        amount_cents: data.amount,
        paid_at: paidAt,
        reference: data.reference,
        idempotency_key: data.idempotency_key,
        created_by: actor,
      },
    });
    await audit(tx, ctx, "card_payment.created", record.id, {
      amount_cents: data.amount.toString(),
      source_account_id: source.id,
      credit_account_id: card.id,
    });
    return record;
  });
}
export function cancelCardPayment(
  actor: string,
  slug: string,
  paymentId: string,
  reason: string,
) {
  id.parse(paymentId);
  const note = text.parse(reason);
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    requireAccountFinance(ctx.slug);
    const record = await tx.creditCardPayment.update({
      where: { id: paymentId, company_id: ctx.companyId, active: true },
      data: { active: false, cancellation_reason: note },
    });
    await audit(tx, ctx, "card_payment.cancelled", record.id, { reason: note });
    return record;
  });
}
