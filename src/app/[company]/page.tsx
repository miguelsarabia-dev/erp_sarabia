import { UserSelect, selectedUser } from "@/shared/ui/user-filter";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import {
  ShoppingBag,
  Wallet,
  ArrowDownLeft,
  ReceiptText,
  ArrowUpRight,
  Plus,
} from "lucide-react";
import { requireActor } from "@/modules/identity/service";
import { companyUsers, companyOverview } from "@/modules/companies/service";
import { dashboard } from "@/modules/dashboard/service";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { PageHeading, Panel, Empty, Status } from "@/shared/ui/page";
import { Field, Input } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
export default async function Dashboard({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ start?: string; end?: string; user?: string }>;
}) {
  const { company } = await params;
  const query = await searchParams;
  const actor = await requireActor();
  const { ctx } = await companyOverview(actor.id, company);
  const today = formatInTimeZone(new Date(), ctx.timezone, "yyyy-MM-dd");
  const start = query.start ?? `${today.slice(0, 7)}-01`;
  const end = query.end ?? today;
  const users = await companyUsers(actor.id, company);
  const user = selectedUser(query.user, users);
  const data = await dashboard(actor.id, company, start, end, user);
  const cards = [
    {
      label: "Pedidos confirmados",
      value: data.sales,
      caption: `${data.count} pedidos en el periodo`,
      Icon: ShoppingBag,
    },
    {
      label: "Cobros netos",
      value: data.collected,
      caption: "Pagos del periodo no revertidos",
      Icon: Wallet,
    },
    {
      label: "Por cobrar",
      value: data.receivable,
      caption: "Saldo acumulado al cierre del periodo",
      Icon: ArrowDownLeft,
    },
    {
      label: "Por pagar",
      value: data.payable,
      caption: "Gastos pendientes al cierre del periodo",
      Icon: ArrowUpRight,
    },
    {
      label: "Gastos",
      value: data.spent,
      caption: "Gastos activos del periodo",
      Icon: ReceiptText,
    },
  ];
  return (
    <>
      <PageHeading
        eyebrow="La vista completa de tu negocio"
        title="Resumen general"
        description={
          ctx.role === "OWNER"
            ? "Tus pedidos y finanzas, con claridad."
            : "Pedidos de la empresa y tus propios cobros y gastos."
        }
        action={
          can(ctx.role, "sales.write") ? (
            <Button asChild>
              <Link href={`/${company}/pedidos/nuevo`}>
                <Plus size={16} />
                Nuevo pedido
              </Link>
            </Button>
          ) : undefined
        }
      />
      <form className="toolbar">
        <Field label="Desde">
          <Input type="date" name="start" defaultValue={start} required />
        </Field>
        <Field label="Hasta">
          <Input type="date" name="end" defaultValue={end} required />
        </Field>
        <UserSelect users={users} value={user} />
        <Button variant="outline">Aplicar filtros</Button>
        <span className="text-xs text-[#8b9587] mb-3 ml-auto">
          {ctx.timezone} · MXN
        </span>
      </form>
      <div className="metric-grid">
        {cards.map(({ label, value, caption, Icon }, i) => (
          <section className={`metric ${i === 1 ? "primary" : ""}`} key={label}>
            <p className="metric-label">
              {label}
              <Icon size={16} />
            </p>
            <p className="metric-value">{money(value)}</p>
            <p className="metric-caption">{caption}</p>
          </section>
        ))}
      </div>
      <div className="dashboard-grid">
        <Panel
          title="Pedidos del periodo"
          action={
            <Link
              href={`/${company}/pedidos`}
              className="link text-xs flex gap-1"
            >
              Ver pedidos <ArrowUpRight size={14} />
            </Link>
          }
        >
          {data.recentOrders.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Pedido</th>
                    <th>Cliente</th>
                    <th>Estado</th>
                    <th className="numeric">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link
                          className="link"
                          href={`/${company}/pedidos/${o.id}`}
                        >
                          #{String(o.number).padStart(4, "0")}
                        </Link>
                      </td>
                      <td>{o.customer_name}</td>
                      <td>
                        <Status value={o.status} />
                      </td>
                      <td className="numeric">{money(o.total_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>Los pedidos confirmados aparecerán aquí.</Empty>
          )}
        </Panel>
        <Panel
          title="Gastos recientes"
          action={
            <Link className="link text-xs" href={`/${company}/gastos`}>
              Ver todos ↗
            </Link>
          }
        >
          {data.recentExpenses.length ? (
            <div>
              {data.recentExpenses.map((e) => (
                <div
                  key={e.id}
                  className="flex justify-between gap-4 p-5 border-b border-[#edf0e8]"
                >
                  <div>
                    <h3>{e.concept}</h3>
                    <p className="record-note">{e.category}</p>
                  </div>
                  <span className="text-sm font-medium">
                    {money(e.amount_cents)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Sin gastos registrados en este periodo.</Empty>
          )}
        </Panel>
      </div>
      <div className="rounded-xl bg-[#edf1e6] p-6 flex gap-4 items-center">
        <span className="brand-symbol !text-primary !border-[#c5d3b8] shrink-0">
          d
        </span>
        <div>
          <h3>Todo comienza con un pedido</h3>
          <p className="subtitle !mt-1">
            Mantén tus clientes y productos al día para que cada venta sea más
            sencilla.
          </p>
        </div>
      </div>
    </>
  );
}
