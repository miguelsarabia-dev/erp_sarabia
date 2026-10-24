import { Pagination, pageNumber } from "@/shared/ui/pagination";
import { requireActor } from "@/modules/identity/service";
import { listExpenses } from "@/modules/expenses/service";
import { companyOverview } from "@/modules/companies/service";
import { ExpenseForm } from "@/modules/expenses/form";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Notice } from "@/shared/ui/forms";
export default async function Expenses({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string; page?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const page = pageNumber((await searchParams).page);
  const [{ ctx }, expenses, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    listExpenses(actor.id, company, page),
    searchParams,
  ]);
  const edit = can(ctx.role, "finance.write");
  return (
    <>
      <PageHeading
        eyebrow="Finanzas bajo control"
        title="Gastos"
        description="Registra los egresos de tu empresa y conserva sus correcciones."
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
              <ExpenseForm slug={company} timezone={ctx.timezone} />
            </div>
          </details>
        </Panel>
      ) : null}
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
                  {e.responsible}
                </p>
              </div>
              <span className="font-medium">{money(e.amount_cents)}</span>
            </summary>
            <div className="editor-body">
              {edit ? (
                <ExpenseForm
                  slug={company}
                  timezone={ctx.timezone}
                  expense={e}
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
      <Pagination page={page} hasMore={expenses.length === 200} />
    </>
  );
}
