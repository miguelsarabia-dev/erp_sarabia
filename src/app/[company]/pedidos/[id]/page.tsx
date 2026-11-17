import { randomUUID } from "node:crypto";
import { requireActor } from "@/modules/identity/service";
import { getOrder, orderOptions } from "@/modules/orders/service";
import { accountOptions } from "@/modules/accounts/service";
import { listPaymentMethods } from "@/modules/payments/service";
import { companyContext } from "@/modules/companies/service";
import { OrderEditor } from "@/modules/orders/editor";
import { transitionAction, paymentAction, deliveryAction } from "@/app/actions";
import { can } from "@/shared/permissions";
import { money, decimal } from "@/shared/money";
import { localInput, localDate } from "@/shared/dates";
import { PageHeading, Panel, Status } from "@/shared/ui/page";
import { Field, Input, Notice, Select } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { FundSelect } from "@/modules/funds/fields";
import { fundLabel, usesSimpleFinance } from "@/modules/funds/locations";
export default async function OrderDetail({
  params,
  searchParams,
}: {
  params: Promise<{ company: string; id: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company, id } = await params;
  const actor = await requireActor();
  const [ctx, order, { message }] = await Promise.all([
    companyContext(actor.id, company),
    getOrder(actor.id, company, id),
    searchParams,
  ]);
  const sales = can(ctx.role, "sales.write");
  const finance = can(ctx.role, "cash.write");
  const simple = usesSimpleFinance(company);
  const paid = order.paid_cents;
  const balance = order.total_cents - paid;
  const canRecordPayment =
    finance && order.status === "CONFIRMED" && balance > 0n;
  const [accounts, paymentMethods] =
    !simple && canRecordPayment
      ? await Promise.all([
          accountOptions(actor.id, company),
          listPaymentMethods(actor.id, company, true),
        ])
      : [[], []];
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
      <Panel title="Entrega">
        <div className="panel-body">
          {sales && order.status !== "CANCELLED" ? (
            <form action={deliveryAction.bind(null, company, id)}>
              <input type="hidden" name="version" value={order.version} />
              <div className="form-grid">
                <Field label="Estatus de entrega">
                  <Select
                    name="delivery_status"
                    defaultValue={order.delivery_status}
                  >
                    <option value="PENDING">Pendiente</option>
                    <option value="PROCESSING">Procesando</option>
                    <option value="DELIVERED">Entregado</option>
                  </Select>
                </Field>
                <Field label="Lugar de entrega">
                  <Select
                    name="delivery_method"
                    defaultValue={order.delivery_method ?? ""}
                  >
                    <option value="">Por definir</option>
                    <option value="HOME">A domicilio</option>
                    <option value="LA_42">La 42</option>
                    <option value="VERTICE">Vértice</option>
                  </Select>
                </Field>
                <Field label="Dirección para entrega a domicilio">
                  <Input
                    name="delivery_address"
                    defaultValue={order.delivery_address}
                  />
                </Field>
                <Field label="Fecha de entrega">
                  <Input
                    name="delivery_date"
                    type="date"
                    defaultValue={
                      order.delivery_date?.toISOString().slice(0, 10) ?? ""
                    }
                  />
                </Field>
              </div>
              <div className="form-actions">
                <Submit>Guardar entrega</Submit>
              </div>
            </form>
          ) : (
            <div className="form-grid">
              <p>
                <strong>Estatus: </strong>
                <Status value={order.delivery_status} />
              </p>
              <p>
                <strong>Lugar: </strong>
                {order.delivery_method === "HOME"
                  ? order.delivery_address
                  : order.delivery_method === "LA_42"
                    ? "La 42"
                    : order.delivery_method === "VERTICE"
                      ? "Vértice"
                      : "Por definir"}
              </p>
              <p>
                <strong>Fecha: </strong>
                {order.delivery_date?.toISOString().slice(0, 10) ??
                  "Por definir"}
              </p>
            </div>
          )}
        </div>
      </Panel>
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
            {canRecordPayment ? (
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
                  {simple ? (
                    <FundSelect
                      label="Destino del dinero"
                      placeholder="Selecciona dónde ingresó el dinero"
                    />
                  ) : (
                    <>
                      <Field label="Cuenta o efectivo de destino">
                        <Select name="account_id" defaultValue="" required>
                          <option value="" disabled>
                            Selecciona dónde ingresó el dinero
                          </option>
                          {accounts
                            .filter((a) => a.active && a.type !== "CREDIT")
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </Select>
                      </Field>
                      <Field label="Método de pago">
                        <Select name="method" defaultValue="" required>
                          <option value="" disabled>
                            Selecciona un método
                          </option>
                          {paymentMethods.map((method) => (
                            <option key={method.id} value={method.name}>
                              {method.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </>
                  )}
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
                  {simple || paymentMethods.length > 0 ? (
                    <Submit>Registrar pago</Submit>
                  ) : (
                    <span>
                      No hay métodos de pago activos. Agrégalos en
                      Configuración.
                    </span>
                  )}
                </div>
              </form>
            ) : null}
          </div>
          {ctx.role !== "OWNER" ? (
            <p className="panel-body text-sm">
              El historial muestra únicamente tus cobros. El saldo del pedido
              considera todos los cobros.
            </p>
          ) : null}
          {order.payments.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>{simple ? "Destino del dinero" : "Método"}</th>
                    <th>Estado</th>
                    <th className="numeric">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {order.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{localDate(p.paid_at, ctx.timezone)}</td>
                      <td>
                        {simple
                          ? `${fundLabel(p.destination)}${p.method ? ` · ${p.method}` : ""}`
                          : `${p.method} · ${p.account?.name ?? "Sin cuenta asignada"}`}
                      </td>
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
