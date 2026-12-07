import { Pagination, pageNumber } from "@/shared/ui/pagination";
import { requireActor } from "@/modules/identity/service";
import { listSuppliers } from "@/modules/suppliers/service";
import { companyOverview } from "@/modules/companies/service";
import { SupplierForm } from "@/modules/suppliers/form";
import { can } from "@/shared/permissions";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Input, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
export default async function Suppliers({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{
    q?: string;
    message?: string;
    page?: string;
  }>;
}) {
  const { company } = await params;
  const { q = "", message, page: rawPage } = await searchParams;
  const page = pageNumber(rawPage);
  const actor = await requireActor();
  const [{ ctx }, suppliers] = await Promise.all([
    companyOverview(actor.id, company),
    listSuppliers(actor.id, company, q, page),
  ]);
  const edit = can(ctx.role, "cash.write");
  return (
    <>
      <PageHeading
        eyebrow="Relaciones que crecen"
        title="Proveedores"
        description="Proveedores de nuez, empaques, insumos y servicios en un solo lugar."
      />
      <Notice message={message} />
      {edit ? (
        <Panel title="Nuevo proveedor">
          <details className="editor">
            <summary>
              <span>Agregar un proveedor</span>
              <span className="link">＋ Nuevo</span>
            </summary>
            <div className="editor-body">
              <SupplierForm slug={company} />
            </div>
          </details>
        </Panel>
      ) : null}
      <form className="toolbar">
        <Input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre o tipo…"
          aria-label="Buscar proveedores"
          className="max-w-sm"
        />
        <Button variant="outline">Buscar</Button>
      </form>
      <Panel
        title={`Directorio · ${suppliers.length}${suppliers.length === 200 ? " (máximo 200)" : ""}`}
      >
        {suppliers.map((c) => (
          <details key={c.id} className="editor">
            <summary>
              <div>
                <h3>{c.name}</h3>
                <p className="record-note">
                  {[c.email, c.phone].filter(Boolean).join(" · ") ||
                    "Sin datos de contacto"}{" "}
                  · {c.category || "Sin clasificación"}
                </p>
              </div>
              <span className="badge">{c.active ? "Activo" : "Inactivo"}</span>
            </summary>
            <div className="editor-body">
              {edit ? (
                <SupplierForm slug={company} supplier={c} />
              ) : (
                <p>
                  {[c.contact, c.tax_id, c.address, c.notes]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          </details>
        ))}
        {!suppliers.length ? (
          <Empty>
            Agrega proveedores para relacionarlos con tus gastos y cuentas por
            pagar.
          </Empty>
        ) : null}
      </Panel>
      <Pagination page={page} hasMore={suppliers.length === 200} query={q} />
    </>
  );
}
