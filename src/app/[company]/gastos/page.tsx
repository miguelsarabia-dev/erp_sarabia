import { UserSelect, selectedUser, userName } from "@/shared/ui/user-filter";
import { Pagination, pageNumber } from "@/shared/ui/pagination";
import { requireActor } from "@/modules/identity/service";
import { supplierOptions } from "@/modules/suppliers/service";
import { listExpenses } from "@/modules/expenses/service";
import { companyUsers, companyOverview } from "@/modules/companies/service";
import { accountOptions } from "@/modules/accounts/service";
import { expenseConceptOptions } from "@/modules/expenses/concepts";
import { ExpenseForm } from "@/modules/expenses/form";
import { FundFilterSelect } from "@/modules/funds/fields";
import {
  fundLabel,
  selectedFund,
  usesSimpleFinance,
} from "@/modules/funds/locations";
import { can } from "@/shared/permissions";
import { decimal, money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Notice, Field, Select } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
import Link from "next/link";
export default async function Expenses({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{
    message?: string;
    page?: string;
    user?: string;
    fund?: string;
    supplier?: string;
    status?: string;
  }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const query = await searchParams;
  const page = pageNumber(query.page);
  const users = await companyUsers(actor.id, company);
  const simple = usesSimpleFinance(company);
  const fund = simple ? selectedFund(query.fund) : "";
  const user = selectedUser(query.user, users);
  const suppliers = await supplierOptions(actor.id, company);
  const supplier = suppliers.some((s) => s.id === query.supplier)
    ? query.supplier!
    : "";
  const status =
    query.status === "pending" || query.status === "paid" ? query.status : "";
  const [{ ctx }, expenses, concepts, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    listExpenses(actor.id, company, page, user, fund, supplier, status),
    expenseConceptOptions(actor.id, company),
    searchParams,
  ]);
  const edit = can(ctx.role, "cash.write");
  const accounts = simple ? [] : await accountOptions(actor.id, company);
  return (
    <>
      <PageHeading
        eyebrow="Finanzas bajo control"
        title="Gastos"
        description="Registra los egresos de tu empresa y conserva sus correcciones."
        action={
          <Button asChild variant="outline">
            <Link href={`/${company}/mano-de-obra`}>Mano de obra</Link>
          </Button>
        }
      />
      <Notice message={message} />
      {edit ? (
        <Panel title="Nuevo gasto">
          <details className="editor">
            <summary>
              <span>Registrar un gasto</span>
              <span className="link">＋ Nuevo</span>
            </summary>
            <div className="editor-body">
              <ExpenseForm
                slug={company}
                timezone={ctx.timezone}
                accounts={accounts}
                concepts={concepts}
                suppliers={suppliers}
              />
            </div>
          </details>
        </Panel>
      ) : null}
      <form className="toolbar">
        {ctx.role === "OWNER" ? (
          <UserSelect users={users} value={user} />
        ) : null}
        {simple ? (
          <FundFilterSelect label="Filtrar por origen" value={fund} />
        ) : null}
        <Field label="Filtrar por proveedor">
          <Select name="supplier" defaultValue={supplier}>
            <option value="">Todos los proveedores</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Filtrar por pago">
          <Select name="status" defaultValue={status}>
            <option value="">Todos los estados</option>
            <option value="pending">Pendiente de pago</option>
            <option value="paid">Pagado</option>
          </Select>
        </Field>
        <Button variant="outline">Filtrar</Button>
      </form>
      <Panel
        title={`Historial · ${expenses.length}${expenses.length === 200 ? " (más recientes)" : ""}`}
      >
        {expenses.map((e) => (
          <details key={e.id} className="editor">
            <summary>
              <div>
                <h3>
                  {e.concept}
                  {!e.active ? " · Inactivo" : ""}
                </h3>
                <p className="record-note">
                  {e.category} · {localDate(e.spent_at, ctx.timezone)} ·{" "}
                  {!e.paid ? (
                    "Pendiente de pago"
                  ) : simple ? (
                    <>
                      Responsable: {e.responsible} · Origen:{" "}
                      {fundLabel(e.origin)}
                      {e.payment_type ? ` · ${e.payment_type}` : ""}
                    </>
                  ) : (
                    <>
                      {e.responsible} · {e.payment_type ?? "Pago sin registrar"}{" "}
                      · {e.account?.name ?? "Sin cuenta asignada"}
                    </>
                  )}{" "}
                  · Proveedor: {e.supplier?.name ?? "Sin proveedor"}
                  {e.paid ? " · Pagado" : ""}
                  {e.paid && e.paid_at
                    ? ` · Pago: ${localDate(e.paid_at, ctx.timezone)}`
                    : ""}
                  {e.due_date
                    ? ` · Vence: ${e.due_date.toISOString().slice(0, 10)}`
                    : ""}
                  · Registrado por: {userName(users, e.created_by)}
                </p>
              </div>
              <span className="font-medium">{money(e.amount_cents)}</span>
            </summary>
            <div className="editor-body">
              {e.items.length ? (
                <div className="mb-5 overflow-x-auto">
                  <table>
                    <caption className="sr-only">Desglose del gasto</caption>
                    <thead>
                      <tr>
                        <th scope="col">Concepto</th>
                        <th scope="col">Categoría</th>
                        <th scope="col">Cantidad</th>
                        <th scope="col">Precio unitario</th>
                        <th scope="col">Importe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.items.map((item) => (
                        <tr key={item.id}>
                          <td>{item.concept_name}</td>
                          <td>{item.category}</td>
                          <td className="numeric">
                            {decimal(item.quantity_milli, 3)} {item.unit}
                          </td>
                          <td className="numeric">{money(item.price_cents)}</td>
                          <td className="numeric">{money(item.total_cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {e.labor_payment ? (
                <p>
                  Gasto generado por un corte de mano de obra.{" "}
                  <Link
                    className="link"
                    href={`/${company}/mano-de-obra?start=${e.labor_payment.period_start.toISOString().slice(0, 10)}&end=${e.labor_payment.period_end.toISOString().slice(0, 10)}`}
                  >
                    Ver corte
                    {e.labor_payment.cancelled_at
                      ? " anulado"
                      : " o anular para corregir"}
                  </Link>
                </p>
              ) : edit ? (
                <ExpenseForm
                  slug={company}
                  timezone={ctx.timezone}
                  expense={e}
                  accounts={accounts}
                  concepts={concepts}
                  suppliers={suppliers}
                />
              ) : (
                <p>Responsable: {e.responsible}</p>
              )}
            </div>
          </details>
        ))}
        {!expenses.length ? (
          <Empty>Registra gastos para completar la vista de tu empresa.</Empty>
        ) : null}
      </Panel>
      <Pagination
        page={page}
        hasMore={expenses.length === 200}
        user={user}
        supplier={supplier}
        status={status}
        fund={fund}
      />
    </>
  );
}
