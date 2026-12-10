import { randomUUID } from "node:crypto";
import Link from "next/link";
import { commercialReturnAction, storeCreditAction } from "@/app/actions";
import { commercialReturns } from "@/modules/distribution/returns";
import { standardFundLocations } from "@/modules/funds/locations";
import { requireActor } from "@/modules/identity/service";
import { decimal, money } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function StoreReturnsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const { sales, history, pending, manage } = await commercialReturns(
    actor.id,
    company,
  );
  return (
    <>
      <Link className="link" href={`/${company}/tiendas/movimientos`}>
        Volver a movimientos
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Devoluciones de ventas"
        description="Reducciones de deuda, saldos a favor y reembolsos por sucursal."
      />
      <Notice message={message} />
      {manage && sales.length > 0 && (
        <Panel title="Autorizar devolución">
          <form
            action={commercialReturnAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Venta">
              <select name="order_id" required>
                {sales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.store} · #{s.number} · {s.product} ·{" "}
                    {decimal(BigInt(s.remaining), 3)} disponibles
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Cantidad devuelta">
              <Input name="quantity" inputMode="decimal" required />
            </Field>
            <Field label="Fecha de recepción">
              <Input type="date" name="received_on" required />
            </Field>
            <Field label="Condición del producto">
              <select name="product_condition" required>
                <option value="AVAILABLE">
                  Disponible para volver al almacén
                </option>
                <option value="QUARANTINE">Cuarentena</option>
              </select>
            </Field>
            <Field label="Resolver el importe ya pagado">
              <select name="resolution">
                <option value="CREDIT">Saldo a favor</option>
                <option value="REFUND">Reembolso</option>
              </select>
            </Field>
            <Field label="Origen del dinero (solo para reembolso)">
              <select name="refund_source" defaultValue="">
                <option value="">Selecciona un origen</option>
                {standardFundLocations.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Motivo">
              <Input name="reason" required maxLength={200} />
            </Field>
            <Submit>Registrar devolución</Submit>
          </form>
        </Panel>
      )}
      <Panel title="Historial de devoluciones">
        {history.length === 0 && (
          <Empty>No hay devoluciones comerciales registradas.</Empty>
        )}
        {history.map((r) => {
          const eligible = pending.filter(
            (o) => o.store_id === r.store_id && o.id !== r.order_id,
          );
          return (
            <details className="editor" key={r.id}>
              <summary>
                <strong>
                  {r.store} · Pedido #{r.number}
                </strong>
                <span>{r.reason}</span>
              </summary>
              <div className="editor-body grid gap-3">
                {r.received_on && (
                  <p>
                    Recepción: {r.received_on} ·{" "}
                    {r.product_condition === "AVAILABLE"
                      ? "Almacén disponible"
                      : "Cuarentena"}
                  </p>
                )}
                {r.debt_reduction_cents > 0n && (
                  <p>Reducción de deuda: {money(r.debt_reduction_cents)}</p>
                )}
                {r.refund_cents > 0n && (
                  <p>Reembolso registrado: {money(r.refund_cents)}</p>
                )}
                {r.credit_cents > 0n && (
                  <p>
                    Saldo a favor disponible:{" "}
                    {money(BigInt(r.credit_available))}
                  </p>
                )}
                {manage &&
                  BigInt(r.credit_available) > 0n &&
                  eligible.length > 0 && (
                    <form
                      action={storeCreditAction.bind(null, company)}
                      className="grid gap-3 max-w-lg"
                    >
                      <input
                        type="hidden"
                        name="request_id"
                        value={randomUUID()}
                      />
                      <input type="hidden" name="return_id" value={r.id} />
                      <Field label="Pedido que recibe el crédito">
                        <select name="order_id" required>
                          {eligible.map((o) => (
                            <option key={o.id} value={o.id}>
                              #{o.number} · {money(o.balance)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Importe a aplicar">
                        <Input name="amount" inputMode="decimal" required />
                      </Field>
                      <Submit>Aplicar saldo a favor</Submit>
                    </form>
                  )}
              </div>
            </details>
          );
        })}
      </Panel>
    </>
  );
}
