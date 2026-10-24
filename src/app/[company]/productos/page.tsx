import { Pagination, pageNumber } from "@/shared/ui/pagination";
import { requireActor } from "@/modules/identity/service";
import { listProducts } from "@/modules/catalog/service";
import { companyOverview } from "@/modules/companies/service";
import { ProductForm } from "@/modules/catalog/form";
import { can } from "@/shared/permissions";
import { money } from "@/shared/money";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Input, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
export default async function Products({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ q?: string; message?: string; page?: string }>;
}) {
  const { company } = await params;
  const { q = "", message, page: rawPage } = await searchParams;
  const page = pageNumber(rawPage);
  const actor = await requireActor();
  const [{ ctx }, products] = await Promise.all([
    companyOverview(actor.id, company),
    listProducts(actor.id, company, q, page),
  ]);
  const edit = can(ctx.role, "sales.write");
  return (
    <>
      <PageHeading
        eyebrow="Lo que hace especial a tu negocio"
        title="Productos"
        description="Tu catálogo, unidades y precios de venta."
      />
      <Notice message={message} />
      {edit ? (
        <Panel title="Nuevo producto">
          <details className="editor">
            <summary>
              <span>Agregar al catálogo</span>
              <span className="link">＋ Nuevo</span>
            </summary>
            <div className="editor-body">
              <ProductForm slug={company} />
            </div>
          </details>
        </Panel>
      ) : null}
      <form className="toolbar">
        <Input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre…"
          aria-label="Buscar productos"
          className="max-w-sm"
        />
        <Button variant="outline">Buscar</Button>
      </form>
      <Panel
        title={`Catálogo · ${products.length}${products.length === 200 ? " (máximo 200)" : ""}`}
      >
        {products.map((p) => (
          <details key={p.id} className="editor">
            <summary>
              <div>
                <h3>{p.name}</h3>
                <p className="record-note">
                  {p.sku} · {p.unit} ·{" "}
                  {p.allows_fractional ? "Fraccionario" : "Entero"}
                  {!p.active ? " · Inactivo" : ""}
                </p>
              </div>
              <span className="font-medium text-sm">
                {money(p.price_cents)}
              </span>
            </summary>
            <div className="editor-body">
              {edit ? (
                <ProductForm slug={company} product={p} />
              ) : (
                <p>
                  Precio por {p.unit}. {p.active ? "Activo" : "Inactivo"}.
                </p>
              )}
            </div>
          </details>
        ))}
        {!products.length ? (
          <Empty>Agrega tus productos para preparar el primer pedido.</Empty>
        ) : null}
      </Panel>
      <Pagination page={page} hasMore={products.length === 200} query={q} />
    </>
  );
}
