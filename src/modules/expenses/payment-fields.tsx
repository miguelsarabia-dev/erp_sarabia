"use client";
import { useState, type ReactNode } from "react";
import { Field, Input, Select } from "@/shared/ui/forms";

export function ExpensePaymentFields({
  paid = true,
  paidAt = "",
  children,
}: {
  paid?: boolean;
  paidAt?: string;
  children: ReactNode;
}) {
  const [isPaid, setPaid] = useState(paid);
  return (
    <>
      <Field label="Estado del pago">
        <Select
          name="paid"
          value={String(isPaid)}
          onChange={(event) => setPaid(event.target.value === "true")}
        >
          <option value="true">Pagado</option>
          <option value="false">Pendiente de pago</option>
        </Select>
      </Field>
      {isPaid ? (
        <>
          <Field
            label="Fecha y hora de pago"
            hint="Si se deja vacía, se usa la fecha del gasto."
          >
            <Input name="paid_at" type="datetime-local" defaultValue={paidAt} />
          </Field>
          {children}
        </>
      ) : (
        <p className="subtitle">
          El gasto quedará en cuentas por pagar. Selecciona un proveedor;
          registra el origen del dinero cuando lo liquides.
        </p>
      )}
    </>
  );
}
