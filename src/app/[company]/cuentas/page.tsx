import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { requireActor } from "@/modules/identity/service";
import { accountOverview, accountTypeNames } from "@/modules/accounts/service";
import { companyUsers } from "@/modules/companies/service";
import {
  accountAction,
  initializeAccountsAction,
  cardPaymentAction,
  cancelCardPaymentAction,
} from "@/app/actions";
import { money } from "@/shared/money";
import { localDate, localInput } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Field, Input, Select, Toggle, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";

export default async function Accounts({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  if (usesSimpleFinance(company)) redirect(`/${company}/pagos`);
  const actor = await requireActor();
  const [{ ctx, accounts, cardPayments }, users, { message }] =
    await Promise.all([
      accountOverview(actor.id, company),
      companyUsers(actor.id, company),
      searchParams,
    ]);
  const owner = ctx.role === "OWNER";
  const sources = accounts.filter((a) => a.active && a.type !== "CREDIT");
  const cards = accounts.filter((a) => a.active && a.type === "CREDIT");
  return (
    <>
      <PageHeading
        eyebrow="El origen y destino de tu dinero"
        title="Cuentas"
        description={
          owner
            ? `Saldos de ${ctx.name}, calculados desde cero con los movimientos asignados a cada cuenta.`
            : "Elige estas cuentas al registrar tus cobros y gastos. Consulta tus movimientos en Pagos y Gastos."
        }
      />
      <Notice message={message} />
      {owner ? (
        <Panel title="Catálogo del dueño">
          <div className="panel-body">
            <p className="text-sm mb-4">
              Tus cuentas iniciales incluyen BBVA, Nu, Scotiabank, Banco Azteca
              y Plata. Tus cuentas bancarias se comparten entre tus empresas.
              Cada empresa conserva su propio saldo. Las cajas de efectivo
              pertenecen a la empresa o a un usuario dentro de ella.
            </p>
            <form
              action={initializeAccountsAction.bind(null, company)}
              className="mb-6"
            >
              <Submit variant="outline">Cargar mis cuentas iniciales</Submit>
            </form>
            <details className="editor">
              <summary>Agregar cuenta o caja de efectivo</summary>
              <div className="editor-body">
                <form action={accountAction.bind(null, company)}>
                  <div className="form-grid">
                    <Field label="Nombre de la cuenta">
                      <Input
                        name="name"
                        maxLength={200}
                        required
                        placeholder="Ej. BBVA · Débito"
                      />
                    </Field>
                    <Field label="Tipo de cuenta">
                      <Select name="type" defaultValue="DEBIT">
                        {Object.entries(accountTypeNames).map(
                          ([type, label]) => (
                            <option key={type} value={type}>
                              {label}
                            </option>
                          ),
                        )}
                      </Select>
                    </Field>
                    <Field
                      label="Responsable del efectivo"
                      hint="Se utiliza al crear una caja de efectivo. Las cuentas bancarias y tarjetas pertenecen al dueño."
                    >
                      <Select name="holder_id" defaultValue="">
                        <option value="">Empresa</option>
                        {users
                          .filter((u) => u.active)
                          .map((u) => (
                            <option key={u.user_id} value={u.user_id}>
                              {u.user.name || u.user.email}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <Toggle name="active" label="Cuenta activa" />
                  </div>
                  <div className="form-actions">
                    <Submit>Crear cuenta</Submit>
                  </div>
                </form>
              </div>
            </details>
          </div>
        </Panel>
      ) : null}
      <Panel title={owner ? "Saldos por cuenta · MXN" : "Cuentas disponibles"}>
        {accounts.map((a) => (
          <details className="editor" key={a.id}>
            <summary>
              <div>
                <h3>
                  {a.name}
                  {!a.active ? " · Inactiva" : ""}
                </h3>
                <p className="record-note">
                  {accountTypeNames[a.type]}
                  {a.type === "CREDIT" && owner ? " · Pendiente de pago" : ""}
                </p>
              </div>
              {a.balance !== null ? (
                <span className="font-medium">
                  {money(
                    a.balance < 0n && a.type === "CREDIT"
                      ? -a.balance
                      : a.balance,
                  )}
                  {a.type === "CREDIT" && a.balance < 0n ? " a favor" : ""}
                </span>
              ) : null}
            </summary>
            <div className="editor-body">
              {owner ? (
                <form action={accountAction.bind(null, company)}>
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="type" value={a.type} />
                  <div className="form-grid">
                    <Field label="Nombre de la cuenta">
                      <Input
                        name="name"
                        defaultValue={a.name}
                        required
                        maxLength={200}
                      />
                    </Field>
                    <Toggle
                      name="active"
                      label="Disponible para nuevos movimientos"
                      checked={a.active}
                    />
                  </div>
                  <div className="form-actions">
                    <Submit>Guardar cuenta</Submit>
                  </div>
                </form>
              ) : (
                <p className="text-sm">
                  {a.active
                    ? "Disponible para registrar tus movimientos."
                    : "Solo disponible en el historial."}
                </p>
              )}
            </div>
          </details>
        ))}
        {!accounts.length ? (
          <Empty>Aún no hay cuentas disponibles.</Empty>
        ) : null}
      </Panel>
      {owner ? (
        <>
          <Panel title="Registrar pago de tarjeta de crédito">
            <div className="panel-body">
              <p className="text-sm mb-4">
                Este movimiento reduce la deuda de la tarjeta y el saldo de la
                cuenta de origen. Las compras ya están registradas en Gastos.
              </p>
              {cards.length && sources.length ? (
                <form action={cardPaymentAction.bind(null, company)}>
                  <input
                    type="hidden"
                    name="idempotency_key"
                    value={randomUUID()}
                  />
                  <div className="form-grid">
                    <Field label="Cuenta o efectivo de origen">
                      <Select name="source_account_id" defaultValue="" required>
                        <option value="" disabled>
                          Selecciona el origen
                        </option>
                        {sources.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Tarjeta a pagar">
                      <Select name="credit_account_id" defaultValue="" required>
                        <option value="" disabled>
                          Selecciona la tarjeta
                        </option>
                        {cards.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Importe del pago (MXN)">
                      <Input
                        name="amount"
                        type="number"
                        step="0.01"
                        min="0.01"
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
                    <Field label="Referencia del pago">
                      <Input name="reference" maxLength={200} />
                    </Field>
                  </div>
                  <div className="form-actions">
                    <Submit>Registrar pago de tarjeta</Submit>
                  </div>
                </form>
              ) : (
                <p className="text-sm">
                  Agrega una tarjeta de crédito y una cuenta de origen activas.
                </p>
              )}
            </div>
          </Panel>
          <Panel title="Pagos de tarjetas · últimos 100">
            {cardPayments.map((p) => (
              <details className="editor" key={p.id}>
                <summary>
                  <div>
                    <h3>
                      {p.card.name} · {money(p.amount_cents)}
                    </h3>
                    <p className="record-note">
                      Desde {p.source.name} ·{" "}
                      {localDate(p.paid_at, ctx.timezone)} ·{" "}
                      {p.active ? "Registrado" : "Anulado"}
                    </p>
                  </div>
                </summary>
                <div className="editor-body">
                  <p className="text-sm mb-4">
                    Referencia: {p.reference || "Sin referencia"}
                  </p>
                  {p.active ? (
                    <form action={cancelCardPaymentAction.bind(null, company)}>
                      <input type="hidden" name="payment_id" value={p.id} />
                      <Field label="Motivo de anulación">
                        <Input name="reason" required maxLength={200} />
                      </Field>
                      <div className="form-actions">
                        <Submit variant="destructive">
                          Anular pago de tarjeta
                        </Submit>
                      </div>
                    </form>
                  ) : (
                    <p className="text-sm">Motivo: {p.cancellation_reason}</p>
                  )}
                </div>
              </details>
            ))}
            {!cardPayments.length ? (
              <Empty>Los pagos de tarjetas aparecerán aquí.</Empty>
            ) : null}
          </Panel>
          <p className="text-sm mb-6">
            Los registros anteriores sin cuenta asignada conservan su historial
            y no afectan estos saldos. Los saldos pueden ser negativos si
            registras egresos antes de capturar ingresos.
          </p>
        </>
      ) : null}
      <p className="text-sm">
        <Link className="link" href={`/${company}/pagos`}>
          Consultar cobros
        </Link>{" "}
        ·{" "}
        <Link className="link" href={`/${company}/gastos`}>
          Consultar gastos
        </Link>
      </p>
    </>
  );
}
