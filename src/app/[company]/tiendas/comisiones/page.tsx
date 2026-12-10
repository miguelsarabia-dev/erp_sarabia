import { randomUUID } from "node:crypto";
import Link from "next/link";
import { commissionPaymentAction } from "@/app/actions";
import { commissions } from "@/modules/distribution/commissions";
import { standardFundLocations } from "@/modules/funds/locations";
import { requireActor } from "@/modules/identity/service";
import { money } from "@/shared/money";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Empty, PageHeading, Panel } from "@/shared/ui/page";
import { Submit } from "@/shared/ui/submit";

export default async function CommissionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const { message } = await searchParams;
  const actor = await requireActor();
  const { manage, entries } = await commissions(actor.id, company);
  return (
    <>
      <Link className="link" href={`/${company}/tiendas`}>
        Volver a tiendas
      </Link>
      <PageHeading
        eyebrow="Distribución"
        title="Comisiones"
        description="Comisiones sobre ventas cobradas, ajustes y pagos."
      />
      <Notice message={message} />
      {entries.length === 0 && <Empty>No hay comisiones para mostrar.</Empty>}
      {entries.map((e) => {
        const pending = e.generated - e.adjustments - e.paid;
        return (
          <Panel key={e.distributor_id} title={e.name}>
            <p>
              Generado {money(e.generated)} · Ajustes {money(e.adjustments)} ·
              Pagado {money(e.paid)}
            </p>
            <p>
              {pending < 0n
                ? `Por compensar en futuras comisiones: ${money(-pending)}`
                : `Pendiente: ${money(pending)}`}
            </p>
            {manage && pending > 0n && (
              <form
                action={commissionPaymentAction.bind(null, company)}
                className="grid gap-4 max-w-lg"
              >
                <input type="hidden" name="request_id" value={randomUUID()} />
                <input
                  type="hidden"
                  name="distributor_id"
                  value={e.distributor_id}
                />
                <Field label="Importe pagado">
                  <Input name="amount" inputMode="decimal" required />
                </Field>
                <Field label="Fecha y hora">
                  <Input name="paid_at" type="datetime-local" required />
                </Field>
                <Field label="Origen del dinero">
                  <select name="source" required>
                    {standardFundLocations.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Submit>Registrar pago de comisión</Submit>
              </form>
            )}
          </Panel>
        );
      })}
    </>
  );
}
