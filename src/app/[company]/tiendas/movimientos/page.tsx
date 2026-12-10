import { companyContext } from "@/modules/companies/service";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { resolveStoreLossAction, storeAdjustmentAction } from "@/app/actions";
import { adjustmentHistory } from "@/modules/distribution/adjustments";
import { distributionStock } from "@/modules/distribution/transfers";
import { requireActor } from "@/modules/identity/service";
import { decimal, money } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

const labels: Record<string, string> = {
  RETURN_AVAILABLE: "Devolución a almacén",
  RETURN_QUARANTINE: "Devolución a cuarentena",
  LOSS: "Merma",
};

export default async function StoreMovements({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const [{ stores, lots, canTransfer }, history, ctx] = await Promise.all([
    distributionStock(actor.id, company),
    adjustmentHistory(actor.id, company),
    companyContext(actor.id, company),
  ]);
  return (
    <>
      <Link href={`/${company}/tiendas`} className="link">
        Volver a tiendas
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Devoluciones y mermas"
        description="Movimientos de producto por sucursal y lote."
      />
      <Notice message={message} />
      <Link className="link" href={`/${company}/tiendas/devoluciones`}>
        Devoluciones de ventas
      </Link>
      {canTransfer && stores.length > 0 && lots.length > 0 && (
        <Panel title="Registrar movimiento físico">
          <form
            action={storeAdjustmentAction.bind(null, company)}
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
            <Field label="Modalidad">
              <select name="mode">
                <option value="CONSIGNMENT">Consignación</option>
                <option value="DIRECT">Compra directa</option>
              </select>
            </Field>
            <Field label="Movimiento">
              <select name="kind">
                <option value="LOSS">Merma por daño o caducidad</option>
                <option value="RETURN_AVAILABLE">
                  Devolución de consignación a almacén
                </option>
                <option value="RETURN_QUARANTINE">
                  Devolución de consignación a cuarentena
                </option>
              </select>
            </Field>
            <Field label="Cantidad">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha">
              <Input name="occurred_on" type="date" required />
            </Field>
            <Field label="Motivo">
              <Input name="reason" maxLength={200} required />
            </Field>
            <Submit>Registrar movimiento</Submit>
          </form>
        </Panel>
      )}
      <Panel title="Historial de movimientos">
        {history.length === 0 && (
          <Empty>No hay devoluciones ni mermas registradas.</Empty>
        )}
        {history.map((x) => (
          <div key={x.id} className="editor-body">
            <strong>
              {x.store} · {labels[x.kind]}
            </strong>
            <p>
              {x.occurred_on} · {x.product} · {x.lot} ·{" "}
              {decimal(x.quantity_milli, 3)}
            </p>
            <p>{x.reason}</p>
            {x.kind === "LOSS" &&
              x.mode === "CONSIGNMENT" &&
              (x.resolved_cents !== null ? (
                <p>
                  {x.resolved_cents > 0n
                    ? `Cargo a la tienda: ${money(x.resolved_cents)}`
                    : "Pérdida a cargo de Delight"}
                  {x.resolution_reason && ` · ${x.resolution_reason}`}
                </p>
              ) : ctx.role === "OWNER" || ctx.role === "ADMIN" ? (
                <form
                  action={resolveStoreLossAction.bind(null, company)}
                  className="grid gap-3 max-w-lg"
                >
                  <input type="hidden" name="adjustment_id" value={x.id} />
                  <Field label="Resolución">
                    <select name="decision">
                      <option value="ABSORB">Delight absorbe la pérdida</option>
                      <option value="CHARGE">Hacer un cargo a la tienda</option>
                    </select>
                  </Field>
                  <Field label="Importe (solo si se cobra)">
                    <Input name="charge" inputMode="decimal" />
                  </Field>
                  <Field label="Motivo de la resolución">
                    <Input name="reason" maxLength={200} required />
                  </Field>
                  <Submit>Autorizar resolución</Submit>
                </form>
              ) : (
                <p>Pendiente de resolución</p>
              ))}
          </div>
        ))}
      </Panel>
    </>
  );
}
