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
import { localInstant } from "@/shared/dates";
export const paymentSchema = z.object({
  order_id: id,
  amount: positiveAmount,
  method: text,
  reference: optionalText,
  paid_at: text,
  idempotency_key: id,
});
export function recordPayment(actor: string, slug: string, input: unknown) {
  const data = paymentSchema.parse(input);
  return companyTransaction(actor, slug, "finance.write", async (tx, ctx) => {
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
        prior.reference !== data.reference ||
        prior.paid_at.getTime() !== paidAt.getTime()
      )
        throw new DomainError("La solicitud ya fue utilizada con otros datos.");
      return prior;
    }
    if (order.status !== "CONFIRMED")
      throw new DomainError("Sólo puedes cobrar pedidos confirmados.");
    const paid = order.payments
      .filter((p) => !p.reversal)
      .reduce((a, p) => a + p.amount_cents, 0n);
    if (paid + data.amount > order.total_cents)
      throw new DomainError("El pago supera el saldo pendiente.");
    const record = await tx.payment.create({
      data: {
        company_id: ctx.companyId,
        order_id: order.id,
        amount_cents: data.amount,
        method: data.method,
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
  return companyTransaction(actor, slug, "finance.write", async (tx, ctx) => {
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
export function listPayments(actor: string, slug: string, page = 1) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.payment.findMany({
      include: { order: true, reversal: true },
      orderBy: { paid_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
