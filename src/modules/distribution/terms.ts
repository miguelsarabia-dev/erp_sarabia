import "server-only";
import { z } from "zod";
import { audit, companyTransaction } from "@/shared/db/context";
import { amount, DomainError, id, positiveAmount } from "@/shared/validation";

const termsSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("FIXED"),
    store_id: id,
    product_id: id,
    price: positiveAmount,
  }),
  z.object({
    mode: z.literal("RETAIL"),
    store_id: id,
    product_id: id,
    price: positiveAmount,
    store_percent: amount
      .refine((value) => value < 10000n, "El porcentaje debe ser menor a 100%.")
      .transform(Number),
  }),
]);

export function consignmentTerms(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const manage = ctx.role === "OWNER" || ctx.role === "ADMIN";
    const stores = manage
      ? await tx.$queryRaw<
          { id: string; name: string }[]
        >`SELECT id,name FROM public.retail_store ORDER BY name`
      : [];
    const products = manage
      ? await tx.product.findMany({
          where: { active: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [];
    const terms = await tx.$queryRaw<
      {
        store_id: string;
        product_id: string;
        store: string;
        product: string;
        fixed_cents: bigint | null;
        retail_cents: bigint | null;
        store_basis_points: number | null;
      }[]
    >`
      SELECT t.store_id, t.product_id, s.name AS store, p.name AS product,
        t.fixed_cents, t.retail_cents, t.store_basis_points
      FROM public.consignment_terms t
      JOIN public.retail_store s ON s.company_id = t.company_id AND s.id = t.store_id
      JOIN public.product p ON p.company_id = t.company_id AND p.id = t.product_id
      ORDER BY s.name, p.name, s.id, p.id
    `;
    return { manage, stores, products, terms };
  });
}

export function saveConsignmentTerms(
  actor: string,
  slug: string,
  payload: unknown,
) {
  const data = termsSchema.parse(payload);
  const fixed = data.mode === "FIXED" ? data.price : null;
  const retail = data.mode === "RETAIL" ? data.price : null;
  const rate = data.mode === "RETAIL" ? data.store_percent : null;
  if (
    retail !== null &&
    rate !== null &&
    (retail * BigInt(10000 - rate) + 5000n) / 10000n === 0n
  )
    throw new DomainError(
      "El importe por unidad para Delight debe ser mayor a cero.",
    );
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const updated = await tx.$executeRaw`
      INSERT INTO public.consignment_terms(company_id,store_id,product_id,fixed_cents,retail_cents,store_basis_points)
      SELECT s.company_id,s.id,p.id,${fixed}::bigint,${retail}::bigint,${rate}::integer
      FROM public.retail_store s JOIN public.product p ON p.company_id = s.company_id
      WHERE s.id = ${data.store_id}::uuid AND s.company_id = ${ctx.companyId}::uuid
        AND p.id = ${data.product_id}::uuid AND p.active
      ON CONFLICT (company_id,store_id,product_id)
      DO UPDATE SET fixed_cents = excluded.fixed_cents, retail_cents = excluded.retail_cents,
        store_basis_points = excluded.store_basis_points
    `;
    if (!updated)
      throw new DomainError("Selecciona una sucursal y un producto activo.");
    await audit(tx, ctx, "consignment_terms.saved", data.store_id, {
      productId: data.product_id,
      fixedCents: fixed?.toString() ?? null,
      retailCents: retail?.toString() ?? null,
      storeBasisPoints: rate,
    });
  });
}
