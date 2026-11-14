import { UserFilter, selectedUser, userName } from "@/shared/ui/user-filter";
import { Pagination, pageNumber } from "@/shared/ui/pagination";
import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { listOrders } from "@/modules/orders/service";
import { companyUsers, companyOverview } from "@/modules/companies/service";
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
  searchParams: Promise<{ page?: string; user?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const query = await searchParams;
  const page = pageNumber(query.page);
  const users = await companyUsers(actor.id, company);
  const user = selectedUser(query.user, users);
  const [{ ctx }, orders] = await Promise.all([
    companyOverview(actor.id, company),
    listOrders(actor.id, company, page, user),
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
      <UserFilter users={users} value={user} />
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
                  <th>Usuario</th>
                  <th>Estado</th>
                  <th>Entrega</th>
                  <th>Fecha de entrega</th>
                  <th className="numeric">Total</th>
                  <th className="numeric">Por cobrar</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const paid = o.paid_cents;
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
                      <td>{userName(users, o.created_by)}</td>
                      <td>
                        <Status value={o.status} />
                      </td>
                      <td>
                        <Status value={o.delivery_status} />
                      </td>
                      <td>
                        {o.delivery_date
                          ? o.delivery_date.toISOString().slice(0, 10)
                          : "—"}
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
      <Pagination page={page} hasMore={orders.length === 200} user={user} />
    </>
  );
}
