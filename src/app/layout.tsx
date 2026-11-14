import type { Metadata } from "next";
import { AuthLinkError } from "@/modules/identity/auth-link-error";
import "./globals.css";
export const metadata: Metadata = {
  title: { default: "Delitte · Administración", template: "%s · Delitte" },
  description: "Administración de empresas, pedidos y finanzas.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-MX">
      <body className="bg-background text-foreground">
        <AuthLinkError />
        {children}
      </body>
    </html>
  );
}
