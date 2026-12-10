import "server-only";
import { z } from "zod";
import { audit, companyTransaction } from "@/shared/db/context";
import { DomainError, id, quantity, text } from "@/shared/validation";

const receiptSchema = z.object({
  request_id: id,
  product_id: id,
  lot_code: text,
  expires_on: z.iso.date(),
  received_on: z.iso.date(),
  origin: z.enum(["PURCHASE", "PRODUCTION"]),
  quantity: quantity,
});

export function warehouse(actor: string, slug: string) {
  return companyTransaction(actor, slug, "members.write", async (tx) => {
    const products = await tx.product.findMany({
      where: { active: true },
      select: { id: true, name: true, unit: true },
      orderBy: { name: "asc" },
    });
    const lots = await tx.$queryRaw<
      {
        id: string;
        code: string;
        expires_on: string;
        product: string;
        unit: string;
        quantity_milli: string;
      }[]
    >`
      SELECT l.id, l.code, l.expires_on::text, p.name AS product, p.unit,
        (sum(r.quantity_milli) - coalesce((SELECT sum(t.quantity_milli) FROM public.consignment_transfer t WHERE t.company_id = l.company_id AND t.lot_id = l.id), 0) + coalesce((SELECT sum(a.quantity_milli) FROM public.store_inventory_adjustment a WHERE a.company_id=l.company_id AND a.lot_id=l.id AND a.kind='RETURN_AVAILABLE'),0))::text AS quantity_milli
      FROM public.inventory_lot l
      JOIN public.product p ON p.company_id = l.company_id AND p.id = l.product_id
      JOIN public.inventory_receipt r ON r.company_id = l.company_id AND r.lot_id = l.id
      GROUP BY l.id, p.name, p.unit
      ORDER BY l.expires_on, p.name, l.code
    `;
    return { products, lots };
  });
}

export function receiveInventory(actor: string, slug: string, input: unknown) {
  const data = receiptSchema.parse(input);
  if (data.received_on > data.expires_on)
    throw new DomainError("La caducidad no puede ser anterior a la entrada.");

  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const product = await tx.product.findFirst({
      where: { company_id: ctx.companyId, id: data.product_id, active: true },
    });
    if (!product) throw new DomainError("Selecciona un producto activo.");
    if (!product.allows_fractional && data.quantity % 1000n !== 0n)
      throw new DomainError("Este producto requiere unidades enteras.");

    await tx.$executeRaw`
      INSERT INTO public.inventory_lot(company_id, product_id, code, expires_on)
      VALUES (${ctx.companyId}::uuid, ${data.product_id}::uuid, ${data.lot_code}, ${data.expires_on}::date)
      ON CONFLICT (company_id, product_id, code) DO NOTHING
    `;
    const [lot] = await tx.$queryRaw<{ id: string; expires_on: string }[]>`
      SELECT id, expires_on::text FROM public.inventory_lot
      WHERE company_id = ${ctx.companyId}::uuid AND product_id = ${data.product_id}::uuid AND code = ${data.lot_code}
    `;
    if (lot.expires_on !== data.expires_on)
      throw new DomainError("Este lote ya tiene otra fecha de caducidad.");

    const inserted = await tx.$executeRaw`
      INSERT INTO public.inventory_receipt(id, company_id, lot_id, quantity_milli, origin, received_on, created_by)
      VALUES (${data.request_id}::uuid, ${ctx.companyId}::uuid, ${lot.id}::uuid, ${data.quantity}, ${data.origin},
        ${data.received_on}::date, ${actor}::uuid)
      ON CONFLICT (id) DO NOTHING
    `;
    if (!inserted) {
      const [same] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM public.inventory_receipt WHERE id = ${data.request_id}::uuid
          AND company_id = ${ctx.companyId}::uuid AND lot_id = ${lot.id}::uuid
          AND quantity_milli = ${data.quantity} AND origin = ${data.origin}
          AND received_on = ${data.received_on}::date AND created_by = ${actor}::uuid
      `;
      if (!same)
        throw new DomainError("Esta solicitud ya se usó para otra entrada.");
      return;
    }
    await audit(tx, ctx, "inventory.received", data.request_id, {
      lotId: lot.id,
    });
  });
}
