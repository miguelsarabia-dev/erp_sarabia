import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { requireActor } from "@/modules/identity/service";
import { companyOverview } from "@/modules/companies/service";
import { accountOptions } from "@/modules/accounts/service";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { laborOverview } from "@/modules/labor/service";
import {
  dateKey,
  laborSummary,
  laborGroups,
  weekRange,
  workDate,
} from "@/modules/labor/domain";
import { LaborEntryForm } from "@/modules/labor/entry-form";
import {
  EmployeeForm,
  LaborPaymentForm,
  CancelLaborPaymentForm,
} from "@/modules/labor/form";
import { can } from "@/shared/permissions";
import { id } from "@/shared/validation";
import { decimal, money } from "@/shared/money";
import { localDate } from "@/shared/dates";
import { PageHeading, Panel, Empty } from "@/shared/ui/page";
import { Field, Input, Select, Notice } from "@/shared/ui/forms";
import { Button } from "@/shared/ui/button";
export default async function Labor({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{
    start?: string;
    end?: string;
    employee?: string;
    group?: string;
    message?: string;
  }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const { ctx } = await companyOverview(actor.id, company);
  const query = await searchParams;
  const today = formatInTimeZone(new Date(), ctx.timezone, "yyyy-MM-dd");
  const week = weekRange(today);
  const validStart = workDate.safeParse(query.start),
    validEnd = workDate.safeParse(query.end);
  let start = validStart.success ? validStart.data : week.start;
  let end = validEnd.success ? validEnd.data : week.end;
  const invalidRange =
    (!!query.start && !validStart.success) ||
    (!!query.end && !validEnd.success) ||
    start > end;
  if (invalidRange) {
    start = week.start;
    end = week.end;
  }
  const employee = id.safeParse(query.employee).success ? query.employee! : "";
  const data = await laborOverview(actor.id, company, start, end, employee);
  const edit = can(ctx.role, "cash.write");
  const accounts = usesSimpleFinance(company)
    ? []
    : await accountOptions(actor.id, company);
  const summary = laborSummary(data.entries);
  const grouping = query.group === "week" ? "week" : "day";
  const groups = laborGroups(data.entries, grouping);
  return (
    <>
      <PageHeading
        eyebrow="Producción y pagos"
        title="Mano de obra"
        description="Registra kilos por empleado, revisa el corte y lleva su pago a gastos. Tarifa inicial: $40 por kilo para ambos productos."
      />
      <Notice
        message={
          query.message ??
          (invalidRange
            ? "El periodo no es válido. Se muestra la semana actual."
            : undefined)
        }
      />
      <div className="dashboard-grid">
        {edit ? (
          <Panel title="Registrar mano de obra">
            {data.employees.some((employee) => employee.active) ? (
              <div className="editor-body">
                <LaborEntryForm
                  slug={company}
                  employees={data.employees}
                  today={today}
                  start={start}
                  end={end}
                />
              </div>
            ) : (
              <Empty>
                Agrega un empleado para registrar su trabajo. Los empleados no
                necesitan una cuenta de acceso al sistema.
              </Empty>
            )}
          </Panel>
        ) : null}
        <Panel title="Empleados">
          {edit ? (
            <details className="editor">
              <summary>Agregar empleado</summary>
              <div className="editor-body">
                <EmployeeForm slug={company} />
              </div>
            </details>
          ) : null}
          {data.employees.map((employee) => (
            <details key={employee.id} className="editor">
              <summary>
                <span>
                  {employee.name}
                  {employee.active ? "" : " · Inactivo"}
                </span>
              </summary>
              <div className="editor-body">
                {edit ? (
                  <EmployeeForm slug={company} employee={employee} />
                ) : (
                  <p>{employee.name}</p>
                )}
              </div>
            </details>
          ))}
          {!data.employees.length ? (
            <p className="subtitle p-5">Sin empleados registrados.</p>
          ) : null}
        </Panel>
      </div>
      <Panel title="Corte de mano de obra">
        <div className="flex flex-wrap gap-4 px-5 pt-4">
          <Link
            className="link"
            href={`/${company}/mano-de-obra?start=${today}&end=${today}`}
          >
            Hoy
          </Link>
          <Link
            className="link"
            href={`/${company}/mano-de-obra?start=${week.start}&end=${week.end}`}
          >
            Esta semana (lunes a domingo)
          </Link>
        </div>
        <form className="toolbar p-5">
          <Field label="Desde">
            <Input name="start" type="date" defaultValue={start} required />
          </Field>
          <Field label="Hasta">
            <Input name="end" type="date" defaultValue={end} required />
          </Field>
          <Field label="Filtrar empleado">
            <Select name="employee" defaultValue={employee}>
              <option value="">Todos los empleados</option>
              {data.employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Agrupar reporte">
            <Select name="group" defaultValue={grouping}>
              <option value="day">Por día</option>
              <option value="week">Por semana</option>
            </Select>
          </Field>
          <Button variant="outline">Ver corte</Button>
        </form>
        <p className="subtitle px-5 pb-4">
          Trabajo del {start} al {end}.{" "}
          {ctx.role !== "OWNER"
            ? "Se muestran los trabajos que tú registraste. "
            : ""}
          El gasto se contabiliza en la fecha de pago.
        </p>
      </Panel>
      <div className="metric-grid">
        {[
          {
            label: "Kilos elaborados",
            value: `${decimal(summary.kilos, 3)} kg`,
          },
          { label: "Total trabajado", value: money(summary.total) },
          { label: "Pagado", value: money(summary.paid) },
          { label: "Pendiente de pago", value: money(summary.pending) },
        ].map((metric) => (
          <section className="metric" key={metric.label}>
            <p className="metric-label">{metric.label}</p>
            <p className="metric-value">{metric.value}</p>
          </section>
        ))}
      </div>
      <Panel title="Corte por empleado">
        {data.employees
          .filter((employee) =>
            data.entries.some(
              (entry) => entry.employee_id === employee.id && entry.active,
            ),
          )
          .map((employee) => {
            const entries = data.entries.filter(
              (entry) => entry.employee_id === employee.id,
            );
            const totals = laborSummary(entries);
            const pending = entries.filter(
              (entry) => entry.active && !entry.payment_id,
            );
            return (
              <details key={employee.id} className="editor">
                <summary>
                  <div>
                    <h3>{employee.name}</h3>
                    <p className="record-note">
                      {decimal(totals.kilos, 3)} kg · Total:{" "}
                      {money(totals.total)} · Pagado: {money(totals.paid)}
                    </p>
                  </div>
                  <span>Pendiente: {money(totals.pending)}</span>
                </summary>
                <div className="editor-body">
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Producto</th>
                          <th className="numeric">Kilos</th>
                          <th className="numeric">Total</th>
                          <th className="numeric">Pendiente</th>
                        </tr>
                      </thead>
                      <tbody>
                        {laborGroups(entries, "product").map((group) => (
                          <tr key={group.key}>
                            <td>{group.key}</td>
                            <td className="numeric">
                              {decimal(group.kilos, 3)}
                            </td>
                            <td className="numeric">{money(group.total)}</td>
                            <td className="numeric">{money(group.pending)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {edit && pending.length ? (
                    <LaborPaymentForm
                      slug={company}
                      timezone={ctx.timezone}
                      employeeId={employee.id}
                      start={start}
                      end={end}
                      entries={pending}
                      total={totals.pending}
                      accounts={accounts}
                    />
                  ) : (
                    <p className="subtitle mt-4">
                      {pending.length
                        ? "Pendiente de pago."
                        : "Todos los trabajos de este corte están pagados."}
                    </p>
                  )}
                </div>
              </details>
            );
          })}
        {!data.entries.some((entry) => entry.active) ? (
          <Empty>No hay trabajos activos en este periodo.</Empty>
        ) : null}
      </Panel>
      <Panel
        title={
          grouping === "day"
            ? "Reporte por día"
            : "Reporte por semana · lunes a domingo"
        }
      >
        {groups.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{grouping === "day" ? "Día" : "Semana desde"}</th>
                  <th className="numeric">Kilos</th>
                  <th className="numeric">Total</th>
                  <th className="numeric">Pagado</th>
                  <th className="numeric">Pendiente</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.key}>
                    <td>{group.key}</td>
                    <td className="numeric">{decimal(group.kilos, 3)}</td>
                    <td className="numeric">{money(group.total)}</td>
                    <td className="numeric">{money(group.paid)}</td>
                    <td className="numeric">{money(group.pending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Sin producción en el periodo seleccionado.</Empty>
        )}
      </Panel>
      <Panel title="Detalle de trabajos">
        {data.entries.map((entry) => (
          <details key={entry.id} className="editor">
            <summary>
              <div>
                <h3>
                  {entry.employee.name} · {entry.product}
                </h3>
                <p className="record-note">
                  {dateKey(entry.worked_on)} ·{" "}
                  {decimal(entry.quantity_milli, 3)} kg ×{" "}
                  {money(entry.rate_cents)}/kg ·{" "}
                  {entry.payment_id
                    ? "Pagado"
                    : entry.active
                      ? "Pendiente"
                      : "Excluido del corte"}
                </p>
              </div>
              <span>{money(entry.total_cents)}</span>
            </summary>
            <div className="editor-body">
              {edit && !entry.payment_id ? (
                <LaborEntryForm
                  slug={company}
                  employees={data.employees}
                  today={today}
                  start={start}
                  end={end}
                  entry={{
                    id: entry.id,
                    employee_id: entry.employee_id,
                    worked_on: dateKey(entry.worked_on),
                    product: entry.product,
                    kilos: decimal(entry.quantity_milli, 3),
                    rate: decimal(entry.rate_cents),
                    active: entry.active,
                    notes: entry.notes,
                  }}
                />
              ) : (
                <p>
                  {entry.notes ? `${entry.notes} · ` : ""}
                  {entry.payment_id
                    ? "Este trabajo está pagado. Para corregirlo, anula su corte en Pagos de mano de obra."
                    : "Trabajo registrado."}
                </p>
              )}
            </div>
          </details>
        ))}
        {!data.entries.length ? (
          <Empty>Registra los kilos elaborados por cada empleado.</Empty>
        ) : null}
      </Panel>
      <Panel title="Pagos de mano de obra">
        <p className="subtitle p-5">
          Cortes cuyo periodo de trabajo coincide con las fechas consultadas.
        </p>
        {data.payments.map((payment) => (
          <details key={payment.id} className="editor">
            <summary>
              <div>
                <h3>
                  {payment.employee.name} ·{" "}
                  {payment.cancelled_at ? "Anulado" : "Pagado"}
                </h3>
                <p className="record-note">
                  Trabajo: {dateKey(payment.period_start)} al{" "}
                  {dateKey(payment.period_end)} · Pago:{" "}
                  {localDate(payment.expense.spent_at, ctx.timezone)}
                </p>
              </div>
              <span>{money(payment.expense.amount_cents)}</span>
            </summary>
            <div className="editor-body">
              {payment.cancelled_at ? (
                <p>Motivo: {payment.cancellation_reason}</p>
              ) : edit ? (
                <CancelLaborPaymentForm
                  slug={company}
                  paymentId={payment.id}
                  start={start}
                  end={end}
                />
              ) : (
                <p>Pago registrado.</p>
              )}
            </div>
          </details>
        ))}
        {!data.payments.length ? (
          <Empty>Los cortes pagados aparecerán aquí.</Empty>
        ) : null}
      </Panel>
    </>
  );
}
