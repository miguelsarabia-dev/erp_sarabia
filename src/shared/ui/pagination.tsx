import Link from "next/link";
import { Button } from "./button";
export function pageNumber(value?: string) {
  const n = Number(value ?? 1);
  return Number.isSafeInteger(n) && n > 0 && n <= 100000 ? n : 1;
}
export function Pagination({
  page,
  hasMore,
  query = "",
  user = "",
  fund = "",
  supplier = "",
  status = "",
}: {
  page: number;
  hasMore: boolean;
  query?: string;
  user?: string;
  fund?: string;
  supplier?: string;
  status?: string;
}) {
  function url(n: number) {
    const p = new URLSearchParams({ page: String(n) });
    if (query) p.set("q", query);
    if (user) p.set("user", user);
    if (fund) p.set("fund", fund);
    if (supplier) p.set("supplier", supplier);
    if (status) p.set("status", status);
    return `?${p}`;
  }
  return page > 1 || hasMore ? (
    <nav
      className="flex items-center gap-4 justify-end mb-6"
      aria-label="Paginación"
    >
      {page > 1 ? (
        <Button asChild variant="outline">
          <Link href={url(page - 1)}>← Anterior</Link>
        </Button>
      ) : null}
      <span className="text-xs text-[#7f8c79]">Página {page}</span>
      {hasMore ? (
        <Button asChild variant="outline">
          <Link href={url(page + 1)}>Siguiente →</Link>
        </Button>
      ) : null}
    </nav>
  ) : null;
}
