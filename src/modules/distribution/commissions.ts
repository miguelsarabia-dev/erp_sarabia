import "server-only";
import { z } from "zod";
import { companyTransaction } from "@/shared/db/context";
import {
  standardFundLocations,
  usesSimpleFinance,
} from "@/modules/funds/locations";
import { localInstant } from "@/shared/dates";
import { DomainError, id, positiveAmount, text } from "@/shared/validation";

export function commissions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => ({
    manage:
      usesSimpleFinance(ctx.slug) &&
      (ctx.role === "OWNER" || ctx.role === "ADMIN"),
    entries: await tx.$queryRaw<
      {
        distributor_id: string;
        name: string;
        generated: bigint;
        adjustments: bigint;
        paid: bigint;
      }[]
    >`
      SELECT * FROM erp_private.distributor_commission_balances(${ctx.companyId}::uuid) ORDER BY name
    `,
  }));
}

export function payCommission(actor: string, slug: string, form: FormData) {
  const data = z
    .object({
      request_id: id,
      distributor_id: id,
      amount: positiveAmount,
      paid_at: text,
      source: z.enum(standardFundLocations.map(([key]) => key)),
    })
    .parse(Object.fromEntries(form));
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    try {
      await tx.$queryRaw`SELECT erp_private.pay_distributor_commission(
        ${data.request_id}::uuid,${data.distributor_id}::uuid,${data.amount}::bigint,
        ${localInstant(data.paid_at, ctx.timezone)}::timestamptz,${data.source}::public."FundLocation")`;
    } catch (error) {
      if (error instanceof Error) {
        for (const message of [
          "Distribuidor no disponible",
          "Datos de liquidación inválidos",
          "El pago supera la comisión pendiente",
        ]) {
          if (error.message.includes(message)) throw new DomainError(message);
        }
      }
      throw error;
    }
  });
}
