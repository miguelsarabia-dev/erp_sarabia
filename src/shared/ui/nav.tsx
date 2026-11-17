"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usesSimpleFinance } from "@/modules/funds/locations";
import {
  LayoutDashboard,
  Users,
  Package,
  ShoppingBag,
  CreditCard,
  ReceiptText,
  Settings2,
  Wallet,
} from "lucide-react";
const entries = [
  ["", "Resumen", LayoutDashboard],
  ["/clientes", "Clientes", Users],
  ["/productos", "Productos", Package],
  ["/pedidos", "Pedidos", ShoppingBag],
  ["/pagos", "Pagos", CreditCard],
  ["/cuentas", "Cuentas", Wallet],
  ["/gastos", "Gastos", ReceiptText],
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
            <Link
              key={suffix}
              href={href}
              className={`nav-link ${active ? "active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} />
              {label}
            </Link>
          );
        })}
    </nav>
  );
}
