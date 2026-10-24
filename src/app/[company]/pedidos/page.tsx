import { Pagination, pageNumber } from "@/shared/ui/pagination";
import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { listOrders } from "@/modules/orders/service";
import { companyOverview } from "@/modules/companies/service";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty, Status } from "@/shared/ui/page";
import { Button } from "@/shared/ui/button";
export default async function Orders({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const page = pageNumber((await searchParams).page);
  const [{ ctx }, orders] = await Promise.all([
    companyOverview(actor.id, company),
    listOrders(actor.id, company, page),
  ]);
  return (
    <>
      <PageHeading
        eyebrow="De la idea a la venta"
        title="Pedidos"
        description="Consulta pedidos, importes y saldos pendientes."
        action={
          can(ctx.role, "sales.write") ? (
            <Button asChild>
              <Link href={`/${company}/pedidos/nuevo`}>＋ Nuevo pedido</Link>
            </Button>
          ) : undefined
        }
      />
      <Panel
        title={`Todos los pedidos · ${orders.length}${orders.length === 200 ? " (más recientes)" : ""}`}
      >
        {orders.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Cliente</th>
                  <th>Fecha</th>
                  <th>Estado</th>
                  <th className="numeric">Total</th>
                  <th className="numeric">Por cobrar</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const paid = o.payments
                    .filter((p) => !p.reversal)
                    .reduce((a, p) => a + p.amount_cents, 0n);
                  return (
                    <tr key={o.id}>
                      <td>
                        <Link
                          className="link"
                          href={`/${company}/pedidos/${o.id}`}
                        >
                          #{String(o.number).padStart(4, "0")}
                        </Link>
                      </td>
                      <td>
                        {o.status === "DRAFT"
                          ? o.customer.name
                          : o.customer_name}
                      </td>
                      <td>{localDate(o.created_at, ctx.timezone)}</td>
                      <td>
                        <Status value={o.status} />
                      </td>
                      <td className="numeric">{money(o.total_cents)}</td>
                      <td className="numeric">
                        {o.status === "CONFIRMED"
                          ? money(o.total_cents - paid)
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Tu primer pedido empieza con un cliente y un producto.</Empty>
        )}
      </Panel>
      <Pagination page={page} hasMore={orders.length === 200} />
    </>
  );
}
