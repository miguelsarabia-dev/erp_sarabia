import "server-only";
import { z } from "zod";
import { cache } from "react";
import { createHash, randomBytes } from "node:crypto";
import {
  actorTransaction,
  companyTransaction,
  audit,
  type Tx,
} from "@/shared/db/context";
import { text, id, role, DomainError, must } from "@/shared/validation";
import { validTimezone } from "@/shared/dates";
import { localAuthEnabled } from "@/modules/identity/local";
import { authAdmin } from "@/modules/identity/supabase";
const timezone = text.refine(validTimezone, "Zona horaria IANA inválida.");
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const companySchema = z.object({
  name: text,
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .min(3)
    .max(60),
  timezone,
  owner_email: z.email().transform((v) => v.toLowerCase()),
});
export function listCompanies(actor: string) {
  return actorTransaction(actor, async (tx) => ({
    memberships: await tx.membership.findMany({
      where: { user_id: actor, active: true, company: { active: true } },
      include: { company: true },
    }),
    operator: Boolean(
      await tx.platformOperator.findUnique({ where: { user_id: actor } }),
    ),
  }));
}
async function operatorOnly(tx: Tx, actor: string) {
  if (!(await tx.platformOperator.findUnique({ where: { user_id: actor } })))
    throw new DomainError("Acceso reservado al operador de plataforma.");
}
async function deliver(email: string, token: string) {
  const base = process.env.NEXT_PUBLIC_APP_URL;
  if (!base) throw new Error("Falta NEXT_PUBLIC_APP_URL.");
  const redirectTo = `${base}/auth/callback?next=${encodeURIComponent(`/invitations/accept?token=${token}`)}`;
  const admin = authAdmin();
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo,
  });
  if (error) {
    if (
      !["email_exists", "user_already_exists"].includes(error.code ?? "") &&
      !/already.*registered/i.test(error.message)
    )
      throw error;
    const { error: otpError } = await admin.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
    });
    if (otpError) throw otpError;
  }
}
export function platformCompanies(actor: string) {
  return actorTransaction(actor, async (tx) => {
    await operatorOnly(tx, actor);
    return tx.company.findMany({ orderBy: { created_at: "desc" } });
  });
}
export async function createCompany(actor: string, input: unknown) {
  if (localAuthEnabled())
    throw new DomainError(
      "En modo de pruebas crea empresas y usuarios con npm run user:local.",
    );
  const data = companySchema.parse(input);
  const token = randomBytes(32).toString("base64url");
  const company = await actorTransaction(actor, async (tx) => {
    await operatorOnly(tx, actor);
    const company = await tx.company.create({
      data: { name: data.name, slug: data.slug, timezone: data.timezone },
    });
    await tx.$queryRaw`SELECT set_config('app.company_id', ${company.id}, true)`;
    await tx.invitation.create({
      data: {
        company_id: company.id,
        email: data.owner_email,
        role: "OWNER",
        token_hash: hash(token),
        expires_at: new Date(Date.now() + 7 * 86400000),
        created_by: actor,
      },
    });
    await audit(
      tx,
      { actorId: actor, companyId: company.id },
      "company.created",
      company.id,
    );
    return company;
  });
  try {
    await deliver(data.owner_email, token);
  } catch {
    throw new DomainError(
      `Empresa creada (${company.slug}), pero no se pudo enviar el correo. Reenvía la invitación desde la administración de plataforma.`,
    );
  }
  return company;
}
export async function resendOwnerInvitation(actor: string, companyId: string) {
  if (localAuthEnabled())
    throw new DomainError(
      "Las invitaciones no están disponibles en modo de pruebas.",
    );
  id.parse(companyId);
  const token = randomBytes(32).toString("base64url");
  const previous = await actorTransaction(actor, async (tx) => {
    await operatorOnly(tx, actor);
    await tx.$queryRaw`SELECT set_config('app.company_id', ${companyId}, true)`;
    const existing = must(
      await tx.invitation.findFirst({
        where: { company_id: companyId, role: "OWNER", accepted_at: null },
        orderBy: { created_at: "desc" },
      }),
      "No hay invitación de Miguel pendiente.",
    );
    await tx.invitation.update({
      where: { id: existing.id },
      data: {
        token_hash: hash(token),
        expires_at: new Date(Date.now() + 7 * 86400000),
      },
    });
    return existing;
  });
  try {
    await deliver(previous.email, token);
  } catch (error) {
    // A failed email must not invalidate the link that was already delivered.
    await actorTransaction(actor, async (tx) => {
      await operatorOnly(tx, actor);
      await tx.invitation.updateMany({
        where: {
          id: previous.id,
          token_hash: hash(token),
          accepted_at: null,
        },
        data: {
          token_hash: previous.token_hash,
          expires_at: previous.expires_at,
        },
      });
    });
    if ((error as { code?: string })?.code === "over_email_send_rate_limit")
      throw new DomainError(
        "Supabase limitó el envío de correos. Espera antes de reenviar; el enlace anterior sigue vigente si no se ha usado.",
      );
    throw error;
  }
}
// React deduplicates this read only within a server-render request.
export const companyContext = cache((actor: string, slug: string) =>
  companyTransaction(actor, slug, "read", async (_tx, ctx) => ctx),
);
export function companyOverview(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => ({
    ctx,
    members: ["OWNER", "ADMIN"].includes(ctx.role)
      ? await tx.membership.findMany({
          include: { user: true },
          orderBy: { created_at: "asc" },
        })
      : [],
    invitations: ["OWNER", "ADMIN"].includes(ctx.role)
      ? await tx.invitation.findMany({
          select: {
            id: true,
            email: true,
            role: true,
            expires_at: true,
            accepted_at: true,
          },
          orderBy: { created_at: "desc" },
        })
      : [],
  }));
}
export function updateSettings(actor: string, slug: string, input: unknown) {
  const data = z.object({ name: text, timezone }).parse(input);
  return companyTransaction(actor, slug, "company.write", async (tx, ctx) => {
    const record = await tx.company.update({
      where: { id: ctx.companyId },
      data,
    });
    await audit(tx, ctx, "company.updated", record.id, {
      name: data.name,
      timezone: data.timezone,
    });
    return record;
  });
}
export async function inviteMember(
  actor: string,
  slug: string,
  input: unknown,
) {
  if (localAuthEnabled())
    throw new DomainError(
      "En modo de pruebas asigna usuarios con npm run user:local.",
    );
  const data = z
    .object({ email: z.email().transform((v) => v.toLowerCase()), role })
    .parse(input);
  if (data.role === "OWNER")
    throw new DomainError("El usuario principal se asigna desde la plataforma.");
  const token = randomBytes(32).toString("base64url");
  await companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    await tx.invitation.updateMany({
      where: { email: data.email, accepted_at: null, role: { not: "OWNER" } },
      data: { expires_at: new Date() },
    });
    await tx.invitation.create({
      data: {
        company_id: ctx.companyId,
        email: data.email,
        role: data.role,
        token_hash: hash(token),
        expires_at: new Date(Date.now() + 7 * 86400000),
        created_by: actor,
      },
    });
    await audit(tx, ctx, "member.invited", data.email, { role: data.role });
  });
  try {
    await deliver(data.email, token);
  } catch {
    throw new DomainError(
      "La invitación quedó pendiente, pero falló el envío. Vuelve a invitar para enviar un nuevo enlace.",
    );
  }
}
export function revokeInvitation(
  actor: string,
  slug: string,
  invitationId: string,
) {
  id.parse(invitationId);
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const invite = must(
      await tx.invitation.findFirst({
        where: { id: invitationId, accepted_at: null, role: { not: "OWNER" } },
      }),
    );
    await tx.invitation.update({
      where: { id: invite.id },
      data: { expires_at: new Date() },
    });
    await audit(tx, ctx, "invitation.revoked", invite.id);
  });
}
export function updateMember(actor: string, slug: string, input: unknown) {
  const data = z.object({ id, role, active: z.boolean() }).parse(input);
  return companyTransaction(actor, slug, "members.write", async (tx, ctx) => {
    const member = must(
      await tx.membership.findFirst({ where: { id: data.id } }),
    );
    if (member.role === "OWNER" || data.role === "OWNER")
      throw new DomainError("No se puede modificar a Miguel en el MVP.");
    if (member.user_id === actor)
      throw new DomainError("No puedes cambiar tu propia membresía.");
    const record = await tx.membership.update({
      where: { id: member.id },
      data: { role: data.role, active: data.active },
    });
    await audit(tx, ctx, "member.updated", member.id, {
      role: data.role,
      active: data.active,
    });
    return record;
  });
}
export function acceptInvitation(actor: string, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new DomainError("Invitación inválida.");
  return actorTransaction(actor, async (tx) => {
    const result = await tx.$queryRaw<
      { slug: string }[]
    >`SELECT * FROM accept_invitation(${hash(token)})`;
    return must(result[0], "La invitación no está disponible.").slug;
  });
}
export function previewInvitation(actor: string, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    throw new DomainError("Invitación inválida.");
  return actorTransaction(actor, async (tx) => {
    const result = await tx.$queryRaw<
      { company_name: string }[]
    >`SELECT * FROM preview_invitation(${hash(token)})`;
    return must(
      result[0],
      "La invitación venció, fue revocada o pertenece a otro correo.",
    );
  });
}

// Directory used by the user filters, including former members for historical records.
export function companyUsers(actor: string, slug: string) {
  return companyTransaction(actor, slug, "read", (tx, ctx) =>
    tx.membership.findMany({
      where: { company_id: ctx.companyId },
      select: {
        user_id: true,
        active: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: { created_at: "asc" },
    }),
  );
}
