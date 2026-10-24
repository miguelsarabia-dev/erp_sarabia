import { randomUUID } from "node:crypto";
import { requireActor } from "@/modules/identity/service";
import { getOrder, orderOptions } from "@/modules/orders/service";
import { companyOverview } from "@/modules/companies/service";
import { OrderEditor } from "@/modules/orders/editor";
import { transitionAction, paymentAction } from "@/app/actions";
import { can } from "@/shared/permissions";
import { money, decimal } from "@/shared/money";
import { localInput, localDate } from "@/shared/dates";
import { PageHeading, Panel, Status } from "@/shared/ui/page";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export default async function OrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ company: string; id: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company, id } = await params;
  const actor = await requireActor();
  const [{ ctx }, order, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    getOrder(actor.id, company, id),
    searchParams,
  ]);
  const sales = can(ctx.role, "sales.write");
  const finance = can(ctx.role, "finance.write");
  const paid = order.payments
    .filter((p) => !p.reversal)
    .reduce((a, p) => a + p.amount_cents, 0n);
  const balance = order.total_cents - paid;
  const { customers, products } =
    order.status === "DRAFT" && sales
      ? await orderOptions(actor.id, company)
      : { customers: [], products: [] };
  return (
    <>
      <PageHeading
        eyebrow="Pedidos"
        title={`Pedido #${String(order.number).padStart(4, "0")}`}
        description={`${order.status === "DRAFT" ? order.customer.name : order.customer_name} · ${localDate(order.created_at, ctx.timezone)}`}
        action={<Status value={order.status} />}
      />
      <Notice message={message} />
      {order.status === "DRAFT" && sales ? (
        <Panel title="Editar borrador">
          <div className="panel-body">
            <OrderEditor
              slug={company}
              customers={customers
                .filter((c) => c.active || c.id === order.customer_id)
                .map((c) => ({ id: c.id, name: c.name }))}
              products={products
                .filter(
                  (p) =>
                    p.active || order.items.some((i) => i.product_id === p.id),
                )
                .map((p) => ({
                  id: p.id,
                  name: p.name,
                  unit: p.unit,
                  price: decimal(p.price_cents),
                  fractional: p.allows_fractional,
                }))}
              initial={{
                id: order.id,
                version: order.version,
                customer_id: order.customer_id,
                discount: decimal(order.discount_cents),
                shipping: decimal(order.shipping_cents),
                notes: order.notes,
                items: order.items.map((i) => ({
                  product_id: i.product_id,
                  quantity: decimal(i.quantity_milli, 3),
                  price: decimal(i.price_cents),
                })),
              }}
            />
          </div>
        </Panel>
      ) : (
        <Panel title="Detalle del pedido">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Cantidad</th>
                  <th className="numeric">Precio</th>
                  <th className="numeric">Importe</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.id}>
                    <td>{i.product_name}</td>
                    <td>
                      {decimal(i.quantity_milli, 3)} {i.unit}
                    </td>
                    <td className="numeric">{money(i.price_cents)}</td>
                    <td className="numeric">{money(i.total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body">
            <p className="text-sm mb-6">{order.notes}</p>
            <div className="order-totals">
              <div>
                <span>Subtotal</span>
                <span>{money(order.subtotal_cents)}</span>
              </div>
              <div>
                <span>Descuento</span>
                <span>−{money(order.discount_cents)}</span>
              </div>
              <div>
                <span>Envío</span>
                <span>{money(order.shipping_cents)}</span>
              </div>
              <div className="order-total">
                <span>Total</span>
                <span>{money(order.total_cents)}</span>
              </div>
            </div>
          </div>
        </Panel>
      )}
      {sales && order.status !== "CANCELLED" ? (
        <div className="flex gap-3 mb-7">
          {order.status === "DRAFT" ? (
            <form
              action={transitionAction.bind(null, company, id, "CONFIRMED")}
            >
              <Submit>Confirmar pedido</Submit>
            </form>
          ) : null}
          <details>
            <summary className="text-xs text-destructive p-3">
              Cancelar pedido
            </summary>
            <form
              action={transitionAction.bind(null, company, id, "CANCELLED")}
              className="p-3"
            >
              <p className="text-xs mb-3">
                Esta acción es definitiva. Los pagos vigentes deben estar
                revertidos.
              </p>
              <Submit variant="destructive">Sí, cancelar pedido</Submit>
            </form>
          </details>
        </div>
      ) : null}
      {order.status === "CONFIRMED" ? (
        <Panel title="Cobros del pedido">
          <div className="panel-body">
            <div className="flex flex-wrap gap-10 mb-7">
              <div>
                <p className="eyebrow">Cobrado</p>
                <h2>{money(paid)}</h2>
              </div>
              <div>
                <p className="eyebrow">Pendiente</p>
                <h2>{money(balance)}</h2>
              </div>
            </div>
            {finance && balance > 0n ? (
              <form action={paymentAction.bind(null, company)}>
                <input type="hidden" name="order_id" value={order.id} />
                <input
                  type="hidden"
                  name="idempotency_key"
                  value={randomUUID()}
                />
                <div className="form-grid">
                  <Field label="Importe (MXN)">
                    <Input
                      name="amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={decimal(balance)}
                      required
                    />
                  </Field>
                  <Field label="Método de pago">
                    <Input
                      name="method"
                      placeholder="Ej. transferencia"
                      required
                    />
                  </Field>
                  <Field label={`Fecha y hora · ${ctx.timezone}`}>
                    <Input
                      name="paid_at"
                      type="datetime-local"
                      defaultValue={localInput(new Date(), ctx.timezone)}
                      required
                    />
                  </Field>
                  <Field label="Referencia">
                    <Input name="reference" />
                  </Field>
                </div>
                <div className="form-actions">
                  <Submit>Registrar pago</Submit>
                </div>
              </form>
            ) : null}
          </div>
          {order.payments.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Método</th>
                    <th>Estado</th>
                    <th className="numeric">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {order.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{localDate(p.paid_at, ctx.timezone)}</td>
                      <td>{p.method}</td>
                      <td>
                        <span className="badge">
                          {p.reversal ? "Revertido" : "Confirmado"}
                        </span>
                      </td>
                      <td className="numeric">{money(p.amount_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}
