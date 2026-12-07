import { supplierAction } from "@/app/actions";
import type { Supplier } from "@/generated/prisma/client";
import { Field, Input, Textarea, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export function SupplierForm({
  slug,
  supplier,
}: {
  slug: string;
  supplier?: Supplier;
}) {
  return (
    <form action={supplierAction.bind(null, slug)}>
      <input type="hidden" name="id" value={supplier?.id ?? ""} />
      <div className="form-grid">
        <Field label="Nombre del proveedor">
          <Input
            name="name"
            defaultValue={supplier?.name}
            maxLength={200}
            required
          />
        </Field>
        <Field label="Tipo de proveedor">
          <Input
            name="category"
            defaultValue={supplier?.category}
            placeholder="Nuez, empaques, servicios…"
            maxLength={200}
          />
        </Field>
        <Field label="Persona de contacto">
          <Input
            name="contact"
            defaultValue={supplier?.contact}
            maxLength={200}
          />
        </Field>
        <Field label="RFC">
          <Input name="tax_id" defaultValue={supplier?.tax_id} maxLength={30} />
        </Field>
        <Field label="Correo electrónico">
          <Input name="email" type="email" defaultValue={supplier?.email} />
        </Field>
        <Field label="Teléfono">
          <Input name="phone" defaultValue={supplier?.phone} />
        </Field>
        <Field label="Dirección">
          <Input name="address" defaultValue={supplier?.address} />
        </Field>
        <div className="wide">
          <Field label="Notas">
            <Textarea name="notes" defaultValue={supplier?.notes} />
          </Field>
        </div>
        <Toggle
          name="active"
          label="Proveedor activo"
          checked={supplier?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{supplier ? "Guardar cambios" : "Crear proveedor"}</Submit>
      </div>
    </form>
  );
}
