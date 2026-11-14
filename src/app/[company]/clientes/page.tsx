import { UserSelect, selectedUser, userName } from "@/shared/ui/user-filter";
import { Pagination, pageNumber } from "@/shared/ui/pagination";
import { requireActor } from "@/modules/identity/service";
import { listCustomers } from "@/modules/crm/service";
import { companyUsers, companyOverview } from "@/modules/companies/service";
import { CustomerForm } from "@/modules/crm/form";
import { can } from "@/shared/permissions";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Input, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
export default async function Customers({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{
    q?: string;
    message?: string;
    page?: string;
    user?: string;
  }>;
}) {
  const { company } = await params;
  const { q = "", message, page: rawPage, user: rawUser } = await searchParams;
  const page = pageNumber(rawPage);
  const actor = await requireActor();
  const users = await companyUsers(actor.id, company);
  const user = selectedUser(rawUser, users, true);
  const [{ ctx }, customers] = await Promise.all([
    companyOverview(actor.id, company),
    listCustomers(actor.id, company, q, page, user),
  ]);
  const edit = can(ctx.role, "sales.write");
  return (
    <>
      <PageHeading
        eyebrow="Relaciones que crecen"
        title="Clientes"
        description="La información de tus clientes en un solo lugar."
      />
      <Notice message={message} />
      {edit ? (
        <Panel title="Nuevo cliente">
          <details className="editor">
            <summary>
              <span>Agregar un cliente</span>
              <span className="link">＋ Nuevo</span>
            </summary>
            <div className="editor-body">
              <CustomerForm slug={company} />
            </div>
          </details>
        </Panel>
      ) : null}
      <form className="toolbar">
        <Input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre…"
          aria-label="Buscar clientes"
          className="max-w-sm"
        />
        <UserSelect users={users} value={user} allowUnassigned />
        <Button variant="outline">Buscar</Button>
      </form>
      <Panel
        title={`Directorio · ${customers.length}${customers.length === 200 ? " (máximo 200)" : ""}`}
      >
        {customers.map((c) => (
          <details key={c.id} className="editor">
            <summary>
              <div>
                <h3>{c.name}</h3>
                <p className="record-note">
                  {[c.email, c.phone].filter(Boolean).join(" · ") ||
                    "Sin datos de contacto"}{" "}
                  · Registrado por: {userName(users, c.created_by)}
                </p>
              </div>
              <span className="badge">{c.active ? "Activo" : "Inactivo"}</span>
            </summary>
            <div className="editor-body">
              {edit ? (
                <CustomerForm slug={company} customer={c} />
              ) : (
                <p>
                  {c.address}
                  <br />
                  {c.notes}
                </p>
              )}
            </div>
          </details>
        ))}
        {!customers.length ? (
          <Empty>
            Agrega tu primer cliente para empezar a registrar pedidos.
          </Empty>
        ) : null}
      </Panel>
      <Pagination
        page={page}
        hasMore={customers.length === 200}
        query={q}
        user={user}
      />
    </>
  );
}
