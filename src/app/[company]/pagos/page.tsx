import {
  UserFilter,
  UserSelect,
  selectedUser,
  userName,
} from "@/shared/ui/user-filter";
import { Pagination, pageNumber } from "@/shared/ui/pagination";
import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { listPayments } from "@/modules/payments/service";
import { companyUsers, companyOverview } from "@/modules/companies/service";
import { reversalAction } from "@/app/actions";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Input, Field, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { Button } from "@/shared/ui/button";
import { FundFilterSelect } from "@/modules/funds/fields";
import {
  fundLabel,
  selectedFund,
  usesSimpleFinance,
} from "@/modules/funds/locations";
export default async function Payments({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{
    message?: string;
    page?: string;
    user?: string;
    fund?: string;
  }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const query = await searchParams;
  const page = pageNumber(query.page);
  const simple = usesSimpleFinance(company);
  const fund = simple ? selectedFund(query.fund) : "";
  const users = await companyUsers(actor.id, company);
  const user = selectedUser(query.user, users);
  const [{ ctx }, payments, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    listPayments(actor.id, company, page, user, fund),
    searchParams,
  ]);
  return (
    <>
      <PageHeading
        eyebrow="Cada cobro, en su lugar"
        title="Pagos"
        description="Registra pagos desde cada pedido. Los reversos conservan el historial."
      />
      <Notice message={message} />
      {simple ? (
        <form className="toolbar">
          {ctx.role === "OWNER" ? (
            <UserSelect users={users} value={user} />
          ) : null}
          <FundFilterSelect label="Filtrar por destino" value={fund} />
          <Button variant="outline">Filtrar</Button>
        </form>
      ) : ctx.role === "OWNER" ? (
        <UserFilter users={users} value={user} />
      ) : (
        <p className="subtitle mb-4">Tus cobros registrados</p>
      )}
      <Panel
        title={`Registro de cobros · ${payments.length}${payments.length === 200 ? " (más recientes)" : ""}`}
      >
        {payments.map((p) => (
          <details className="editor" key={p.id}>
            <summary>
              <div>
                <h3>
                  {money(p.amount_cents)}{" "}
                  {p.method ? (
                    <span className="text-[#8d9785] font-normal">
                      · {p.method}
                    </span>
                  ) : null}
                </h3>
                <p className="record-note">
                  Pedido #{String(p.order.number).padStart(4, "0")} ·{" "}
                  {localDate(p.paid_at, ctx.timezone)} · Registrado por:{" "}
                  {userName(users, p.created_by)}
                  {simple ? ` · Destino: ${fundLabel(p.destination)}` : ""}
                </p>
              </div>
              <span
                className={`badge ${p.reversal ? "badge-cancelled" : "badge-confirmed"}`}
              >
                {p.reversal ? "Revertido" : "Confirmado"}
              </span>
            </summary>
            <div className="editor-body">
              <p className="mb-4 text-sm">
                {simple
                  ? ""
                  : `Cuenta: ${p.account?.name ?? "Sin cuenta asignada"} · `}
                Referencia: {p.reference || "Sin referencia"} ·{" "}
                <Link
                  className="link"
                  href={`/${company}/pedidos/${p.order_id}`}
                >
                  Abrir pedido ↗
                </Link>
              </p>
              {p.reversal ? (
                <p className="text-sm">
                  Reverso: {p.reversal.reason} ·{" "}
                  {localDate(p.reversal.created_at, ctx.timezone)}
                </p>
              ) : can(ctx.role, "cash.write") ? (
                <form
                  action={reversalAction.bind(null, company)}
                  className="max-w-lg"
                >
                  <input type="hidden" name="payment_id" value={p.id} />
                  <Field
                    label="Motivo de la corrección"
                    hint="El reverso anula un error de registro y resta el cobro del saldo."
                  >
                    <Input name="reason" maxLength={200} required />
                  </Field>
                  <div className="form-actions">
                    <Submit variant="destructive">Revertir pago</Submit>
                  </div>
                </form>
              ) : null}
            </div>
          </details>
        ))}
        {!payments.length ? (
          <Empty>Los pagos de tus pedidos aparecerán aquí.</Empty>
        ) : null}
      </Panel>
      <Pagination
        page={page}
        hasMore={payments.length === 200}
        user={user}
        fund={fund}
      />
    </>
  );
}
