import { money } from "@/shared/money";
import type { CutTotals } from "./domain";
export function TotalsTable({
  label,
  rows,
  total,
}: {
  label: string;
  rows: (CutTotals & { key: string; label: string })[];
  total?: CutTotals;
}) {
  return (
    <div className="table-scroll">
      <table className="report-table">
        <thead>
          <tr>
            <th>{label}</th>
            <th className="numeric">Ventas cobradas</th>
            <th className="numeric">Gastos</th>
            <th className="numeric">Utilidad del corte</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td className="numeric">{money(row.sales)}</td>
              <td className="numeric">{money(row.expenses)}</td>
              <td
                className={`numeric ${row.profit < 0n ? "text-destructive" : ""}`}
              >
                {money(row.profit)}
              </td>
            </tr>
          ))}
        </tbody>
        {total ? (
          <tfoot>
            <tr className="font-semibold">
              <th scope="row">Total</th>
              <td className="numeric">{money(total.sales)}</td>
              <td className="numeric">{money(total.expenses)}</td>
              <td className="numeric">{money(total.profit)}</td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
