import "server-only";
import { z } from "zod";
import { companyTransaction, audit } from "@/shared/db/context";
import {
  id,
  positiveAmount,
  text,
  optionalText,
  must,
  DomainError,
} from "@/shared/validation";
import { lockOrder } from "@/modules/orders/service";
import { requireAccount } from "@/modules/accounts/service";
import { localInstant } from "@/shared/dates";
export const paymentSchema = z.object({
  order_id: id,
  account_id: id,
  amount: positiveAmount,
  method: text,
  reference: optionalText,
  paid_at: text,
  idempotency_key: id,
});
export function listPaymentMethods(
  actor: string,
  slug: string,
  activeOnly = false,
) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.paymentMethod.findMany({
      where: activeOnly ? { active: true } : {},
      orderBy: { name: "asc" },
    }),
  );
}
export function savePaymentMethod(actor: string, slug: string, input: unknown) {
  const data = z
    .object({ id: id.optional(), name: text, active: z.boolean() })
    .parse(input);
  return companyTransaction(actor, slug, "finance.write", async (tx, ctx) => {
    if (data.id)
      must(await tx.paymentMethod.findFirst({ where: { id: data.id } }));
    const record = data.id
      ? await tx.paymentMethod.update({
          where: { company_id_id: { company_id: ctx.companyId, id: data.id } },
          data: { name: data.name, active: data.active },
        })
      : await tx.paymentMethod.create({
          data: {
            company_id: ctx.companyId,
            name: data.name,
            active: data.active,
          },
        });
    await audit(
      tx,
      ctx,
      data.id ? "payment_method.updated" : "payment_method.created",
      record.id,
    );
    return record;
  });
}
export function recordPayment(actor: string, slug: string, input: unknown) {
  const data = paymentSchema.parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const order = await lockOrder(tx, ctx.companyId, data.order_id);
    const paidAt = localInstant(data.paid_at, ctx.timezone);
    const prior = await tx.payment.findUnique({
      where: {
        company_id_idempotency_key: {
          company_id: ctx.companyId,
          idempotency_key: data.idempotency_key,
        },
      },
    });
    if (prior) {
      if (
        prior.order_id !== order.id ||
        prior.amount_cents !== data.amount ||
        prior.method !== data.method ||
        prior.account_id !== data.account_id ||
        prior.reference !== data.reference ||
        prior.paid_at.getTime() !== paidAt.getTime()
      )
        throw new DomainError("La solicitud ya fue utilizada con otros datos.");
      return prior;
    }
    await requireAccount(tx, ctx.companyId, data.account_id, true);
    const method = await tx.paymentMethod.findFirst({
      where: { company_id: ctx.companyId, name: data.method, active: true },
    });
    if (!method)
      throw new DomainError(
        "Selecciona un método de pago activo del catálogo.",
      );
    if (order.status !== "CONFIRMED")
      throw new DomainError("Sólo puedes cobrar pedidos confirmados.");
    const paid = order.paid_cents;
    if (paid + data.amount > order.total_cents)
      throw new DomainError("El pago supera el saldo pendiente.");
    const record = await tx.payment.create({
      data: {
        company_id: ctx.companyId,
        order_id: order.id,
        amount_cents: data.amount,
        method: data.method,
        account_id: data.account_id,
        reference: data.reference,
        paid_at: paidAt,
        created_by: actor,
        idempotency_key: data.idempotency_key,
      },
    });
    await audit(tx, ctx, "payment.recorded", record.id, {
      amount_cents: data.amount.toString(),
      order_id: order.id,
    });
    return record;
  });
}
export function reversePayment(
  actor: string,
  slug: string,
  paymentId: string,
  reason: string,
) {
  id.parse(paymentId);
  const note = text.parse(reason);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const payment = must(
      await tx.payment.findFirst({ where: { id: paymentId } }),
    );
    await lockOrder(tx, ctx.companyId, payment.order_id);
    if (
      await tx.paymentReversal.findUnique({ where: { payment_id: payment.id } })
    )
      throw new DomainError("El pago ya fue revertido.");
    const record = await tx.paymentReversal.create({
      data: {
        company_id: ctx.companyId,
        payment_id: payment.id,
        reason: note,
        created_by: actor,
      },
    });
    await audit(tx, ctx, "payment.reversed", payment.id, { reason: note });
    return record;
  });
}
export function listPayments(actor: string, slug: string, page = 1, user = "") {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.payment.findMany({
      where: user ? { created_by: user } : {},
      include: { order: true, reversal: true, account: true },
      orderBy: { paid_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
