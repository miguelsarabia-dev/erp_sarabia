import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { orderOptions } from "@/modules/orders/service";
import { companyOverview } from "@/modules/companies/service";
import { OrderEditor } from "@/modules/orders/editor";
import { can } from "@/shared/permissions";
import { decimal } from "@/shared/money";
import { PageHeading, Panel } from "@/shared/ui/page";
import { Notice } from "@/shared/ui/forms";
import { notFound } from "next/navigation";
export default async function NewOrder({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const [{ ctx }, { customers, products }, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    orderOptions(actor.id, company),
    searchParams,
  ]);
  if (!can(ctx.role, "sales.write")) notFound();
  const activeProducts = products.filter((p) => p.active);
  const activeCustomers = customers.filter((c) => c.active);
  return (
    <>
      <PageHeading
        eyebrow="Pedidos"
        title="Nuevo pedido"
        description="Prepara un borrador y confirma cuando esté listo."
      />
      <Notice message={message} />
      {!activeProducts.length || !activeCustomers.length ? (
        <Panel title="Prepara tu catálogo">
          <div className="panel-body">
            Necesitas al menos un{" "}
            <Link className="link" href={`/${company}/clientes`}>
              cliente activo
            </Link>{" "}
            y un{" "}
            <Link className="link" href={`/${company}/productos`}>
              producto activo
            </Link>
            .
          </div>
        </Panel>
      ) : (
        <Panel title="Detalle del pedido">
          <div className="panel-body">
            <OrderEditor
              slug={company}
              customers={activeCustomers.map((c) => ({
                id: c.id,
                name: c.name,
              }))}
              products={activeProducts.map((p) => ({
                id: p.id,
                name: p.name,
                unit: p.unit,
                price: decimal(p.price_cents),
                fractional: p.allows_fractional,
              }))}
            />
          </div>
        </Panel>
      )}
    </>
  );
}
