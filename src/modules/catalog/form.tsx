import type { Product } from "@/generated/prisma/client";
import { productAction } from "@/app/actions";
import { decimal } from "@/shared/money";
import { Field, Input, Toggle } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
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
        <Field label="SKU">
          <Input name="sku" defaultValue={product?.sku} required />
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
        <Field label="Unidad vendible" hint="Por ejemplo: pieza, paquete o kg.">
          <Input name="unit" defaultValue={product?.unit ?? "pieza"} required />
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
