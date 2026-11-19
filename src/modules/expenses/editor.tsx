"use client";
import { useActionState, useState, type ReactNode } from "react";
import { expenseAction, expenseConceptAction } from "@/app/actions";
import { Button } from "@/shared/ui/button";
import { Field, Input, Select } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { cents, milli, money } from "@/shared/money";
import { sellableUnits } from "@/modules/catalog/catalog";
import { expenseCategories } from "./catalog";
import {
  expenseLineTotal,
  expenseTotal,
  fractionalExpenseUnit,
  type ExpenseConceptOption,
} from "./domain";

type Line = {
  key: string;
  concept_id: string;
  quantity: string;
  price: string;
};
export function ExpenseEditor({
  slug,
  concepts,
  initial,
  children,
}: {
  slug: string;
  concepts: ExpenseConceptOption[];
  initial?: Omit<Line, "key">[];
  children: ReactNode;
}) {
  const [lines, setLines] = useState<Line[]>(() =>
    initial
      ? initial.map((line, i) => ({ ...line, key: String(i) }))
      : [{ key: "initial", concept_id: "", quantity: "1", price: "" }],
  );
  const [added, setAdded] = useState<ExpenseConceptOption[]>([]);
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const options = [
    ...concepts,
    ...added.filter((a) => !concepts.some((c) => c.id === a.id)),
  ].sort((a, b) => a.name.localeCompare(b.name, "es"));
  function change(
    key: string,
    field: "concept_id" | "quantity" | "price",
    value: string,
  ) {
    setLines((current) =>
      current.map((line) =>
        line.key === key ? { ...line, [field]: value } : line,
      ),
    );
  }
  const previews = lines.map((line) => {
    const concept = options.find((c) => c.id === line.concept_id);
    if (!concept || !line.quantity || !line.price)
      return { amount: null, error: "" };
    try {
      return {
        amount: expenseLineTotal(
          cents(line.price),
          milli(line.quantity),
          concept.unit,
        ),
        error: "",
      };
    } catch (e) {
      return { amount: null, error: (e as Error).message };
    }
  });
  const totals = previews.map((preview) => preview.amount);
  let error = previews.find((preview) => preview.error)?.error ?? "";
  let total: bigint | null = null;
  if (totals.every((value) => value !== null)) {
    try {
      total = expenseTotal(totals);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  return (
    <>
      {addingFor !== null ? (
        <NewConceptForm
          slug={slug}
          onCancel={() => setAddingFor(null)}
          onCreated={(concept) => {
            setAdded((current) => [...current, concept]);
            change(addingFor, "concept_id", concept.id);
            setAddingFor(null);
          }}
        />
      ) : null}
      <form action={expenseAction.bind(null, slug)}>
        <input
          type="hidden"
          name="items"
          value={JSON.stringify(
            lines.map(({ concept_id, quantity, price }) => ({
              concept_id,
              quantity,
              price,
            })),
          )}
        />
        <h3 className="mb-4">Conceptos del gasto</h3>
        {lines.map((line, i) => {
          const concept = options.find((c) => c.id === line.concept_id);
          const fractional = concept
            ? fractionalExpenseUnit(concept.unit)
            : false;
          return (
            <fieldset key={line.key} className="mb-4 rounded-lg border p-4">
              <legend className="px-1 text-sm">Renglón {i + 1}</legend>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <Field label={`Concepto ${i + 1}`}>
                  <Select
                    value={line.concept_id}
                    onChange={(e) =>
                      change(line.key, "concept_id", e.target.value)
                    }
                    required
                  >
                    <option value="" disabled>
                      Selecciona un concepto
                    </option>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label={`Cantidad ${i + 1}`}
                  hint={
                    concept
                      ? `${concept.category} · ${concept.unit}`
                      : undefined
                  }
                >
                  <Input
                    type="number"
                    min={fractional ? "0.001" : "1"}
                    step={fractional ? "0.001" : "1"}
                    value={line.quantity}
                    onChange={(e) =>
                      change(line.key, "quantity", e.target.value)
                    }
                    required
                  />
                </Field>
                <Field label={`Precio unitario ${i + 1} (MXN)`}>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={line.price}
                    onChange={(e) => change(line.key, "price", e.target.value)}
                    required
                  />
                </Field>
                <Field label={`Importe ${i + 1} (MXN)`}>
                  <output
                    className="input flex items-center"
                    aria-live="polite"
                  >
                    {totals[i] === null ? "—" : money(totals[i])}
                  </output>
                </Field>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={addingFor !== null}
                  onClick={() => setAddingFor(line.key)}
                >
                  Agregar concepto al catálogo
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Quitar renglón ${i + 1}`}
                  disabled={lines.length === 1 || addingFor === line.key}
                  onClick={() =>
                    setLines((current) =>
                      current.filter((l) => l.key !== line.key),
                    )
                  }
                >
                  Quitar renglón
                </Button>
              </div>
            </fieldset>
          );
        })}
        <Button
          type="button"
          variant="outline"
          disabled={lines.length >= 100}
          onClick={() =>
            setLines((current) => [
              ...current,
              {
                key: crypto.randomUUID(),
                concept_id: "",
                quantity: "1",
                price: "",
              },
            ])
          }
        >
          ＋ Agregar renglón
        </Button>
        <div className="order-totals my-6">
          <div className="order-total">
            <span>Importe total (MXN)</span>
            <output aria-label="Importe total (MXN)" aria-live="polite">
              {total === null ? "—" : money(total)}
            </output>
          </div>
        </div>
        {error ? (
          <p role="alert" className="mb-4 text-destructive">
            {error}
          </p>
        ) : null}
        {children}
      </form>
    </>
  );
}

function NewConceptForm({
  slug,
  onCreated,
  onCancel,
}: {
  slug: string;
  onCreated: (concept: ExpenseConceptOption) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState({ name: "", category: "", unit: "kg" });
  const [state, action, pending] = useActionState(
    async (
      previous: { message: string; concept?: ExpenseConceptOption },
      form: FormData,
    ) => {
      const result = await expenseConceptAction(slug, previous, form);
      if (result.concept) onCreated(result.concept);
      return result;
    },
    { message: "" },
  );
  return (
    <section
      className="rounded-lg border p-4 mb-5"
      aria-label="Agregar concepto al catálogo"
    >
      <h3 className="mb-3">Nuevo concepto del catálogo</h3>
      <form action={action}>
        <div className="form-grid">
          <Field label="Nombre del concepto">
            <Input
              name="name"
              maxLength={200}
              autoFocus
              required
              value={draft.name}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Categoría del concepto">
            <Select
              name="category"
              required
              value={draft.category}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  category: event.target.value,
                }))
              }
            >
              <option value="" disabled>
                Selecciona una categoría
              </option>
              {expenseCategories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </Select>
          </Field>
          <Field label="Unidad del concepto">
            <Select
              name="unit"
              required
              value={draft.unit}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  unit: event.target.value,
                }))
              }
            >
              {sellableUnits.map((unit) => (
                <option key={unit.value} value={unit.value}>
                  {unit.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="form-actions">
          <Submit>Guardar concepto</Submit>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        </div>
        {state.message && !state.concept ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {state.message}
          </p>
        ) : null}
      </form>
    </section>
  );
}
