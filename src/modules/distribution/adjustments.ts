import "server-only";
import { z } from "zod";
import { audit, companyTransaction } from "@/shared/db/context";
import {
  DomainError,
  id,
  positiveAmount,
  quantity,
  text,
} from "@/shared/validation";

export function adjustmentHistory(actor: string, slug: string) {
  return companyTransaction(
    actor,
    slug,
    "read",
    (tx) => tx.$queryRaw<
      {
        id: string;
        store: string;
        product: string;
        lot: string;
        kind: string;
        mode: string;
        resolved_cents: bigint | null;
        resolution_reason: string | null;
        quantity_milli: bigint;
        reason: string;
        occurred_on: string;
      }[]
    >`
    SELECT a.id,s.name AS store,p.name AS product,l.code AS lot,a.kind,a.mode,a.quantity_milli,a.reason,a.occurred_on::text,r.charge_cents AS resolved_cents,r.reason AS resolution_reason
    FROM public.store_inventory_adjustment a
    JOIN public.retail_store s ON s.company_id=a.company_id AND s.id=a.store_id
    JOIN public.inventory_lot l ON l.company_id=a.company_id AND l.id=a.lot_id
    JOIN public.product p ON p.company_id=l.company_id AND p.id=l.product_id
    LEFT JOIN public.store_loss_resolution r ON r.company_id=a.company_id AND r.adjustment_id=a.id
    ORDER BY a.occurred_on DESC,a.created_at DESC,a.id LIMIT 100
  `,
  );
}

export function recordAdjustment(actor: string, slug: string, form: FormData) {
  const data = z
    .object({
      request_id: id,
      store_id: id,
      lot_id: id,
      quantity,
      reason: text,
      occurred_on: z.iso.date(),
      mode: z.enum(["CONSIGNMENT", "DIRECT"]),
      kind: z.enum(["RETURN_AVAILABLE", "RETURN_QUARANTINE", "LOSS"]),
    })
    .parse(Object.fromEntries(form));
  if (data.mode === "DIRECT" && data.kind !== "LOSS")
    throw new DomainError(
      "Las devoluciones de producto comprado requieren una devolución comercial.",
    );
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    let inserted;
    try {
      inserted = await tx.$executeRaw`
        INSERT INTO public.store_inventory_adjustment
        (id,company_id,store_id,lot_id,mode,kind,quantity_milli,occurred_on,reason,created_by)
        VALUES (${data.request_id}::uuid,${ctx.companyId}::uuid,${data.store_id}::uuid,${data.lot_id}::uuid,
          ${data.mode},${data.kind},${data.quantity},${data.occurred_on}::date,${data.reason},${actor}::uuid)
      `;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Sucursal no disponible",
          "Lote o cantidad inválidos para el movimiento",
          "Existencias insuficientes en la sucursal",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
    if (inserted)
      await audit(tx, ctx, "inventory.store_adjustment", data.request_id, {
        storeId: data.store_id,
        lotId: data.lot_id,
        kind: data.kind,
      });
  });
}

export function resolveLoss(actor: string, slug: string, form: FormData) {
  const criteria = z
    .object({
      adjustment_id: id,
      reason: text,
      decision: z.enum(["ABSORB", "CHARGE"]),
    })
    .parse(Object.fromEntries(form));
  const charge =
    criteria.decision === "ABSORB"
      ? 0n
      : positiveAmount.parse(form.get("charge"));
  return companyTransaction(actor, slug, "members.write", async (tx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.resolve_store_loss(${criteria.adjustment_id}::uuid,${charge}::bigint,${criteria.reason})`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Merma de consignación no disponible",
          "Indica un importe y un motivo válidos",
          "La merma ya tiene una resolución",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}
