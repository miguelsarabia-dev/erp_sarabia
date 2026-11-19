import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { platformCompanies, listCompanies } from "@/modules/companies/service";
import { companyAction, resendOwnerAction } from "@/app/actions";
import { notFound } from "next/navigation";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export const dynamic = "force-dynamic";
export default async function Platform({
  searchParams,
}: {
  searchParams: Promise<{ message?: string }>;
}) {
  const actor = await requireActor();
  const { operator } = await listCompanies(actor.id);
  if (!operator) notFound();
  const companies = await platformCompanies(actor.id);
  const { message } = await searchParams;
  return (
    <main className="max-w-5xl mx-auto p-8 md:p-16">
      <Link href="/" className="link text-xs">
        ← Mis empresas
      </Link>
      <div className="mt-8">
        <PageHeading
          eyebrow="Administración de plataforma"
          title="Empresas"
          description="Crea una empresa e invita a Miguel como responsable principal."
        />
      </div>
      <Notice message={message} />
      <Panel title="Nueva empresa">
        <div className="panel-body">
          <form action={companyAction}>
            <div className="form-grid">
              <Field label="Nombre">
                <Input name="name" defaultValue="Nueces Delitte" required />
              </Field>
              <Field label="Identificador de URL">
                <Input
                  name="slug"
                  defaultValue="nueces-delitte"
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                />
              </Field>
              <Field label="Zona horaria">
                <Input
                  name="timezone"
                  defaultValue="America/Chihuahua"
                  required
                />
              </Field>
              <Field label="Correo de Miguel">
                <Input name="owner_email" type="email" required />
              </Field>
            </div>
            <div className="form-actions">
              <Submit>Crear empresa e invitar</Submit>
            </div>
          </form>
        </div>
      </Panel>
      <Panel title="Empresas registradas">
        {companies.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap gap-5 justify-between items-center p-6 border-b border-[#edf0e9]"
          >
            <div>
              <h3>{c.name}</h3>
              <p className="record-note">
                {c.slug} · {c.timezone}
              </p>
            </div>
            <form action={resendOwnerAction}>
              <input type="hidden" name="company_id" value={c.id} />
              <Submit variant="outline">Reenviar invitación de Miguel</Submit>
            </form>
          </div>
        ))}
        {!companies.length ? (
          <Empty>La primera empresa comienza aquí.</Empty>
        ) : null}
      </Panel>
    </main>
  );
}
