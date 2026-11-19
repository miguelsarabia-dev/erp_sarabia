import "server-only";
import { companyTransaction, audit } from "@/shared/db/context";
import { expenseConceptSchema } from "./domain";

export function expenseConceptOptions(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", (tx) =>
    tx.expenseConcept.findMany({
      select: { id: true, name: true, category: true, unit: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
  );
}
export function saveExpenseConcept(
  actor: string,
  slug: string,
  input: unknown,
) {
  const data = expenseConceptSchema.parse(input);
  return companyTransaction(actor, slug, "cash.write", async (tx, ctx) => {
    const record = await tx.expenseConcept.create({
      data: { ...data, company_id: ctx.companyId, created_by: actor },
      select: { id: true, name: true, category: true, unit: true },
    });
    await audit(tx, ctx, "expense_concept.created", record.id, record);
    return record;
  });
}
