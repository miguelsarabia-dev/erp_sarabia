import "server-only";
import { z } from "zod";
import { companyTransaction, audit } from "@/shared/db/context";
import { id, text, optionalText, must } from "@/shared/validation";

export const supplierSchema = z.object({
  id: id.optional(),
  name: text,
  category: z.string().trim().max(200).default(""),
  contact: z.string().trim().max(200).default(""),
  email: z.union([z.email(), z.literal("")]).default(""),
  phone: z.string().trim().max(200).default(""),
  tax_id: z.string().trim().max(30).default(""),
  address: optionalText,
  notes: optionalText,
  active: z.boolean().default(true),
});
export function saveSupplier(actor: string, slug: string, input: unknown) {
  const { id: recordId, ...data } = supplierSchema.parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const before = recordId
      ? must(await tx.supplier.findFirst({ where: { id: recordId } }))
      : null;
    const record = recordId
      ? await tx.supplier.update({
          where: { company_id_id: { company_id: ctx.companyId, id: recordId } },
          data,
        })
      : await tx.supplier.create({
          data: { ...data, company_id: ctx.companyId, created_by: actor },
        });
    await audit(
      tx,
      ctx,
      recordId ? "supplier.updated" : "supplier.created",
      record.id,
      {
        before: before
          ? {
              name: before.name,
              active: before.active,
              category: before.category,
            }
          : null,
        after: data,
      },
    );
    return record;
  });
}
export function listSuppliers(
  actor: string,
  slug: string,
  search = "",
  page = 1,
) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.supplier.findMany({
      where: {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { category: { contains: search, mode: "insensitive" } },
        ],
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
export function supplierOptions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.supplier.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, active: true },
    }),
  );
}
