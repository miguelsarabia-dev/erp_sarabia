import Link from "next/link";
import { requireActor } from "@/modules/identity/service";
import { companyOverview } from "@/modules/companies/service";
import { Nav } from "@/shared/ui/nav";
import { logoutAction } from "@/app/actions";
import { Button } from "@/shared/ui/button";
import { roleNames } from "@/shared/permissions";
export const dynamic = "force-dynamic";
export default async function CompanyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ company: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const { ctx } = await companyOverview(actor.id, company);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-symbol">d</span>
          <span>
            delitte<small>Administración</small>
          </span>
        </Link>
        <div>
          <p className="sidebar-label">TU ESPACIO DE TRABAJO</p>
          <Nav slug={company} />
        </div>
        <div className="sidebar-footer">
          <strong>{ctx.name}</strong>
          <br />
          <span>MXN · {ctx.timezone}</span>
          <br />
          <Link href="/" className="text-[#dae5c9]">
            Cambiar empresa ↗
          </Link>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <p className="breadcrumb">
            Espacio de trabajo <span className="mx-3 text-[#c3cbbf]">/</span>
            <strong className="text-[#465844]">{ctx.name}</strong>
          </p>
          <div className="topbar-right">
            <span className="account-name">
              {actor.email}
              <small className="block text-[#91998c] mt-1">
                {roleNames[ctx.role]}
              </small>
            </span>
            <span className="avatar">
              {actor.email.slice(0, 2).toUpperCase()}
            </span>
            <form action={logoutAction}>
              <Button size="sm" variant="ghost">
                Salir
              </Button>
            </form>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
