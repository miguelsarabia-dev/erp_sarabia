import type { Product } from "@/generated/prisma/client";
import { productAction } from "@/app/actions";
import { decimal } from "@/shared/money";
import { Field, Input, Select, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { sellableUnits } from "./catalog";
export function ProductForm({
  slug,
  product,
}: {
  slug: string;
  product?: Product;
}) {
  return (
    <form action={productAction.bind(null, slug)}>
      <input type="hidden" name="id" value={product?.id ?? ""} />
      <div className="form-grid">
        <Field label="Nombre del producto">
          <Input name="name" defaultValue={product?.name} required />
        </Field>
        <Field
          label="SKU"
          hint={
            product
              ? "El SKU se conserva al editar el producto."
              : "Se genera automáticamente al guardar a partir del nombre del producto."
          }
        >
          <Input
            aria-label="SKU"
            value={product?.sku ?? "Se generará automáticamente"}
            readOnly
          />
        </Field>
        <Field label="Precio por unidad (MXN)">
          <Input
            name="price_cents"
            type="number"
            min="0"
            step="0.01"
            defaultValue={product ? decimal(product.price_cents) : ""}
            required
          />
        </Field>
        <Field label="Unidad vendible">
          <Select name="unit" defaultValue={product?.unit ?? ""} required>
            <option value="" disabled>
              Selecciona una unidad
            </option>
            {product &&
            !sellableUnits.some((unit) => unit.value === product.unit) ? (
              <option value={product.unit} disabled>
                {product.unit} (elige una unidad del catálogo)
              </option>
            ) : null}
            {sellableUnits.map((unit) => (
              <option key={unit.value} value={unit.value}>
                {unit.label}
              </option>
            ))}
          </Select>
        </Field>
        <Toggle
          name="allows_fractional"
          label="Admite cantidades con hasta 3 decimales"
          checked={product?.allows_fractional ?? false}
        />
        <Toggle
          name="active"
          label="Producto activo"
          checked={product?.active ?? true}
        />
      </div>
      <div className="form-actions">
        <Submit>{product ? "Guardar cambios" : "Crear producto"}</Submit>
      </div>
    </form>
  );
}
