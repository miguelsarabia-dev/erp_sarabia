import "server-only";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { sellableUnitValues, skuPrefix } from "./catalog";
import { text, id, amount, must } from "@/shared/validation";
import { companyTransaction, audit } from "@/shared/db/context";
export const productSchema = z.object({
  id: id.optional(),
  name: text,
  unit: z.enum(sellableUnitValues, {
    error: "Selecciona una unidad vendible del catálogo.",
  }),
  allows_fractional: z.boolean(),
  price_cents: amount,
  active: z.boolean().default(true),
});
export function listProducts(
  actor: string,
  slug: string,
  search = "",
  page = 1,
) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.product.findMany({
      where: { name: { contains: search, mode: "insensitive" } },
      orderBy: { name: "asc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
export function saveProduct(actor: string, slug: string, input: unknown) {
  const { id: recordId, ...data } = productSchema.parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    if (recordId) must(await tx.product.findFirst({ where: { id: recordId } }));
    const record = recordId
      ? await tx.product.update({
          where: { company_id_id: { company_id: ctx.companyId, id: recordId } },
          data,
        })
      : await tx.product.create({
          data: {
            ...data,
            sku: `${skuPrefix(data.name)}-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
            company_id: ctx.companyId,
          },
        });
    await audit(
      tx,
      ctx,
      recordId ? "product.updated" : "product.created",
      record.id,
    );
    return record;
  });
}
