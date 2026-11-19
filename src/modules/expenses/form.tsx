import type {
  Expense,
  ExpenseItem,
  FundLocation,
} from "@/generated/prisma/client";
import { expenseAction } from "@/app/actions";
import { decimal } from "@/shared/money";
import { localInput } from "@/shared/dates";
import { Input, Field, Select, Toggle } from "@/shared/ui/forms";
import { expenseCategories, expenseResponsibles } from "./catalog";
import { Submit } from "@/shared/ui/submit";
import { FundSelect } from "@/modules/funds/fields";
import { fundLabel, usesSimpleFinance } from "@/modules/funds/locations";
import { ExpenseEditor } from "./editor";
import type { ExpenseConceptOption } from "./domain";
export function ExpenseForm({
  slug,
  timezone,
  expense,
  accounts,
  concepts,
}: {
  slug: string;
  timezone: string;
  expense?: Expense & { origin: FundLocation | null; items: ExpenseItem[] };
  concepts: ExpenseConceptOption[];
  accounts: { id: string; name: string; type: string; active: boolean }[];
}) {
  const simple = usesSimpleFinance(slug);
  const legacy = expense && !expense.itemized;
  const fields = (
    <>
      <input type="hidden" name="id" value={expense?.id ?? ""} />
      <div className="form-grid">
        {legacy ? (
          <>
            <Field label="Concepto">
              <Input name="concept" defaultValue={expense?.concept} required />
            </Field>
            <Field label="Categoría">
              <Select
                name="category"
                defaultValue={expense?.category ?? ""}
                required
              >
                <option value="" disabled>
                  Selecciona una categoría
                </option>
                {expense &&
                  !expenseCategories.some(
                    (value) => value === expense.category,
                  ) && (
                    <option value={expense.category}>
                      {expense.category} (anterior)
                    </option>
                  )}
                {expenseCategories.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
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
          </>
        ) : null}
        <Field label={`Fecha y hora · ${timezone}`}>
          <Input
            name="spent_at"
            type="datetime-local"
            defaultValue={localInput(expense?.spent_at ?? new Date(), timezone)}
            required
          />
        </Field>
        <Field label="Responsable">
          <Select
            name="responsible"
            defaultValue={expense?.responsible ?? ""}
            required
          >
            <option value="" disabled>
              Selecciona un responsable
            </option>
            {expense &&
              !expenseResponsibles.some(
                (value) => value === expense.responsible,
              ) && (
                <option value={expense.responsible}>
                  {expense.responsible} (anterior)
                </option>
              )}
            {expenseResponsibles.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </Field>
        {simple ? (
          <FundSelect
            label="Origen del dinero"
            value={expense?.fund_location ?? ""}
            placeholder={
              expense
                ? `${fundLabel(expense.origin)} (histórico)`
                : "Selecciona el origen del dinero"
            }
            required={!expense || !!expense.fund_location}
          />
        ) : (
          <Field
            label="Cuenta o efectivo de origen"
            hint="Las compras con tarjeta de crédito incrementan su saldo pendiente de pago."
          >
            <Select
              name="account_id"
              defaultValue={expense?.account_id ?? ""}
              required={!expense || !!expense.account_id}
            >
              <option value="" disabled={!expense || !!expense.account_id}>
                {expense
                  ? "Sin cuenta (registro anterior)"
                  : "Selecciona el origen del dinero"}
              </option>
              {accounts
                .filter((a) => a.active || a.id === expense?.account_id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.active ? "" : " (inactiva)"}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {!simple && expense && !expense.account_id ? (
          <input
            type="hidden"
            name="payment_type"
            value={expense.payment_type ?? ""}
          />
        ) : null}
        <Toggle
          name="active"
          label="Incluir en gastos activos"
          checked={expense?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{expense ? "Guardar corrección" : "Registrar gasto"}</Submit>
      </div>
    </>
  );
  return legacy ? (
    <form action={expenseAction.bind(null, slug)}>{fields}</form>
  ) : (
    <ExpenseEditor
      slug={slug}
      concepts={concepts}
      initial={expense?.items.map((item) => ({
        concept_id: item.concept_id,
        quantity: decimal(item.quantity_milli, 3),
        price: decimal(item.price_cents),
      }))}
    >
      {fields}
    </ExpenseEditor>
  );
}
