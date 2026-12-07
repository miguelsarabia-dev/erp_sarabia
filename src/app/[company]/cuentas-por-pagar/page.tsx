import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { requireActor } from "@/modules/identity/service";
import { payableOverview } from "@/modules/expenses/service";
import { supplierOptions } from "@/modules/suppliers/service";
import { accountOptions } from "@/modules/accounts/service";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { FundSelect } from "@/modules/funds/fields";
import { settleExpenseAction } from "@/app/actions";
import { localDate, localInput } from "@/shared/dates";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Field, Input, Select, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
import { Submit } from "@/shared/ui/submit";
import { companyUsers } from "@/modules/companies/service";
import { UserSelect, selectedUser } from "@/shared/ui/user-filter";

export default async function Payables({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ supplier?: string; user?: string; message?: string }>;
}) {
  const { company } = await params;
  const query = await searchParams;
  const actor = await requireActor();
  const [suppliers, users] = await Promise.all([
    supplierOptions(actor.id, company),
    companyUsers(actor.id, company),
  ]);
  const supplier = suppliers.some((s) => s.id === query.supplier)
    ? query.supplier!
    : "";
  const user = selectedUser(query.user, users);
  const { ctx, rows, total } = await payableOverview(
    actor.id,
    company,
    supplier,
    user,
  );
  const simple = usesSimpleFinance(company);
  const accounts = simple ? [] : await accountOptions(actor.id, company);
  const today = formatInTimeZone(new Date(), ctx.timezone, "yyyy-MM-dd");
  const overdue = rows.filter(
    (row) => row.due_date && row.due_date.toISOString().slice(0, 10) < today,
  );
  const bySupplier = new Map<
    string,
    { name: string; amount: bigint; count: number }
  >();
  for (const row of rows) {
    const key = row.supplier_id ?? "";
    const group = bySupplier.get(key) ?? {
      name: row.supplier?.name ?? "Sin proveedor",
      amount: 0n,
      count: 0,
    };
    group.amount += row.amount_cents;
    group.count++;
    bySupplier.set(key, group);
  }
  return (
    <>
      <PageHeading
        eyebrow="Compromisos con proveedores"
        title="Cuentas por pagar"
        description={
          ctx.role === "OWNER"
            ? "Consulta los gastos pendientes, sus vencimientos y el saldo de cada proveedor."
            : "Consulta tus gastos pendientes y registra su liquidación."
        }
        action={
          <Button asChild variant="outline">
            <Link href={`/${company}/gastos`}>Registrar gasto</Link>
          </Button>
        }
      />
      <Notice message={query.message} />
      <form className="toolbar">
        {ctx.role === "OWNER" ? (
          <UserSelect users={users} value={user} />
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
        <Button variant="outline">Filtrar</Button>
      </form>
      <div className="metric-grid">
        <section className="metric">
          <p className="metric-label">Por pagar</p>
          <p className="metric-value">{money(total)}</p>
          <p className="metric-caption">
            {rows.length} gastos pendientes activos
          </p>
        </section>
        <section className="metric">
          <p className="metric-label">Vencido</p>
          <p className="metric-value">
            {money(overdue.reduce((sum, row) => sum + row.amount_cents, 0n))}
          </p>
          <p className="metric-caption">
            {overdue.length} gastos con vencimiento anterior a hoy
          </p>
        </section>
      </div>
      <Panel title="Saldo por proveedor">
        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Proveedor</th>
                  <th>Gastos pendientes</th>
                  <th className="numeric">Saldo por pagar</th>
                </tr>
              </thead>
              <tbody>
                {[...bySupplier.entries()].map(([key, group]) => (
                  <tr key={key}>
                    <td>{group.name}</td>
                    <td>{group.count}</td>
                    <td className="numeric">{money(group.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No hay cuentas por pagar con estos filtros.</Empty>
        )}
      </Panel>
      <Panel title="Gastos pendientes">
        {rows.map((row) => (
          <details className="editor" key={row.id}>
            <summary>
              <div>
                <h3>{row.concept}</h3>
                <p className="record-note">
                  {row.supplier?.name} · {localDate(row.spent_at, ctx.timezone)}{" "}
                  ·{" "}
                  {row.due_date
                    ? `Vence: ${row.due_date.toISOString().slice(0, 10)}${row.due_date.toISOString().slice(0, 10) < today ? " · Vencido" : ""}`
                    : "Sin vencimiento"}
                </p>
              </div>
              <span>{money(row.amount_cents)}</span>
            </summary>
            <div className="editor-body">
              {can(ctx.role, "cash.write") ? (
                <form action={settleExpenseAction.bind(null, company)}>
                  <input type="hidden" name="id" value={row.id} />
                  <div className="form-grid">
                    <Field label="Fecha y hora de pago">
                      <Input
                        name="paid_at"
                        type="datetime-local"
                        defaultValue={localInput(new Date(), ctx.timezone)}
                        required
                      />
                    </Field>
                    {simple ? (
                      <FundSelect
                        label="Origen del dinero"
                        placeholder="Selecciona el origen del dinero"
                        required
                      />
                    ) : (
                      <Field label="Cuenta o efectivo de origen">
                        <Select name="account_id" required>
                          <option value="">
                            Selecciona el origen del dinero
                          </option>
                          {accounts
                            .filter((a) => a.active)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </Select>
                      </Field>
                    )}
                  </div>
                  <div className="form-actions">
                    <Submit>Registrar pago completo</Submit>
                  </div>
                </form>
              ) : null}
              <Link
                className="link"
                href={`/${company}/gastos?supplier=${row.supplier_id}`}
              >
                Ver o corregir el gasto
              </Link>
            </div>
          </details>
        ))}
      </Panel>
    </>
  );
}
