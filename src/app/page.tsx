import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/modules/identity/service";
import { localAuthEnabled } from "@/modules/identity/local";
import { authConfigured } from "@/modules/identity/supabase";
import { listCompanies } from "@/modules/companies/service";
import { logoutAction } from "./actions";
import { Button } from "@/shared/ui/button";
import { PageHeading, Empty } from "@/shared/ui/page";
import { roleNames } from "@/shared/permissions";
export const dynamic = "force-dynamic";
export default async function Home() {
  if (!localAuthEnabled() && !authConfigured()) redirect("/login");
  const actor = await requireActor();
  const { memberships, operator } = await listCompanies(actor.id);
  return (
    <main className="max-w-5xl mx-auto p-8 md:p-16">
      <PageHeading
        eyebrow="Delitte · Administración"
        title="Tus empresas"
        description={`Bienvenido, ${actor.email}. Elige un espacio para continuar.`}
        action={
          <form action={logoutAction}>
            <Button variant="outline">Cerrar sesión</Button>
          </form>
        }
      />
      <div className="company-grid">
        {memberships.map((m) => (
          <Link key={m.id} className="company-card" href={`/${m.company.slug}`}>
            <span className="brand-symbol !bg-[#eaf0df] !text-primary">
              {m.company.name[0]}
            </span>
            <h2>{m.company.name}</h2>
            <p className="subtitle">
              {roleNames[m.role]}{" "}
              <span className="float-right text-primary">Abrir →</span>
            </p>
          </Link>
        ))}
      </div>
      {!memberships.length ? (
        <Empty>Aún no tienes empresas asignadas.</Empty>
      ) : null}
      {operator ? (
        <Button asChild variant="outline" className="mt-8">
          <Link href="/platform">Administrar plataforma →</Link>
        </Button>
      ) : null}
    </main>
  );
}
