import "server-only";
import { z } from "zod";
import { audit, companyTransaction } from "@/shared/db/context";
import { DomainError, id, quantity } from "@/shared/validation";

export function distributionStock(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const stores = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM public.retail_store ORDER BY name
    `;
    const lots = await tx.$queryRaw<{ id: string; label: string }[]>`
      SELECT l.id, p.name || ' · ' || l.code || ' · ' || l.expires_on::text AS label
      FROM public.inventory_lot l
      JOIN public.product p ON p.company_id = l.company_id AND p.id = l.product_id
      WHERE p.active ORDER BY l.expires_on, p.name, l.code
    `;
    const balances = await tx.$queryRaw<
      {
        store: string;
        name: string;
        code: string;
        unit: string;
        expires_on: string;
        quantity_milli: string;
        mode: "CONSIGNMENT" | "DIRECT";
      }[]
    >`
      SELECT s.name AS store, p.name, l.code, p.unit, l.expires_on::text, t.mode,
        (sum(t.quantity_milli) - coalesce((SELECT sum(x.quantity_milli) FROM public.consignment_sale x WHERE x.company_id = s.company_id AND x.store_id = s.id AND x.lot_id = l.id AND x.mode = 'CONSIGNMENT' AND t.mode = 'CONSIGNMENT'),0) - coalesce((SELECT sum(x.quantity_milli) FROM public.retail_sellthrough x WHERE x.company_id = s.company_id AND x.store_id = s.id AND x.lot_id = l.id AND t.mode = 'DIRECT'),0) - coalesce((SELECT sum(a.quantity_milli) FROM public.store_inventory_adjustment a WHERE a.company_id=s.company_id AND a.store_id=s.id AND a.lot_id=l.id AND a.mode=t.mode),0))::text AS quantity_milli
      FROM public.consignment_transfer t
      JOIN public.retail_store s ON s.company_id = t.company_id AND s.id = t.store_id
      JOIN public.inventory_lot l ON l.company_id = t.company_id AND l.id = t.lot_id
      JOIN public.product p ON p.company_id = l.company_id AND p.id = l.product_id
      GROUP BY s.id, p.id, l.id, t.mode ORDER BY s.name, l.expires_on, p.name, l.code
    `;
    return {
      stores,
      lots,
      balances,
      canTransfer: ["OWNER", "ADMIN", "SALES"].includes(ctx.role),
    };
  });
}

export function deliverConsignment(
  actor: string,
  slug: string,
  input: unknown,
) {
  const data = z
    .object({
      request_id: id,
      store_id: id,
      lot_id: id,
      delivered_on: z.iso.date(),
      quantity: quantity,
    })
    .parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    let inserted: number;
    try {
      inserted = await tx.$executeRaw`
        INSERT INTO public.consignment_transfer(id, company_id, store_id, lot_id, delivered_on, quantity_milli, created_by)
        VALUES (${data.request_id}::uuid, ${ctx.companyId}::uuid, ${data.store_id}::uuid,
          ${data.lot_id}::uuid, ${data.delivered_on}::date, ${data.quantity}, ${actor}::uuid)
      `;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Sucursal no disponible",
          "Lote o cantidad inválidos para la entrega",
          "Existencias insuficientes para la fecha de entrega",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
    if (inserted)
      await audit(tx, ctx, "inventory.consignment_delivered", data.request_id, {
        storeId: data.store_id,
        lotId: data.lot_id,
      });
  });
}

export function reportConsignmentSale(
  actor: string,
  slug: string,
  input: unknown,
  direct = false,
) {
  const data = z
    .object({
      request_id: id,
      store_id: id,
      lot_id: id,
      sold_on: z.iso.date(),
      quantity,
    })
    .parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.record_consignment_sale(
        ${data.request_id}::uuid, ${data.store_id}::uuid, ${data.lot_id}::uuid,
        ${data.sold_on}::date, ${data.quantity}::bigint, ${direct}::boolean)`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Sucursal no disponible",
          "Cantidad o fecha inválida",
          "Lote o cantidad inválidos para la venta",
          "Existencias insuficientes en la sucursal",
          "Falta un acuerdo de precio para este producto",
          "Importe de venta inválido",
          "Existencias insuficientes para la fecha de entrega",
          "Lote o cantidad inválidos para la entrega",
          "Cliente comercial inactivo",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}

export function reportRetailSellthrough(
  actor: string,
  slug: string,
  input: unknown,
) {
  const data = z
    .object({
      request_id: id,
      store_id: id,
      lot_id: id,
      sold_on: z.iso.date(),
      quantity,
    })
    .parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    let inserted: number;
    try {
      inserted = await tx.$executeRaw`
        INSERT INTO public.retail_sellthrough(id, company_id, store_id, lot_id, sold_on, quantity_milli, created_by)
        VALUES (${data.request_id}::uuid, ${ctx.companyId}::uuid, ${data.store_id}::uuid, ${data.lot_id}::uuid,
          ${data.sold_on}::date, ${data.quantity}, ${actor}::uuid)
      `;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Sucursal no disponible",
          "Lote o cantidad inválidos para la venta",
          "Existencias compradas insuficientes en la sucursal",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
    if (inserted)
      await audit(tx, ctx, "inventory.retail_sellthrough", data.request_id, {
        storeId: data.store_id,
        lotId: data.lot_id,
      });
  });
}
