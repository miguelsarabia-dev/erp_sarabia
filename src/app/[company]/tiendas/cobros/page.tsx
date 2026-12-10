import { randomUUID } from "node:crypto";
import Link from "next/link";
import {
  custodyHandoffAction,
  reverseStoreReceiptAction,
  storeReceiptAction,
} from "@/app/actions";
import {
  custodySummary,
  receiptOptions,
  storeReceiptHistory,
} from "@/modules/distribution/receipts";
import {
  fundLocations,
  standardFundLocations,
} from "@/modules/funds/locations";
import { requireActor } from "@/modules/identity/service";
import { money } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function StoreReceiptsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const [orders, custody, history] = await Promise.all([
    receiptOptions(actor.id, company),
    custodySummary(actor.id, company),
    storeReceiptHistory(actor.id, company),
  ]);
  const positiveBalances = custody.balances.filter(
    (entry) => entry.balance > 0n,
  );
  const stores = new Map<string, typeof orders>();
  for (const order of orders) {
    const pending = stores.get(order.store_id) ?? [];
    pending.push(order);
    stores.set(order.store_id, pending);
  }

  return (
    <>
      <Link href={`/${company}/tiendas`} className="link">
        Volver a tiendas
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Cobros de sucursales"
        description="Reparte un pago entre los pedidos pendientes de una sucursal."
      />
      <Notice message={message} />
      {stores.size === 0 && <Empty>No hay pedidos pendientes de cobro.</Empty>}
      {[...stores].map(([store, pending]) => (
        <Panel key={store} title={pending[0].store}>
          <form
            action={storeReceiptAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <input type="hidden" name="store_id" value={store} />
            <Field label="Importe recibido">
              <Input name="amount" inputMode="decimal" required />
            </Field>
            <Field label="Fecha y hora">
              <Input name="paid_at" type="datetime-local" required />
            </Field>
            <Field label="Destino">
              <select name="fund" required>
                {Object.entries(fundLocations).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {pending.map((o) => (
              <Field
                key={o.id}
                label={`Pedido #${o.number} · Saldo ${money(o.balance)}`}
              >
                <Input
                  name={`apply:${o.id}`}
                  inputMode="decimal"
                  placeholder="Importe a aplicar"
                />
              </Field>
            ))}
            <Submit>Registrar cobro</Submit>
          </form>
        </Panel>
      ))}
      <Panel title="Dinero en custodia">
        {custody.balances.length === 0 && (
          <Empty>No hay distribuidores para mostrar.</Empty>
        )}
        {custody.balances.map((e) => (
          <p key={e.distributor_id}>
            {e.name} · Pendiente {money(e.balance)}
          </p>
        ))}
        {custody.manage && positiveBalances.length > 0 && (
          <form
            action={custodyHandoffAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <input type="hidden" name="request_id" value={randomUUID()} />
            <Field label="Distribuidor">
              <select name="distributor_id" required>
                {positiveBalances.map((e) => (
                  <option key={e.distributor_id} value={e.distributor_id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Importe entregado">
              <Input name="amount" inputMode="decimal" required />
            </Field>
            <Field label="Fecha y hora de entrega">
              <Input name="handed_at" type="datetime-local" required />
            </Field>
            <Field label="Destino">
              <select name="destination" required>
                {standardFundLocations.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Submit>Confirmar entrega de dinero</Submit>
          </form>
        )}
      </Panel>
      {custody.handoffs.length > 0 && (
        <Panel title="Entregas registradas">
          {custody.handoffs.map((h) => (
            <p key={h.id}>
              {h.handed_at.toISOString().slice(0, 10)} ·{" "}
              {fundLocations[h.destination]} · {money(h.amount_cents)}
            </p>
          ))}
        </Panel>
      )}
      <Panel title="Historial de cobros">
        {history.length === 0 && <Empty>No hay cobros registrados.</Empty>}
        {history.map((r) => (
          <details key={r.id} className="editor">
            <summary>
              <strong>
                {r.store} · {money(r.amount_cents)}
              </strong>
              <span>
                {r.reversal_reason ? "Revertido" : fundLocations[r.destination]}
              </span>
            </summary>
            <div className="editor-body grid gap-3">
              <p>{r.paid_at.toISOString().slice(0, 10)}</p>
              {r.applications.map((a) => (
                <p key={a.order}>
                  Pedido #{a.order} · {money(BigInt(a.cents))}
                </p>
              ))}
              {r.reversal_reason && <p>Motivo: {r.reversal_reason}</p>}
              {custody.manage && !r.reversal_reason && (
                <form
                  action={reverseStoreReceiptAction.bind(null, company)}
                  className="grid gap-3 max-w-lg"
                >
                  <input type="hidden" name="receipt_id" value={r.id} />
                  <Field label="Motivo de reversión del cobro completo">
                    <Input name="reason" maxLength={200} required />
                  </Field>
                  <Submit>Revertir cobro</Submit>
                </form>
              )}
            </div>
          </details>
        ))}
      </Panel>
    </>
  );
}
