import { randomUUID } from "node:crypto";
import {
  employeeAction,
  laborPaymentAction,
  cancelLaborPaymentAction,
} from "@/app/actions";
import { Field, Input, Select, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { FundSelect } from "@/modules/funds/fields";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { expenseResponsibles } from "@/modules/expenses/catalog";
import { localInput } from "@/shared/dates";
import { decimal, money } from "@/shared/money";
export function EmployeeForm({
  slug,
  employee,
}: {
  slug: string;
  employee?: { id: string; name: string; active: boolean };
}) {
  return (
    <form action={employeeAction.bind(null, slug)}>
      <input type="hidden" name="id" value={employee?.id ?? ""} />
      <div className="form-grid">
        <Field label="Nombre del empleado">
          <Input
            name="name"
            defaultValue={employee?.name}
            maxLength={200}
            required
          />
        </Field>
        <Toggle
          name="active"
          label="Empleado activo"
          checked={employee?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{employee ? "Guardar empleado" : "Agregar empleado"}</Submit>
      </div>
    </form>
  );
}
export function LaborPaymentForm({
  slug,
  timezone,
  employeeId,
  start,
  end,
  entries,
  total,
  accounts,
}: {
  slug: string;
  timezone: string;
  employeeId: string;
  start: string;
  end: string;
  entries: { id: string }[];
  total: bigint;
  accounts: { id: string; name: string; active: boolean }[];
}) {
  return (
    <form action={laborPaymentAction.bind(null, slug)}>
      <input type="hidden" name="employee_id" value={employeeId} />
      <input type="hidden" name="start" value={start} />
      <input type="hidden" name="end" value={end} />
      <input type="hidden" name="idempotency_key" value={randomUUID()} />
      <input type="hidden" name="expected_total" value={decimal(total)} />
      {entries.map((entry) => (
        <input key={entry.id} type="hidden" name="entry_ids" value={entry.id} />
      ))}
      <p className="subtitle mb-4">
        Se pagarán {entries.length} registros pendientes por {money(total)}. El
        pago creará un gasto de Mano de obra con la fecha y el origen indicados.
      </p>
      <div className="form-grid">
        <Field label={`Fecha y hora de pago · ${timezone}`}>
          <Input
            name="spent_at"
            type="datetime-local"
            defaultValue={localInput(new Date(), timezone)}
            required
          />
        </Field>
        <Field label="Responsable del pago">
          <Select name="responsible" defaultValue="" required>
            <option value="" disabled>
              Selecciona un responsable
            </option>
            {expenseResponsibles.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        </Field>
        {usesSimpleFinance(slug) ? (
          <FundSelect
            label="Origen del dinero"
            placeholder="Selecciona el origen del dinero"
          />
        ) : (
          <Field label="Cuenta o efectivo de origen">
            <Select name="account_id" defaultValue="" required>
              <option value="" disabled>
                Selecciona el origen del dinero
              </option>
              {accounts
                .filter((account) => account.active)
                .map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
      </div>
      <div className="form-actions">
        <Submit>Registrar pago y gasto</Submit>
      </div>
    </form>
  );
}
export function CancelLaborPaymentForm({
  slug,
  paymentId,
  start,
  end,
}: {
  slug: string;
  paymentId: string;
  start: string;
  end: string;
}) {
  return (
    <form action={cancelLaborPaymentAction.bind(null, slug)}>
      <input type="hidden" name="payment_id" value={paymentId} />
      <input type="hidden" name="start" value={start} />
      <input type="hidden" name="end" value={end} />
      <p className="subtitle mb-4">
        Anular desactiva el gasto y devuelve los trabajos a pendientes. Después
        puedes corregirlos y generar otro corte.
      </p>
      <Field label="Motivo de anulación">
        <Input name="reason" required maxLength={200} />
      </Field>
      <div className="form-actions">
        <Submit variant="destructive">Anular corte y gasto</Submit>
      </div>
    </form>
  );
}
