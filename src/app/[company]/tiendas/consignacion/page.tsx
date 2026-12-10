import { randomUUID } from "node:crypto";
import Link from "next/link";
import {
  consignmentDeliveryAction,
  consignmentSaleAction,
  directStoreSaleAction,
  retailSellthroughAction,
} from "@/app/actions";
import { distributionStock } from "@/modules/distribution/transfers";
import { requireActor } from "@/modules/identity/service";
import { decimal } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function ConsignmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const { stores, lots, balances, canTransfer } = await distributionStock(
    actor.id,
    company,
  );
  return (
    <>
      <Link className="link" href={`/${company}/tiendas`}>
        Volver a tiendas
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Inventario en tiendas"
        description="Entregas y existencias por lote en cada sucursal."
      />
      <Notice message={message} />
      <Link className="link" href={`/${company}/tiendas/consignacion/acuerdos`}>
        Acuerdos de precio
      </Link>
      {canTransfer && stores.length > 0 && lots.length > 0 && (
        <Panel title="Registrar entrega o reposición">
          <form
            action={consignmentDeliveryAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Sucursal">
              <select name="store_id" required>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lote">
              <select name="lot_id" required>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de entrega">
              <Input name="delivered_on" type="date" required />
            </Field>
            <Submit>Registrar entrega</Submit>
          </form>
        </Panel>
      )}
      {canTransfer && stores.length > 0 && lots.length > 0 && (
        <Panel title="Reportar venta">
          <form
            action={consignmentSaleAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Sucursal">
              <select name="store_id" required>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lote">
              <select name="lot_id" required>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de venta">
              <Input name="sold_on" type="date" required />
            </Field>
            <Submit>Registrar venta</Submit>
          </form>
        </Panel>
      )}
      {canTransfer && stores.length > 0 && lots.length > 0 && (
        <Panel title="Registrar compra directa">
          <form
            action={directStoreSaleAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Sucursal">
              <select name="store_id" required>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lote">
              <select name="lot_id" required>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de entrega">
              <Input name="sold_on" type="date" required />
            </Field>
            <Submit>Registrar compra directa</Submit>
          </form>
        </Panel>
      )}
      {canTransfer && stores.length > 0 && lots.length > 0 && (
        <Panel title="Registrar salida al público">
          <form
            action={retailSellthroughAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Sucursal">
              <select name="store_id" required>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lote">
              <select name="lot_id" required>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de salida">
              <Input name="sold_on" type="date" required />
            </Field>
            <Submit>Registrar salida al público</Submit>
          </form>
        </Panel>
      )}
      <Panel title="Existencias en sucursales">
        {balances.length === 0 && (
          <Empty>Aún no hay existencias en consignación.</Empty>
        )}
        {balances.map((b) => (
          <div
            className="editor-body"
            key={JSON.stringify([b.store, b.name, b.code, b.mode])}
          >
            <strong>
              {b.store} · {b.name}
            </strong>
            <p>
              {b.mode === "DIRECT" ? "Compra directa" : "Consignación"} · Lote{" "}
              {b.code} · {decimal(BigInt(b.quantity_milli), 3)} {b.unit} ·
              Caduca el {b.expires_on}
            </p>
          </div>
        ))}
      </Panel>
    </>
  );
}
