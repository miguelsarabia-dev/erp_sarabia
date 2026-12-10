import "server-only";
import { z } from "zod";
import { companyTransaction } from "@/shared/db/context";
import { standardFundLocations } from "@/modules/funds/locations";
import {
  DomainError,
  id,
  positiveAmount,
  quantity,
  text,
} from "@/shared/validation";

export function commercialReturns(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const sales = await tx.$queryRaw<
      {
        id: string;
        store: string;
        number: number;
        product: string;
        remaining: string;
      }[]
    >`
      SELECT o.id,s.name AS store,o.number,i.product_name AS product,
        (x.quantity_milli - coalesce((SELECT sum(r.quantity_milli) FROM public.store_sale_return r WHERE r.order_id=o.id),0))::text AS remaining
      FROM public.consignment_sale x JOIN public.sales_order o ON o.company_id=x.company_id AND o.id=x.order_id
      JOIN public.retail_store s ON s.company_id=x.company_id AND s.id=x.store_id
      JOIN public.order_item i ON i.company_id=o.company_id AND i.order_id=o.id
      WHERE o.status='CONFIRMED' ORDER BY o.number DESC LIMIT 200
    `;
    const history = await tx.$queryRaw<
      {
        id: string;
        store_id: string;
        order_id: string;
        store: string;
        number: number;
        reason: string;
        debt_reduction_cents: bigint;
        refund_cents: bigint;
        credit_cents: bigint;
        credit_available: string;
        product_condition: string | null;
        received_on: string | null;
      }[]
    >`
      SELECT r.id,s.id AS store_id,o.id AS order_id,s.name AS store,o.number,r.reason,
        r.debt_reduction_cents,r.refund_cents,r.credit_cents,r.product_condition,r.received_on::text,
        (r.credit_cents - coalesce((SELECT sum(a.amount_cents) FROM public.store_credit_application a WHERE a.return_id=r.id),0))::text AS credit_available
      FROM public.store_sale_return r JOIN public.sales_order o ON o.company_id=r.company_id AND o.id=r.order_id
      JOIN public.retail_store s ON s.company_id=o.company_id AND s.id=o.store_id
      ORDER BY r.created_at DESC,r.id LIMIT 100
    `;
    const pending = await tx.$queryRaw<
      { id: string; store_id: string; number: number; balance: bigint }[]
    >`
      SELECT o.id,o.store_id,o.number,erp_private.store_order_balance(o.id) AS balance
      FROM public.sales_order o WHERE o.store_id IS NOT NULL AND o.status='CONFIRMED'
        AND erp_private.store_order_balance(o.id)>0 ORDER BY o.number
    `;
    return {
      sales: sales.filter((s) => BigInt(s.remaining) > 0n),
      history,
      pending,
      manage: ctx.role === "OWNER" || ctx.role === "ADMIN",
    };
  });
}

export function saveCommercialReturn(
  actor: string,
  slug: string,
  form: FormData,
) {
  const data = z
    .object({
      request_id: id,
      order_id: id,
      quantity,
      reason: text,
      product_condition: z.enum(["AVAILABLE", "QUARANTINE"]),
      received_on: z.iso.date(),
      resolution: z.enum(["CREDIT", "REFUND"]),
      refund_source: z
        .enum(standardFundLocations.map(([key]) => key))
        .optional(),
    })
    .parse({
      ...Object.fromEntries(form),
      refund_source: form.get("refund_source") || undefined,
    });
  return companyTransaction(actor, slug, "members.write", async (tx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.record_commercial_return(
        ${data.request_id}::uuid,${data.order_id}::uuid,${data.quantity}::bigint,
        ${data.resolution},${data.refund_source ?? null}::public."FundLocation",${data.reason},
        ${data.product_condition},${data.received_on}::date)`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Venta de sucursal no disponible",
          "Datos de devolución inválidos",
          "La solicitud ya fue utilizada con otros datos",
          "El producto requiere unidades enteras",
          "La cantidad supera la venta pendiente de devolver",
          "Importe de devolución inválido",
          "Selecciona el origen del reembolso",
          "Indica la fecha y condición del producto devuelto",
          "La devolución no puede ser anterior a la venta",
          "El producto vencido debe ingresar a cuarentena",
          "Existencias compradas insuficientes para devolver",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}

export function saveCreditApplication(
  actor: string,
  slug: string,
  form: FormData,
) {
  const data = z
    .object({
      request_id: id,
      return_id: id,
      order_id: id,
      amount: positiveAmount,
    })
    .parse(Object.fromEntries(form));
  return companyTransaction(actor, slug, "members.write", async (tx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.apply_store_credit(
        ${data.request_id}::uuid,${data.return_id}::uuid,${data.order_id}::uuid,${data.amount}::bigint)`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Saldo a favor no disponible",
          "Selecciona otro pedido confirmado de la misma sucursal",
          "El importe supera el crédito o el saldo del pedido",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}
