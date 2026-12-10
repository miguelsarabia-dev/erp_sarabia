import "server-only";
import { z } from "zod";
import { audit, companyTransaction } from "@/shared/db/context";
import { DomainError, id, optionalText, text } from "@/shared/validation";

type Store = {
  id: string;
  name: string;
  address: string;
  customer: string;
  distributor: string;
  distributor_id: string;
  default_mode: "CONSIGNMENT" | "DIRECT";
};
type Option = { id: string; name: string };

export function distributionDirectory(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const manage = ctx.role === "OWNER" || ctx.role === "ADMIN";
    const stores = await tx.$queryRaw<Store[]>`
      SELECT s.id, s.name, s.address, s.default_mode, s.distributor_id,
        c.name AS customer, p.name AS distributor
      FROM public.retail_store s
      JOIN public.customer c ON c.company_id = s.company_id AND c.id = s.customer_id
      JOIN public.membership m ON m.company_id = s.company_id AND m.id = s.distributor_id
      JOIN public.profile p ON p.id = m.user_id
      ORDER BY s.name, s.id
    `;
    const distributors = manage
      ? await tx.$queryRaw<Option[]>`
      SELECT d.membership_id AS id, p.name FROM public.distributor d
      JOIN public.membership m ON m.company_id = d.company_id AND m.id = d.membership_id
      JOIN public.profile p ON p.id = m.user_id WHERE m.active ORDER BY p.name
    `
      : [];
    const members = manage
      ? await tx.$queryRaw<Option[]>`
      SELECT m.id, p.name FROM public.membership m
      JOIN public.profile p ON p.id = m.user_id
      WHERE m.company_id = ${ctx.companyId}::uuid AND m.active
        AND m.role IN ('OWNER', 'ADMIN', 'SALES') ORDER BY p.name
    `
      : [];
    return { manage, stores, distributors, members };
  });
}

export function saveDistributor(actor: string, slug: string, payload: unknown) {
  const data = z
    .object({
      membership_id: id,
      commission_basis_points: z.coerce.number().int().min(0).max(10000),
    })
    .parse(payload);
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const count = await tx.$executeRaw`
      INSERT INTO public.distributor(company_id, membership_id, commission_basis_points)
      SELECT company_id, id, ${data.commission_basis_points}::integer FROM public.membership
      WHERE id = ${data.membership_id}::uuid AND company_id = ${ctx.companyId}::uuid
        AND active AND role IN ('OWNER', 'ADMIN', 'SALES')
      ON CONFLICT (company_id, membership_id)
      DO UPDATE SET commission_basis_points = excluded.commission_basis_points
    `;
    if (!count) throw new DomainError("Selecciona un miembro activo.");
    await audit(tx, ctx, "distributor.saved", data.membership_id);
  });
}

export function createStore(actor: string, slug: string, payload: unknown) {
  const data = z
    .object({
      name: text,
      address: optionalText,
      distributor_id: id,
      default_mode: z.enum(["CONSIGNMENT", "DIRECT"]),
    })
    .parse(payload);
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const customer = await tx.customer.create({
      data: {
        company_id: ctx.companyId,
        name: data.name,
        address: data.address,
        created_by: actor,
      },
    });
    const [store] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO public.retail_store(company_id, customer_id, distributor_id, name, address, default_mode, created_by)
      SELECT ${ctx.companyId}::uuid, ${customer.id}::uuid, d.membership_id, ${data.name},
        ${data.address}, ${data.default_mode}, ${actor}::uuid
      FROM public.distributor d JOIN public.membership m ON m.company_id = d.company_id AND m.id = d.membership_id
      WHERE d.company_id = ${ctx.companyId}::uuid AND d.membership_id = ${data.distributor_id}::uuid AND m.active
      RETURNING id
    `;
    if (!store) throw new DomainError("Selecciona un distribuidor activo.");
    await audit(tx, ctx, "retail_store.created", store.id, {
      distributorId: data.distributor_id,
    });
  });
}

export function reassignStore(actor: string, slug: string, payload: unknown) {
  const data = z.object({ store_id: id, distributor_id: id }).parse(payload);
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const [previous] = await tx.$queryRaw<{ distributor_id: string }[]>`
      SELECT distributor_id FROM public.retail_store WHERE id = ${data.store_id}::uuid FOR UPDATE
    `;
    if (!previous) throw new DomainError("Tienda no disponible.");
    if (previous.distributor_id === data.distributor_id) return;
    const count = await tx.$executeRaw`
      UPDATE public.retail_store s SET distributor_id = d.membership_id
      FROM public.distributor d JOIN public.membership m ON m.company_id = d.company_id AND m.id = d.membership_id
      WHERE s.id = ${data.store_id}::uuid AND s.company_id = d.company_id
        AND d.membership_id = ${data.distributor_id}::uuid AND m.active
    `;
    if (!count) throw new DomainError("Selecciona un distribuidor activo.");
    await audit(tx, ctx, "retail_store.reassigned", data.store_id, {
      previousDistributorId: previous.distributor_id,
      distributorId: data.distributor_id,
    });
  });
}
