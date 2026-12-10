import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import {
  fundLocations,
  standardFundLocations,
  usesSimpleFinance,
} from "@/modules/funds/locations";
import { companyTransaction } from "@/shared/db/context";
import { localInstant } from "@/shared/dates";
import { DomainError, id, positiveAmount, text } from "@/shared/validation";

export function receiptOptions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    if (
      !usesSimpleFinance(ctx.slug) ||
      !["OWNER", "ADMIN", "SALES"].includes(ctx.role)
    )
      return [];
    return tx.$queryRaw<
      {
        store_id: string;
        store: string;
        id: string;
        number: number;
        balance: bigint;
      }[]
    >`
      SELECT s.id AS store_id, s.name AS store, o.id, o.number, b.balance
      FROM public.sales_order o JOIN public.retail_store s ON s.id = o.store_id AND s.company_id = o.company_id
      CROSS JOIN LATERAL (SELECT erp_private.store_order_balance(o.id) AS balance) b
      WHERE o.status = 'CONFIRMED' AND b.balance > 0 ORDER BY s.name,o.number
    `;
  });
}

export function saveStoreReceipt(actor: string, slug: string, form: FormData) {
  const data = z
    .object({
      request_id: id,
      store_id: id,
      amount: positiveAmount,
      paid_at: text,
      fund: z.enum(
        Object.keys(fundLocations) as [
          keyof typeof fundLocations,
          ...(keyof typeof fundLocations)[],
        ],
      ),
      applications: z
        .array(z.object({ orderId: id, amount: positiveAmount }))
        .min(1)
        .max(100),
    })
    .parse({
      request_id: form.get("request_id"),
      store_id: form.get("store_id"),
      amount: form.get("amount"),
      paid_at: form.get("paid_at"),
      fund: form.get("fund"),
      applications: [...form.entries()].flatMap(([key, value]) =>
        key.startsWith("apply:") && typeof value === "string" && value.trim()
          ? [{ orderId: key.slice(6), amount: value }]
          : [],
      ),
    });
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const paidAt = localInstant(data.paid_at, ctx.timezone);
    try {
      await tx.$queryRaw`SELECT erp_private.record_store_receipt(
        ${data.request_id}::uuid, ${data.store_id}::uuid, ${paidAt}::timestamptz,
        ${data.fund}::public."FundLocation", ${data.amount}::bigint,
        ARRAY[${Prisma.join(data.applications.map((a) => Prisma.sql`${a.orderId}::uuid`))}],
        ARRAY[${Prisma.join(data.applications.map((a) => Prisma.sql`${a.amount}::bigint`))}]
      )`;
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes("Payment exceeds balance"))
          throw new DomainError("Una aplicación supera el saldo del pedido.");
        for (const message of [
          "Sucursal no disponible",
          "El desglose debe coincidir con el importe recibido",
          "La solicitud ya fue utilizada con otros datos",
          "Todos los pedidos deben pertenecer a la misma sucursal",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}

export function custodySummary(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const balances = await tx.$queryRaw<
      { distributor_id: string; name: string; balance: bigint }[]
    >`
      SELECT * FROM erp_private.custody_balances(${ctx.companyId}::uuid) ORDER BY name
    `;
    const handoffs = await tx.$queryRaw<
      {
        id: string;
        destination: keyof typeof fundLocations;
        amount_cents: bigint;
        handed_at: Date;
      }[]
    >`
      SELECT id,destination,amount_cents,handed_at FROM public.custody_handoff ORDER BY handed_at DESC,id LIMIT 100
    `;
    return {
      balances,
      handoffs,
      manage: ctx.role === "OWNER" || ctx.role === "ADMIN",
    };
  });
}

export function saveCustodyHandoff(
  actor: string,
  slug: string,
  form: FormData,
) {
  const data = z
    .object({
      request_id: id,
      distributor_id: id,
      amount: positiveAmount,
      handed_at: text,
      destination: z.enum(standardFundLocations.map(([key]) => key)),
    })
    .parse(Object.fromEntries(form));
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.record_custody_handoff(
        ${data.request_id}::uuid,${data.distributor_id}::uuid,
        ${data.destination}::public."FundLocation",${data.amount}::bigint,
        ${localInstant(data.handed_at, ctx.timezone)}::timestamptz
      )`;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("La entrega supera el saldo en custodia")
      )
        throw new DomainError("La entrega supera el saldo en custodia.");
      throw error;
    }
  });
}

export function storeReceiptHistory(actor: string, slug: string) {
  return companyTransaction(
    actor,
    slug,
    "read",
    (tx) =>
      tx.$queryRaw<
        {
          id: string;
          store: string;
          paid_at: Date;
          destination: keyof typeof fundLocations;
          amount_cents: bigint;
          reversal_reason: string | null;
          applications: { order: number; cents: string }[];
        }[]
      >`
      SELECT r.id, s.name AS store, r.paid_at, r.destination, r.amount_cents,
        x.reason AS reversal_reason, coalesce((
          SELECT jsonb_agg(jsonb_build_object('order', o.number,'cents',p.amount_cents::text) ORDER BY o.number)
          FROM public.store_receipt_application a
          JOIN public.payment p ON p.company_id=a.company_id AND p.id=a.payment_id
          JOIN public.sales_order o ON o.company_id=p.company_id AND o.id=p.order_id
          WHERE a.company_id=r.company_id AND a.receipt_id=r.id
        ),'[]'::jsonb) AS applications
      FROM public.store_receipt r JOIN public.retail_store s ON s.company_id=r.company_id AND s.id=r.store_id
      LEFT JOIN public.store_receipt_reversal x ON x.company_id=r.company_id AND x.receipt_id=r.id
      ORDER BY r.paid_at DESC,r.id LIMIT 100
    `,
  );
}

export function reverseStoreReceipt(
  actor: string,
  slug: string,
  form: FormData,
) {
  const data = z
    .object({ receipt_id: id, reason: text })
    .parse(Object.fromEntries(form));
  return companyTransaction(actor, slug, "members.write", async (tx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.reverse_store_receipt(${data.receipt_id}::uuid,${data.reason})`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Recibo no disponible",
          "El recibo ya fue revertido",
          "El pedido tiene una devolución liquidada",
          "La reversión dejaría un saldo negativo en custodia",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}
