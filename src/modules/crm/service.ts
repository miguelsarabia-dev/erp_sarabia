import "server-only";
import { z } from "zod";
import { text, optionalText, id, must } from "@/shared/validation";
import { companyTransaction, audit } from "@/shared/db/context";
export const customerSchema = z.object({
  id: id.optional(),
  name: text,
  email: z.union([z.email(), z.literal("")]),
  phone: optionalText,
  address: optionalText,
  notes: optionalText,
  active: z.boolean().default(true),
});
export function listCustomers(
  actor: string,
  slug: string,
  search = "",
  page = 1,
  user = "",
) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.customer.findMany({
      where: {
        name: { contains: search, mode: "insensitive" },
        ...(user ? { created_by: user === "unassigned" ? null : user } : {}),
      },
      orderBy: { name: "asc" },
      take: 200,
      skip: (page - 1) * 200,
    }),
  );
}
export function saveCustomer(actor: string, slug: string, input: unknown) {
  const { id: recordId, ...data } = customerSchema.parse(input);
  return companyTransaction(actor, slug, "sales.write", async (tx, ctx) => {
    if (recordId)
      must(await tx.customer.findFirst({ where: { id: recordId } }));
    const record = recordId
      ? await tx.customer.update({
          where: { company_id_id: { company_id: ctx.companyId, id: recordId } },
          data,
        })
      : await tx.customer.create({
          data: { ...data, company_id: ctx.companyId, created_by: actor },
        });
    await audit(
      tx,
      ctx,
      recordId ? "customer.updated" : "customer.created",
      record.id,
    );
    return record;
  });
}
