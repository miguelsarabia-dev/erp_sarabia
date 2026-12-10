import { randomUUID } from "node:crypto";
import Link from "next/link";
import { inventoryReceiptAction } from "@/app/actions";
import { companyContext } from "@/modules/companies/service";
import { warehouse } from "@/modules/distribution/inventory";
import { requireActor } from "@/modules/identity/service";
import { redirect } from "next/navigation";
import { decimal } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function WarehousePage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const ctx = await companyContext(actor.id, company);
  if (ctx.role !== "OWNER" && ctx.role !== "ADMIN")
    redirect(`/${company}/tiendas`);
  const { products, lots } = await warehouse(actor.id, company);

  return (
    <>
      <Link className="link" href={`/${company}/tiendas`}>
        Volver a tiendas
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Almacén"
        description="Entradas y existencias de producto terminado por lote."
      />
      <Notice message={message} />
      <Panel title="Registrar entrada">
        {products.length === 0 ? (
          <Empty>Da de alta un producto activo para registrar entradas.</Empty>
        ) : (
          <form
            action={inventoryReceiptAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Producto">
              <select name="product_id" required>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.unit}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lote">
              <Input name="lot_code" maxLength={200} required />
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de entrada">
              <Input name="received_on" type="date" required />
            </Field>
            <Field label="Caducidad">
              <Input name="expires_on" type="date" required />
            </Field>
            <Field label="Origen">
              <select name="origin" required>
                <option value="PURCHASE">Compra</option>
                <option value="PRODUCTION">Producción</option>
              </select>
            </Field>
            <Submit>Registrar entrada</Submit>
          </form>
        )}
      </Panel>
      <Panel title="Existencias por lote">
        {lots.length === 0 && <Empty>Aún no hay entradas de producto.</Empty>}
        {lots.map((lot) => (
          <div className="editor-body" key={lot.id}>
            <strong>
              {lot.product} · Lote {lot.code}
            </strong>
            <p>
              {decimal(BigInt(lot.quantity_milli), 3)} {lot.unit} · Caduca el{" "}
              {lot.expires_on}
            </p>
          </div>
        ))}
      </Panel>
    </>
  );
}
