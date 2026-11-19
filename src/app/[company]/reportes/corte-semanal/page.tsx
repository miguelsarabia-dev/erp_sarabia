import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { requireActor } from "@/modules/identity/service";
import { companyContext } from "@/modules/companies/service";
import { weeklyReport } from "@/modules/reports/service";
import {
  moneyOwners,
  selectedOwner,
  validReportDate,
} from "@/modules/reports/domain";
import { TotalsTable } from "@/modules/reports/totals-table";
import { money } from "@/shared/money";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Field, Input, Select, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";

export default async function WeeklyReport({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ week?: string; owner?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const ctx = await companyContext(actor.id, company);
  const query = await searchParams;
  const today = formatInTimeZone(new Date(), ctx.timezone, "yyyy-MM-dd");
  const invalidDate = !!query.week && !validReportDate(query.week);
  const date = validReportDate(query.week) ? query.week! : today;
  const data = await weeklyReport(
    actor.id,
    company,
    date,
    selectedOwner(query.owner),
  );
  const href = (week: string) =>
    `/${company}/reportes/corte-semanal?${new URLSearchParams({ week, owner: data.filter })}`;
  const scope = moneyOwners[data.filter];
  return (
    <>
      <PageHeading
        eyebrow="Reportes / Finanzas"
        title="Corte semanal"
        description="Ventas cobradas, gastos y utilidad, según el destino y origen del dinero."
        action={
          <Button asChild variant="outline">
            <Link href={`/${company}/reportes`}>Todos los reportes</Link>
          </Button>
        }
      />
      <Notice
        message={
          invalidDate
            ? "La fecha no es válida. Se muestra la semana actual."
            : undefined
        }
      />
      {ctx.role !== "OWNER" ? (
        <Notice message="Vista limitada: solo incluye los cobros y gastos registrados por ti. Miguel puede consultar el corte completo de la empresa." />
      ) : null}
      <form className="toolbar">
        <Field
          label="Fecha de la semana"
          hint="Elige cualquier día de la semana; el corte va de lunes a domingo."
        >
          <Input
            type="date"
            name="week"
            defaultValue={data.week.start}
            min="1900-01-01"
            max="9998-12-31"
            required
          />
        </Field>
        <Field label="Titular del dinero">
          <Select name="owner" defaultValue={data.filter}>
            {Object.entries(moneyOwners).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="outline">Consultar corte</Button>
      </form>
      <div className="flex flex-wrap items-center gap-4 mb-6 text-sm">
        <Link className="link" href={href(data.week.previous)}>
          ← Semana anterior
        </Link>
        <Link className="link" href={href(today)}>
          Semana actual
        </Link>
        <Link className="link" href={href(data.week.next)}>
          Semana siguiente →
        </Link>
      </div>
      <Panel title={`${scope} · ${data.week.start} al ${data.week.end}`}>
        <div className="editor-body">
          <p className="subtitle">
            Utilidad del corte = ventas cobradas − gastos. Cada cobro se asigna
            a donde entró el dinero y cada gasto a su origen, independientemente
            de quién lo registró o figure como responsable.
          </p>
          <p className="record-note mt-2">
            {ctx.timezone} · MXN · Los cobros se cuentan en su fecha de pago,
            incluso si el pedido es de otra semana. Pagos revertidos y gastos
            inactivos se excluyen; las correcciones actualizan el reporte.
          </p>
        </div>
      </Panel>
      <div className="metric-grid report-metrics">
        {[
          {
            label: "Ventas cobradas",
            value: data.total.sales,
            note: `${data.total.salesCount} cobros de la semana`,
          },
          {
            label: "Gastos",
            value: data.total.expenses,
            note: `${data.total.expensesCount} gastos activos; incluye mano de obra pagada`,
          },
          {
            label: "Utilidad del corte",
            value: data.total.profit,
            note: "Ventas cobradas menos gastos de la semana",
          },
        ].map((metric) => (
          <section className="metric" key={metric.label}>
            <p className="metric-label">{metric.label}</p>
            <p
              className={`metric-value ${metric.value < 0n ? "text-destructive" : ""}`}
            >
              {money(metric.value)}
            </p>
            <p className="metric-caption">{metric.note}</p>
          </section>
        ))}
      </div>
      {data.total.salesCount + data.total.expensesCount === 0 ? (
        <Panel title="Sin movimientos">
          <Empty>
            No hay cobros ni gastos para esta semana y el titular del dinero
            seleccionado.
          </Empty>
        </Panel>
      ) : null}
      <Panel title="Desglose por titular del dinero">
        <TotalsTable
          label="Titular del dinero"
          rows={data.owners}
          total={data.total}
        />
      </Panel>
      <Panel title="Desglose por banco y efectivo">
        <TotalsTable label="Rubro" rows={data.locations} total={data.total} />
        {data.locations.some(
          (row) =>
            row.key === "unclassified" &&
            row.salesCount + row.expensesCount > 0,
        ) ? (
          <p className="subtitle p-5">
            Sin clasificar incluye los movimientos históricos cuyo banco o
            efectivo no pudo identificarse. Estos importes forman parte del
            total general.
          </p>
        ) : null}
      </Panel>
      <Panel title="Gastos por categoría">
        {data.categories.length ? (
          <div className="table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Categoría</th>
                  <th className="numeric">Gastos</th>
                </tr>
              </thead>
              <tbody>
                {data.categories.map((category) => (
                  <tr key={category.key}>
                    <th scope="row">{category.label}</th>
                    <td className="numeric">{money(category.expenses)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <th scope="row">Total de gastos</th>
                  <td className="numeric">{money(data.total.expenses)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <Empty>No hay gastos en este corte.</Empty>
        )}
      </Panel>
      <Panel title="Detalle por día">
        <TotalsTable label="Día" rows={data.days} total={data.total} />
      </Panel>
    </>
  );
}
