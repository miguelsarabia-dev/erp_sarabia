"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { reports } from "@/modules/reports/catalog";
import {
  LayoutDashboard,
  Users,
  Package,
  ShoppingBag,
  CreditCard,
  ReceiptText,
  Settings2,
  Wallet,
  HandCoins,
  ChartNoAxesCombined,
} from "lucide-react";
const entries = [
  ["", "Resumen", LayoutDashboard],
  ["/clientes", "Clientes", Users],
  ["/tiendas", "Tiendas", ShoppingBag],
  ["/productos", "Productos", Package],
  ["/pedidos", "Pedidos", ShoppingBag],
  ["/pagos", "Pagos", CreditCard],
  ["/cuentas", "Cuentas", Wallet],
  ["/proveedores", "Proveedores", Users],
  ["/gastos", "Gastos", ReceiptText],
  ["/cuentas-por-pagar", "Cuentas por pagar", HandCoins],
  ["/mano-de-obra", "Mano de obra", HandCoins],
  ["/reportes", "Reportes", ChartNoAxesCombined],
  ["/configuracion", "Configuración", Settings2],
] as const;
export function Nav({ slug }: { slug: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Navegación de empresa">
      {entries
        .filter(([suffix]) => suffix !== "/cuentas" || !usesSimpleFinance(slug))
        .map(([suffix, label, Icon]) => {
          const href = `/${slug}${suffix}`;
          const active = suffix ? pathname.startsWith(href) : pathname === href;
          return (
            <Fragment key={suffix}>
              <Link
                href={href}
                className={`nav-link ${active ? "active" : ""}`}
                aria-current={
                  pathname === href || (active && suffix !== "/reportes")
                    ? "page"
                    : undefined
                }
              >
                <Icon size={18} />
                {label}
              </Link>
              {suffix === "/reportes" && active ? (
                <div
                  className="nav-submenu"
                  role="group"
                  aria-label="Submenú de reportes"
                >
                  {reports.map((report) => {
                    const reportHref = `${href}/${report.path}`;
                    return (
                      <Link
                        key={report.path}
                        href={reportHref}
                        className={`nav-link ${pathname === reportHref ? "active" : ""}`}
                        aria-current={
                          pathname === reportHref ? "page" : undefined
                        }
                      >
                        {report.title}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </Fragment>
          );
        })}
    </nav>
  );
}
