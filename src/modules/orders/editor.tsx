"use client";
import { useState } from "react";
import { orderAction } from "@/app/actions";
import { cents, milli, lineTotal, money, orderTotals } from "@/shared/money";
import { Input, Select, Field, Textarea } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
import { Submit } from "@/shared/ui/submit";
type ProductOption = {
  id: string;
  name: string;
  unit: string;
  price: string;
  fractional: boolean;
};
type Line = {
  key: string;
  product_id: string;
  quantity: string;
  price: string;
};
export function OrderEditor({
  slug,
  products,
  customers,
  initial,
}: {
  slug: string;
  products: ProductOption[];
  customers: { id: string; name: string }[];
  initial?: {
    id: string;
    version: number;
    customer_id: string;
    discount: string;
    shipping: string;
    notes: string;
    items: Omit<Line, "key">[];
  };
}) {
  const makeLine = (): Line => ({
    key: crypto.randomUUID(),
    product_id: products[0]?.id ?? "",
    quantity: "1",
    price: products[0]?.price ?? "0.00",
  });
  const [lines, setLines] = useState<Line[]>(() =>
    initial
      ? initial.items.map((line, i) => ({ ...line, key: String(i) }))
      : [
          {
            key: "initial",
            product_id: products[0]?.id ?? "",
            quantity: "1",
            price: products[0]?.price ?? "0.00",
          },
        ],
  );
  const [discount, setDiscount] = useState(initial?.discount ?? "0.00");
  const [shipping, setShipping] = useState(initial?.shipping ?? "0.00");
  function change(
    key: string,
    field: "product_id" | "quantity" | "price",
    value: string,
  ) {
    setLines((current) =>
      current.map((l) =>
        l.key === key
          ? {
              ...l,
              [field]: value,
              ...(field === "product_id"
                ? {
                    price:
                      products.find((p) => p.id === value)?.price ?? "0.00",
                  }
                : {}),
            }
          : l,
      ),
    );
  }
  function total(line: Line) {
    try {
      return lineTotal(cents(line.price), milli(line.quantity));
    } catch {
      return 0n;
    }
  }
  let subtotal = 0n;
  let grand = 0n;
  let invalid = "";
  try {
    const result = orderTotals(
      lines.map(total),
      cents(discount),
      cents(shipping),
    );
    subtotal = result.subtotal;
    grand = result.total;
  } catch (error) {
    invalid = (error as Error).message;
  }
  return (
    <form action={orderAction.bind(null, slug)}>
      <input type="hidden" name="id" value={initial?.id ?? ""} />
      <input type="hidden" name="version" value={initial?.version ?? 0} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(
          lines.map(({ product_id, quantity, price }) => ({
            product_id,
            quantity,
            price,
          })),
        )}
      />
      <div className="form-grid mb-7">
        <Field label="Cliente">
          <Select
            name="customer_id"
            defaultValue={initial?.customer_id ?? customers[0]?.id}
            required
          >
            <option value="">Selecciona un cliente</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notas del pedido">
          <Textarea
            name="notes"
            defaultValue={initial?.notes}
            className="!min-h-10"
          />
        </Field>
      </div>
      <h2>Productos del pedido</h2>
      {lines.map((line, i) => {
        const p = products.find((p) => p.id === line.product_id);
        return (
          <div className="order-line" key={line.key}>
            <Field label={`Producto ${i + 1}`}>
              <Select
                value={line.product_id}
                onChange={(e) => change(line.key, "product_id", e.target.value)}
                required
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.unit}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cantidad">
              <Input
                aria-label={`Cantidad ${i + 1}`}
                type="number"
                value={line.quantity}
                onChange={(e) => change(line.key, "quantity", e.target.value)}
                min={p?.fractional ? "0.001" : "1"}
                step={p?.fractional ? "0.001" : "1"}
                required
              />
            </Field>
            <Field label="Precio MXN">
              <Input
                aria-label={`Precio ${i + 1}`}
                type="number"
                value={line.price}
                onChange={(e) => change(line.key, "price", e.target.value)}
                min="0"
                step="0.01"
                required
              />
            </Field>
            <div className="pb-3 text-right text-sm">{money(total(line))}</div>
            <Button
              type="button"
              variant="ghost"
              aria-label={`Quitar producto ${i + 1}`}
              disabled={lines.length === 1}
              onClick={() => setLines(lines.filter((l) => l.key !== line.key))}
            >
              ×
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        disabled={!products.length || lines.length >= 100}
        onClick={() => setLines([...lines, makeLine()])}
      >
        ＋ Agregar producto
      </Button>
      <div className="form-grid mt-7">
        <Field label="Descuento fijo (MXN)">
          <Input
            name="discount"
            type="number"
            min="0"
            step="0.01"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            required
          />
        </Field>
        <Field label="Envío (MXN)">
          <Input
            name="shipping"
            type="number"
            min="0"
            step="0.01"
            value={shipping}
            onChange={(e) => setShipping(e.target.value)}
            required
          />
        </Field>
      </div>
      <div className="order-totals mt-6">
        <div>
          <span>Subtotal</span>
          <span>{money(subtotal)}</span>
        </div>
        <div className="order-total">
          <span>Total MXN</span>
          <span>{money(grand)}</span>
        </div>
      </div>
      {invalid ? (
        <p role="alert" className="text-destructive mt-4">
          {invalid}
        </p>
      ) : null}
      <div className="form-actions">
        <Submit>Guardar borrador</Submit>
        <span className="text-xs text-[#929b8b]">
          Podrás revisarlo antes de confirmar.
        </span>
      </div>
    </form>
  );
}
