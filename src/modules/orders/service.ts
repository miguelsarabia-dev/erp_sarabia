import "server-only";
import { z } from "zod";
import { companyTransaction, audit, type Tx } from "@/shared/db/context";
import {
  id,
  quantity,
  amount,
  optionalText,
  must,
  DomainError,
} from "@/shared/validation";
import { lineTotal, orderTotals } from "@/shared/money";
export const orderSchema = z.object({
  id: id.optional(),
  version: z.coerce.number().int().min(0).default(0),
  customer_id: id,
  discount: amount,
  shipping: amount,
  notes: optionalText,
  items: z
    .array(z.object({ product_id: id, quantity, price: amount }))
    .min(1)
    .max(100),
});
export async function lockOrder(tx: Tx, companyId: string, orderId: string) {
  await tx.$queryRaw`SELECT id FROM sales_order WHERE id = ${orderId}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
  return must(
    await tx.order.findFirst({
      where: { id: orderId },
      include: {
        items: true,
        customer: true,
        payments: { include: { reversal: true } },
      },
    }),
  );
}
export function listOrders(actor: string, slug: string, page = 1) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.order.findMany({
      include: { customer: true, payments: { include: { reversal: true } } },
      orderBy: { created_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
export function orderOptions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "sales.write", async (tx) => ({
    customers: await tx.customer.findMany({ orderBy: { name: "asc" } }),
    products: await tx.product.findMany({ orderBy: { name: "asc" } }),
  }));
}
export function getOrder(actor: string, slug: string, orderId: string) {
  id.parse(orderId);
  return companyTransaction(actor, slug, "read", async (tx) =>
    must(
      await tx.order.findFirst({
        where: { id: orderId },
        include: {
          customer: true,
          items: true,
          payments: {
            include: { reversal: true },
            orderBy: { created_at: "desc" },
          },
        },
      }),
    ),
  );
}
export function saveOrder(actor: string, slug: string, input: unknown) {
  const data = orderSchema.parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    // Serialize per-company numbering and draft changes without a global sequence.
    await tx.$queryRaw`SELECT id FROM company WHERE id = ${ctx.companyId}::uuid FOR UPDATE`;
    if (data.id) {
      const current = await lockOrder(tx, ctx.companyId, data.id);
      if (current.status !== "DRAFT")
        throw new DomainError("Sólo puedes editar borradores.");
      if (current.version !== data.version)
        throw new DomainError("El pedido cambió. Recarga antes de editar.");
    }
    const customer = must(
      await tx.customer.findFirst({
        where: { id: data.customer_id, active: true },
      }),
      "Selecciona un cliente activo de esta empresa.",
    );
    const items = [];
    for (const line of data.items) {
      const product = must(
        await tx.product.findFirst({
          where: { id: line.product_id, active: true },
        }),
        "Producto no disponible en esta empresa.",
      );
      if (!product.allows_fractional && line.quantity % 1000n !== 0n)
        throw new DomainError(`${product.name} requiere cantidades enteras.`);
      items.push({
        company_id: ctx.companyId,
        product_id: product.id,
        product_name: product.name,
        unit: product.unit,
        quantity_milli: line.quantity,
        price_cents: line.price,
        total_cents: lineTotal(line.price, line.quantity),
      });
    }
    const totals = orderTotals(
      items.map((i) => i.total_cents),
      data.discount,
      data.shipping,
    );
    const header = {
      customer_id: customer.id,
      customer_name: customer.name,
      discount_cents: data.discount,
      shipping_cents: data.shipping,
      subtotal_cents: totals.subtotal,
      total_cents: totals.total,
      notes: data.notes,
    };
    let record;
    if (data.id) {
      await tx.orderItem.deleteMany({ where: { order_id: data.id } });
      record = await tx.order.update({
        where: { company_id_id: { company_id: ctx.companyId, id: data.id } },
        data: { ...header, version: { increment: 1 } },
      });
    } else {
      const max = await tx.order.aggregate({ _max: { number: true } });
      record = await tx.order.create({
        data: {
          ...header,
          company_id: ctx.companyId,
          number: (max._max.number ?? 0) + 1,
          created_by: actor,
        },
      });
    }
    await tx.orderItem.createMany({
      data: items.map((item) => ({ ...item, order_id: record.id })),
    });
    await audit(
      tx,
      ctx,
      data.id ? "order.updated" : "order.created",
      record.id,
      { total_cents: record.total_cents.toString() },
    );
    return record;
  });
}
export function transitionOrder(
  actor: string,
  slug: string,
  orderId: string,
  next: "CONFIRMED" | "CANCELLED",
) {
  id.parse(orderId);
  z.enum(["CONFIRMED", "CANCELLED"]).parse(next);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    const order = await lockOrder(tx, ctx.companyId, orderId);
    if (order.status === "CANCELLED")
      throw new DomainError("El pedido ya está cancelado.");
    if (next === "CONFIRMED") {
      if (
        order.status !== "DRAFT" ||
        !order.items.length ||
        !order.customer.active
      )
        throw new DomainError("El pedido no se puede confirmar.");
      // Refresh descriptive snapshots at confirmation; keep the draft's negotiated prices.
      for (const item of order.items) {
        const p = must(
          await tx.product.findFirst({
            where: { id: item.product_id, active: true },
          }),
          "Hay un producto inactivo.",
        );
        if (!p.allows_fractional && item.quantity_milli % 1000n)
          throw new DomainError("Revisa las cantidades del pedido.");
        await tx.orderItem.update({
          where: { id: item.id },
          data: { product_name: p.name, unit: p.unit },
        });
      }
    } else if (order.payments.some((p) => !p.reversal))
      throw new DomainError("Revierte los pagos vigentes antes de cancelar.");
    const record = await tx.order.update({
      where: { id: order.id },
      data: {
        status: next,
        ...(next === "CONFIRMED"
          ? { confirmed_at: new Date(), customer_name: order.customer.name }
          : { cancelled_at: new Date() }),
        version: { increment: 1 },
      },
    });
    await audit(tx, ctx, `order.${next.toLowerCase()}`, order.id);
    return record;
  });
}
