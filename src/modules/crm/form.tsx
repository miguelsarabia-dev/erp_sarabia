import { customerAction } from "@/app/actions";
import type { Customer } from "@/generated/prisma/client";
import { Field, Input, Textarea, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export function CustomerForm({
  slug,
  customer,
}: {
  slug: string;
  customer?: Customer;
}) {
  return (
    <form action={customerAction.bind(null, slug)}>
      <input type="hidden" name="id" value={customer?.id ?? ""} />
      <div className="form-grid">
        <Field label="Nombre del cliente">
          <Input
            name="name"
            defaultValue={customer?.name}
            maxLength={200}
            required
          />
        </Field>
        <Field label="Correo electrónico">
          <Input name="email" type="email" defaultValue={customer?.email} />
        </Field>
        <Field label="Teléfono">
          <Input name="phone" defaultValue={customer?.phone} />
        </Field>
        <Field label="Dirección">
          <Input name="address" defaultValue={customer?.address} />
        </Field>
        <div className="wide">
          <Field label="Notas">
            <Textarea name="notes" defaultValue={customer?.notes} />
          </Field>
        </div>
        <Toggle
          name="active"
          label="Cliente activo"
          checked={customer?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{customer ? "Guardar cambios" : "Crear cliente"}</Submit>
      </div>
    </form>
  );
}
