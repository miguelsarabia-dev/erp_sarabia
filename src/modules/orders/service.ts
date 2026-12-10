import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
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
import {
  historicalFundLocations,
  movementFundLocation,
} from "@/modules/funds/service";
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
  const order = must(
    await tx.order.findFirst({
      where: { id: orderId },
      include: {
        items: true,
        customer: true,
        payments: { include: { reversal: true } },
      },
    }),
  );
  const [total] = await tx.$queryRaw<
    { paid_cents: bigint }[]
  >`SELECT erp_private.order_paid(${orderId}::uuid) AS paid_cents`;
  return { ...order, paid_cents: total.paid_cents };
}
export function listOrders(actor: string, slug: string, page = 1, user = "") {
  return companyTransaction(actor, slug, "read", async (tx) => {
    const orders = await tx.order.findMany({
      where: user ? { created_by: user } : {},
      include: { customer: true },
      orderBy: { created_at: "desc" },
      take: 200,
      skip: (page - 1) * 200,
    });
    const totals = orders.length
      ? await tx.$queryRaw<{ id: string; paid_cents: bigint }[]>(
          Prisma.sql`SELECT id, erp_private.order_paid(id) AS paid_cents FROM sales_order WHERE id IN (${Prisma.join(orders.map((o) => Prisma.sql`${o.id}::uuid`))})`,
        )
      : [];
    const paid = new Map(totals.map((t) => [t.id, t.paid_cents]));
    return orders.map((o) => ({ ...o, paid_cents: paid.get(o.id) ?? 0n }));
  });
}
export function orderOptions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "sales.write", async (tx) => ({
    customers: await tx.customer.findMany({ orderBy: { name: "asc" } }),
    products: await tx.product.findMany({ orderBy: { name: "asc" } }),
  }));
}
export function getOrder(actor: string, slug: string, orderId: string) {
  id.parse(orderId);
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const order = must(
      await tx.order.findFirst({
        where: { id: orderId },
        include: {
          customer: true,
          items: true,
          payments: {
            include: { reversal: true, account: true },
            orderBy: { created_at: "desc" },
          },
        },
      }),
    );
    const [total] = await tx.$queryRaw<
      { paid_cents: bigint }[]
    >`SELECT erp_private.order_paid(${orderId}::uuid) AS paid_cents`;
    const history = await historicalFundLocations(tx, ctx);
    return {
      ...order,
      paid_cents: total.paid_cents,
      payments: order.payments.map((payment) => ({
        ...payment,
        destination: movementFundLocation(payment, history),
      })),
    };
  });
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
      const [sequence] = await tx.$queryRaw<
        { next_number: number }[]
      >`SELECT erp_private.next_sales_order_number(${ctx.companyId}::uuid) AS next_number`;
      record = await tx.order.create({
        data: {
          ...header,
          company_id: ctx.companyId,
          number: sequence.next_number,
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
    } else if (order.paid_cents > 0n)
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

export const deliverySchema = z
  .object({
    version: z.coerce.number().int().min(0),
    delivery_status: z.enum(["PENDING", "PROCESSING", "DELIVERED"]),
    delivery_method: z.enum(["", "HOME", "LA_42", "VERTICE"]),
    delivery_address: optionalText,
    delivery_date: z.union([z.literal(""), z.iso.date()]),
  })
  .superRefine((data, ctx) => {
    if (data.delivery_method === "HOME" && !data.delivery_address) {
      ctx.addIssue({
        code: "custom",
        path: ["delivery_address"],
        message: "Indica la dirección de entrega a domicilio.",
      });
    }
  });

export function saveDelivery(
  actor: string,
  slug: string,
  orderId: string,
  input: unknown,
) {
  id.parse(orderId);
  const data = deliverySchema.parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    const order = await lockOrder(tx, ctx.companyId, orderId);
    if (order.status === "CANCELLED")
      throw new DomainError("No puedes modificar un pedido cancelado.");
    if (order.version !== data.version)
      throw new DomainError("El pedido cambió. Recarga antes de editar.");
    const record = await tx.order.update({
      where: { company_id_id: { company_id: ctx.companyId, id: orderId } },
      data: {
        delivery_status: data.delivery_status,
        delivery_method: data.delivery_method || null,
        delivery_address:
          data.delivery_method === "HOME" ? data.delivery_address : "",
        delivery_date: data.delivery_date
          ? new Date(`${data.delivery_date}T00:00:00Z`)
          : null,
        version: { increment: 1 },
      },
    });
    await audit(tx, ctx, "order.delivery_updated", order.id, {
      delivery_status: data.delivery_status,
    });
    return record;
  });
}
