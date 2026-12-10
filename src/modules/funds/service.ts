import "server-only";
import { z } from "zod";
import type { FundLocation, Prisma } from "@/generated/prisma/client";
import {
  audit,
  companyTransaction,
  type CompanyContext,
  type Tx,
} from "@/shared/db/context";
import { DomainError, id } from "@/shared/validation";
import {
  standardFundLocations,
  usesSimpleFinance,
  type FundFilter,
} from "./locations";

export const fundLocationInput = z
  .union(
    [
      z.enum(standardFundLocations.map(([key]) => key as FundLocation)),
      z.literal(""),
    ],
    {
      error: "Selecciona una opción de dinero válida.",
    },
  )
  .optional()
  .transform((value) => value || null);

export function requireAccountFinance(slug: string) {
  if (usesSimpleFinance(slug))
    throw new DomainError(
      "Esta empresa registra el origen y destino del dinero en Gastos y Pagos.",
    );
}

export function linkedLauraMembership(actor: string, slug: string) {
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    const company = await tx.company.findUniqueOrThrow({
      where: { id: ctx.companyId },
      select: { laura_membership_id: true },
    });
    return company.laura_membership_id;
  });
}

export function saveLauraMembership(
  actor: string,
  slug: string,
  input: unknown,
) {
  const membershipId = z.union([id, z.literal("")]).parse(input) || null;
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    if (!usesSimpleFinance(ctx.slug))
      throw new DomainError("Configuración no disponible.");
    const [before] = await tx.$queryRaw<
      { laura_membership_id: string | null }[]
    >`
      SELECT laura_membership_id FROM public.company WHERE id = ${ctx.companyId}::uuid FOR UPDATE
    `;
    if (before.laura_membership_id === membershipId) return;
    if (membershipId) {
      const members = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM public.membership
        WHERE id = ${membershipId}::uuid AND company_id = ${ctx.companyId}::uuid
          AND active AND role <> 'OWNER' FOR NO KEY UPDATE
      `;
      if (!members.length)
        throw new DomainError(
          "Selecciona un usuario activo distinto de Miguel.",
        );
    }
    await tx.company.update({
      where: { id: ctx.companyId },
      data: { laura_membership_id: membershipId },
    });
    await audit(tx, ctx, "company.laura_membership_updated", ctx.companyId, {
      before: before.laura_membership_id,
      after: membershipId,
    });
  });
}

export async function historicalFundLocations(tx: Tx, ctx: CompanyContext) {
  const rows = usesSimpleFinance(ctx.slug)
    ? await tx.$queryRaw<{ account_id: string; location: FundLocation }[]>`
        SELECT account_id, location FROM erp_private.historical_fund_locations(${ctx.companyId}::uuid)
      `
    : [];
  return new Map(
    rows.map(({ account_id, location }) => [account_id, location]),
  );
}

export function movementFundLocation(
  movement: { fund_location: FundLocation | null; account_id: string | null },
  history: ReadonlyMap<string, FundLocation>,
) {
  return (
    movement.fund_location ?? history.get(movement.account_id ?? "") ?? null
  );
}

export function fundLocationWhere(
  filter: FundFilter,
  history: ReadonlyMap<string, FundLocation>,
): Prisma.PaymentWhereInput & Prisma.ExpenseWhereInput {
  if (!filter) return {};
  const accountIds = Array.from(history.entries())
    .filter(([, location]) => filter === "unclassified" || filter === location)
    .map(([id]) => id);
  if (filter === "unclassified") {
    if (!accountIds.length) return { fund_location: null };
    return {
      fund_location: null,
      OR: [{ account_id: null }, { account_id: { notIn: accountIds } }],
    };
  }
  return {
    OR: [
      { fund_location: filter },
      { fund_location: null, account_id: { in: accountIds } },
    ],
  };
}
