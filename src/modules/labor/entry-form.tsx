"use client";
import { useState } from "react";
import { laborEntryAction } from "@/app/actions";
import { Field, Input, Select, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { cents, milli, money } from "@/shared/money";
import { defaultLaborRate, laborProducts, laborTotal } from "./domain";
export type EntryFormValue = {
  id: string;
  employee_id: string;
  worked_on: string;
  product: string;
  kilos: string;
  rate: string;
  active: boolean;
  notes: string;
};
export function LaborEntryForm({
  slug,
  employees,
  today,
  start,
  end,
  entry,
}: {
  slug: string;
  employees: { id: string; name: string; active: boolean }[];
  today: string;
  start: string;
  end: string;
  entry?: EntryFormValue;
}) {
  const [kilos, setKilos] = useState(entry?.kilos ?? "");
  const [rate, setRate] = useState(entry?.rate ?? defaultLaborRate);
  let total = "—";
  try {
    total = money(laborTotal(cents(rate), milli(kilos)));
  } catch {}
  return (
    <form action={laborEntryAction.bind(null, slug)}>
      <input type="hidden" name="id" value={entry?.id ?? ""} />
      <input type="hidden" name="start" value={start} />
      <input type="hidden" name="end" value={end} />
      <div className="form-grid">
        <Field label="Empleado">
          <Select
            name="employee_id"
            defaultValue={entry?.employee_id ?? ""}
            required
          >
            <option value="" disabled>
              Selecciona un empleado
            </option>
            {employees
              .filter((employee) =>
                entry ? employee.id === entry.employee_id : employee.active,
              )
              .map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                  {employee.active ? "" : " (inactivo)"}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Fecha de trabajo">
          <Input
            type="date"
            name="worked_on"
            defaultValue={entry?.worked_on ?? today}
            required
          />
        </Field>
        <Field label="Producto elaborado">
          <Select
            name="product"
            defaultValue={entry?.product ?? laborProducts[0]}
            required
          >
            {laborProducts.map((product) => (
              <option key={product}>{product}</option>
            ))}
          </Select>
        </Field>
        <Field label="Kilos elaborados">
          <Input
            type="number"
            name="kilos"
            value={kilos}
            onChange={(event) => setKilos(event.target.value)}
            step="0.001"
            min="0.001"
            required
          />
        </Field>
        <Field label="Pago por kilo (MXN)">
          <Input
            type="number"
            name="rate"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            step="0.01"
            min="0.01"
            required
          />
        </Field>
        <Field label="Total de mano de obra">
          <output className="input" aria-live="polite">
            {total}
          </output>
        </Field>
        <Field label="Notas del trabajo">
          <Input
            name="notes"
            defaultValue={entry?.notes ?? ""}
            maxLength={2000}
          />
        </Field>
        {entry ? (
          <Toggle
            name="active"
            label="Incluir este trabajo en el corte"
            checked={entry.active}
          />
        ) : (
          <input type="hidden" name="active" value="on" />
        )}
      </div>
      <div className="form-actions">
        <Submit>{entry ? "Guardar trabajo" : "Registrar trabajo"}</Submit>
      </div>
    </form>
  );
}
