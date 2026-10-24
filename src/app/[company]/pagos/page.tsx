import { Pagination, pageNumber } from "@/shared/ui/pagination";
import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { listPayments } from "@/modules/payments/service";
import { companyOverview } from "@/modules/companies/service";
import { reversalAction } from "@/app/actions";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Input, Field, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export default async function Payments({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string; page?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const page = pageNumber((await searchParams).page);
  const [{ ctx }, payments, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    listPayments(actor.id, company, page),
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
      <Panel
        title={`Registro de cobros · ${payments.length}${payments.length === 200 ? " (más recientes)" : ""}`}
      >
        {payments.map((p) => (
          <details className="editor" key={p.id}>
            <summary>
              <div>
                <h3>
                  {money(p.amount_cents)}{" "}
                  <span className="text-[#8d9785] font-normal">
                    · {p.method}
                  </span>
                </h3>
                <p className="record-note">
                  Pedido #{String(p.order.number).padStart(4, "0")} ·{" "}
                  {localDate(p.paid_at, ctx.timezone)}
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
              ) : can(ctx.role, "finance.write") ? (
                <form
                  action={reversalAction.bind(null, company)}
                  className="max-w-lg"
                >
                  <input type="hidden" name="payment_id" value={p.id} />
                  <Field
                    label="Motivo de la corrección"
                    hint="El reverso anula un error de registro y resta el cobro del saldo. No registra una devolución bancaria."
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
      <Pagination page={page} hasMore={payments.length === 200} />
    </>
  );
}
