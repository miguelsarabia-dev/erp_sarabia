import Link from "next/link";
import { consignmentTermsAction } from "@/app/actions";
import { consignmentTerms } from "@/modules/distribution/terms";
import { requireActor } from "@/modules/identity/service";
import { decimal, money } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function TermsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const { manage, stores, products, terms } = await consignmentTerms(
    actor.id,
    company,
  );
  return (
    <>
      <Link className="link" href={`/${company}/tiendas/consignacion`}>
        Volver a consignación
      </Link>
      <PageHeading
        eyebrow="Consignación"
        title="Acuerdos de precio"
        description="Condiciones por sucursal y producto."
      />
      <Notice message={message} />
      {manage && stores.length > 0 && products.length > 0 && (
        <Panel title="Configurar acuerdo">
          <form
            action={consignmentTermsAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <Field label="Sucursal">
              <select name="store_id" required>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Producto">
              <select name="product_id" required>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Esquema">
              <select name="mode">
                <option value="FIXED">Precio fijo para Delight</option>
                <option value="RETAIL">
                  Precio al público menos porcentaje de la tienda
                </option>
              </select>
            </Field>
            <Field label="Precio unitario (MXN)">
              <Input name="price" inputMode="decimal" required />
            </Field>
            <Field label="Porcentaje de la tienda (solo para precio al público)">
              <Input name="store_percent" inputMode="decimal" />
            </Field>
            <Submit>Guardar acuerdo</Submit>
          </form>
        </Panel>
      )}
      <Panel title="Acuerdos vigentes">
        {terms.length === 0 && (
          <Empty>Aún no hay acuerdos de consignación.</Empty>
        )}
        {terms.map((t) => (
          <div className="editor-body" key={`${t.store_id}:${t.product_id}`}>
            <strong>
              {t.store} · {t.product}
            </strong>
            <p>
              {t.fixed_cents !== null
                ? `${money(t.fixed_cents)} para Delight por unidad`
                : `${money(t.retail_cents ?? 0n)} al público · ${decimal(BigInt(t.store_basis_points ?? 0))}% para la tienda`}
            </p>
          </div>
        ))}
      </Panel>
    </>
  );
}
