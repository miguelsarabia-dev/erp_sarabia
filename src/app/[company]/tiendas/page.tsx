import Link from "next/link";
import {
  createStoreAction,
  distributorAction,
  reassignStoreAction,
} from "@/app/actions";
import { distributionDirectory } from "@/modules/distribution/service";
import { requireActor } from "@/modules/identity/service";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function StoresPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const { manage, stores, distributors, members } = await distributionDirectory(
    actor.id,
    company,
  );

  return (
    <>
      <PageHeading
        eyebrow="Distribución"
        title="Tiendas"
        description="Sucursales y distribuidores responsables."
      />
      <Notice message={message} />
      <Link className="link" href={`/${company}/tiendas/comisiones`}>
        Comisiones
      </Link>
      <Link className="link" href={`/${company}/tiendas/movimientos`}>
        Devoluciones y mermas
      </Link>
      {company === "nueces-delitte" && (
        <Link className="link" href={`/${company}/tiendas/cobros`}>
          Cobros de sucursales
        </Link>
      )}

      <Link className="link" href={`/${company}/tiendas/consignacion`}>
        Inventario en consignación
      </Link>
      {manage && (
        <Link className="link" href={`/${company}/tiendas/almacen`}>
          Abrir almacén
        </Link>
      )}
      {manage && (
        <Panel title="Distribuidores">
          <form
            action={distributorAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <Field label="Usuario">
              <select name="membership_id" required defaultValue="">
                <option value="" disabled>
                  Selecciona un usuario
                </option>
                {members.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Comisión en puntos básicos (100 equivale a 1%)">
              <Input
                name="commission_basis_points"
                type="number"
                min={0}
                max={10000}
                required
              />
            </Field>
            <Submit>Guardar distribuidor</Submit>
          </form>
        </Panel>
      )}
      {manage && distributors.length > 0 && (
        <Panel title="Nueva sucursal">
          <form
            action={createStoreAction.bind(null, company)}
            className="grid gap-4 max-w-lg"
          >
            <Field label="Nombre">
              <Input name="name" required />
            </Field>
            <Field label="Dirección">
              <Input name="address" />
            </Field>
            <Field label="Distribuidor">
              <select name="distributor_id" required>
                {distributors.map(({ id, name }) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Modalidad habitual">
              <select name="default_mode">
                <option value="CONSIGNMENT">Consignación</option>
                <option value="DIRECT">Compra directa</option>
              </select>
            </Field>
            <Submit>Registrar sucursal</Submit>
          </form>
        </Panel>
      )}
      <Panel title="Sucursales">
        {stores.length === 0 && (
          <Empty>Por ahora no hay sucursales para mostrar.</Empty>
        )}
        {stores.map((store) => (
          <details className="editor" key={store.id}>
            <summary>
              <strong>{store.name}</strong>
              <span>{store.distributor}</span>
            </summary>
            <div className="editor-body grid gap-3">
              <p>
                {store.customer} ·{" "}
                {store.default_mode === "DIRECT"
                  ? "Compra directa"
                  : "Consignación"}
              </p>
              {store.address && <p>{store.address}</p>}
              {manage && (
                <form
                  action={reassignStoreAction.bind(null, company)}
                  className="grid gap-3 max-w-lg"
                >
                  <input type="hidden" name="store_id" value={store.id} />
                  <Field label="Distribuidor responsable">
                    <select
                      name="distributor_id"
                      defaultValue={store.distributor_id}
                      required
                    >
                      {distributors.map(({ id, name }) => (
                        <option value={id} key={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Submit>Guardar asignación</Submit>
                </form>
              )}
            </div>
          </details>
        ))}
      </Panel>
    </>
  );
}
