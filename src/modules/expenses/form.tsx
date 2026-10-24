import type { Expense } from "@/generated/prisma/client";
import { expenseAction } from "@/app/actions";
import { decimal } from "@/shared/money";
import { localInput } from "@/shared/dates";
import { Input, Field, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export function ExpenseForm({
  slug,
  timezone,
  expense,
}: {
  slug: string;
  timezone: string;
  expense?: Expense;
}) {
  return (
    <form action={expenseAction.bind(null, slug)}>
      <input type="hidden" name="id" value={expense?.id ?? ""} />
      <div className="form-grid">
        <Field label="Concepto">
          <Input name="concept" defaultValue={expense?.concept} required />
        </Field>
        <Field label="Categoría">
          <Input
            name="category"
            defaultValue={expense?.category}
            placeholder="Ej. transporte"
            required
          />
        </Field>
        <Field label="Importe (MXN)">
          <Input
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            defaultValue={expense ? decimal(expense.amount_cents) : ""}
            required
          />
        </Field>
        <Field label={`Fecha y hora · ${timezone}`}>
          <Input
            name="spent_at"
            type="datetime-local"
            defaultValue={localInput(expense?.spent_at ?? new Date(), timezone)}
            required
          />
        </Field>
        <Field label="Responsable">
          <Input
            name="responsible"
            defaultValue={expense?.responsible}
            required
          />
        </Field>
        <Toggle
          name="active"
          label="Incluir en gastos activos"
          checked={expense?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{expense ? "Guardar corrección" : "Registrar gasto"}</Submit>
      </div>
    </form>
  );
}
