import { requireActor } from "@/modules/identity/service";
import { listPaymentMethods } from "@/modules/payments/service";
import { companyOverview } from "@/modules/companies/service";
import {
  settingsAction,
  lauraMembershipAction,
  paymentMethodAction,
  inviteAction,
  memberAction,
  revokeInviteAction,
} from "@/app/actions";
import { can, roleNames } from "@/shared/permissions";
import { PageHeading, Panel } from "@/shared/ui/page";
import { Input, Field, Select, Toggle, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { localDate } from "@/shared/dates";
import { usesSimpleFinance } from "@/modules/funds/locations";
import { linkedLauraMembership } from "@/modules/funds/service";
const editableRoles = ["ADMIN", "SALES", "FINANCE", "VIEWER"] as const;
export default async function Settings({
  params,
  searchParams,
}: {
  params: Promise<{ company: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { company } = await params;
  const actor = await requireActor();
  const [{ ctx, members, invitations }, { message }] = await Promise.all([
    companyOverview(actor.id, company),
    searchParams,
  ]);
  const simple = usesSimpleFinance(company);
  const paymentMethods = simple
    ? []
    : await listPaymentMethods(actor.id, company);
  const lauraMembershipId =
    simple && ctx.role === "OWNER"
      ? await linkedLauraMembership(actor.id, company)
      : null;
  const lauraMembers = members.filter(
    (member) =>
      member.role !== "OWNER" &&
      (member.active || member.id === lauraMembershipId),
  );
  return (
    <>
      <PageHeading
        eyebrow="Tu empresa, a tu medida"
        title="Configuración"
        description="Datos de empresa y acceso de tu equipo."
      />
      <Notice message={message} />
      <Panel title="Empresa">
        <div className="panel-body">
          {can(ctx.role, "company.write") ? (
            <form action={settingsAction.bind(null, company)}>
              <div className="form-grid">
                <Field label="Nombre de la empresa">
                  <Input name="name" defaultValue={ctx.name} required />
                </Field>
                <Field
                  label="Zona horaria IANA"
                  hint="Ejemplo: America/Chihuahua o America/Mexico_City."
                >
                  <Input name="timezone" defaultValue={ctx.timezone} required />
                </Field>
              </div>
              <div className="form-actions">
                <Submit>Guardar configuración</Submit>
                <span className="text-xs text-[#88917f]">Moneda: MXN</span>
              </div>
            </form>
          ) : (
            <p>
              {ctx.name} · MXN · {ctx.timezone}
            </p>
          )}
        </div>
      </Panel>
      {simple && ctx.role === "OWNER" ? (
        <Panel title="Usuario de Laura">
          <div className="panel-body">
            <form action={lauraMembershipAction.bind(null, company)}>
              <Field
                label="Usuario de Laura"
                hint="Este vínculo ayuda a identificar el dinero de Laura en el historial."
              >
                <Select
                  name="laura_membership_id"
                  defaultValue={lauraMembershipId ?? ""}
                >
                  <option value="">Sin vincular</option>
                  {lauraMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.user.name || member.user.email}
                      {member.active ? "" : " (inactivo)"}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="form-actions">
                <Submit>Guardar usuario de Laura</Submit>
              </div>
            </form>
          </div>
        </Panel>
      ) : null}
      {!simple ? (
        <Panel title="Métodos de pago">
          <div className="panel-body">
            {can(ctx.role, "finance.write") ? (
              <form action={paymentMethodAction.bind(null, company)}>
                <div className="form-grid">
                  <Field label="Nuevo método de pago">
                    <Input name="name" required maxLength={200} />
                  </Field>
                  <Toggle name="active" label="Activo" />
                </div>
                <div className="form-actions">
                  <Submit>Agregar método</Submit>
                </div>
              </form>
            ) : null}
            {paymentMethods.map((method) => (
              <div key={method.id} className="mt-4">
                {can(ctx.role, "finance.write") ? (
                  <form action={paymentMethodAction.bind(null, company)}>
                    <input type="hidden" name="id" value={method.id} />
                    <div className="form-grid">
                      <Field label={`Nombre de ${method.name}`}>
                        <Input
                          name="name"
                          defaultValue={method.name}
                          required
                          maxLength={200}
                        />
                      </Field>
                      <Toggle
                        name="active"
                        label="Activo"
                        checked={method.active}
                      />
                    </div>
                    <div className="form-actions">
                      <Submit variant="outline">Guardar método</Submit>
                    </div>
                  </form>
                ) : (
                  <p>
                    {method.name} · {method.active ? "Activo" : "Inactivo"}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
      {can(ctx.role, "members.write") ? (
        <>
          <Panel title="Invitar a tu equipo">
            <div className="panel-body">
              <form action={inviteAction.bind(null, company)}>
                <div className="form-grid">
                  <Field label="Correo electrónico">
                    <Input type="email" name="email" required />
                  </Field>
                  <Field label="Rol">
                    <Select name="role" defaultValue="SALES">
                      {editableRoles.map((role) => (
                        <option value={role} key={role}>
                          {roleNames[role]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="form-actions">
                  <Submit>Enviar invitación</Submit>
                  <span className="text-xs text-[#88917f]">
                    El enlace vence en 7 días.
                  </span>
                </div>
              </form>
            </div>
          </Panel>
          <Panel title="Miembros">
            {members.map((m) => (
              <details key={m.id} className="editor">
                <summary>
                  <div>
                    <h3>{m.user.email}</h3>
                    <p className="record-note">
                      {roleNames[m.role]} · {m.active ? "Activo" : "Revocado"}
                    </p>
                  </div>
                  <span className="badge">
                    {m.role === "OWNER" ? "Miguel" : "Miembro"}
                  </span>
                </summary>
                <div className="editor-body">
                  {m.role !== "OWNER" && m.user_id !== actor.id ? (
                    <form action={memberAction.bind(null, company)}>
                      <input type="hidden" name="id" value={m.id} />
                      <div className="form-grid">
                        <Field label="Rol">
                          <Select name="role" defaultValue={m.role}>
                            {editableRoles.map((role) => (
                              <option value={role} key={role}>
                                {roleNames[role]}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Toggle
                          name="active"
                          label="Acceso activo"
                          checked={m.active}
                        />
                      </div>
                      <div className="form-actions">
                        <Submit>Actualizar acceso</Submit>
                      </div>
                    </form>
                  ) : (
                    <p className="text-sm">Esta membresía está protegida.</p>
                  )}
                </div>
              </details>
            ))}
          </Panel>
          {invitations.length ? (
            <Panel title="Invitaciones">
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Correo</th>
                      <th>Rol</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invitations.map((i) => (
                      <tr key={i.id}>
                        <td>{i.email}</td>
                        <td>{roleNames[i.role]}</td>
                        <td>
                          {i.accepted_at
                            ? "Aceptada"
                            : i.expires_at < new Date()
                              ? "Vencida"
                              : `Vence ${localDate(i.expires_at, ctx.timezone)}`}
                        </td>
                        <td>
                          {!i.accepted_at &&
                          i.expires_at > new Date() &&
                          i.role !== "OWNER" ? (
                            <form
                              action={revokeInviteAction.bind(null, company)}
                            >
                              <input
                                type="hidden"
                                name="invitation_id"
                                value={i.id}
                              />
                              <Submit variant="outline">Revocar enlace</Submit>
                            </form>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
        </>
      ) : null}
    </>
  );
}
