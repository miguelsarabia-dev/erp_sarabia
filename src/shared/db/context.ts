import "server-only";
import { database } from "./client";
import type { Prisma } from "@/generated/prisma/client";
import { can, type Permission, type Role } from "@/shared/permissions";
import { DomainError, must } from "@/shared/validation";
export type Tx = Prisma.TransactionClient;
export type CompanyContext = {
  actorId: string;
  companyId: string;
  slug: string;
  timezone: string;
  role: Role;
  name: string;
};
export async function actorTransaction<T>(
  actorId: string,
  work: (tx: Tx) => Promise<T>,
) {
  return database().$transaction(
    async (tx) => {
      const roles = await tx.$queryRaw<
        { rolname: string; rolbypassrls: boolean; rolsuper: boolean }[]
      >`SELECT rolname, rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`;
      if (
        roles[0]?.rolname !== "erp_runtime" ||
        roles[0].rolbypassrls ||
        roles[0].rolsuper
      )
        throw new Error(
          "La conexión de ejecución debe utilizar erp_runtime sin BYPASSRLS.",
        );
      await tx.$queryRaw`SELECT set_config('app.actor_id', ${actorId}, true), set_config('app.company_id', '', true)`;
      return work(tx);
    },
    { maxWait: 10000, timeout: 15000 },
  );
}
export async function companyTransaction<T>(
  actorId: string,
  slug: string,
  permission: Permission,
  work: (tx: Tx, ctx: CompanyContext) => Promise<T>,
) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    throw new DomainError("Empresa no disponible.");
  return actorTransaction(actorId, async (tx) => {
    const company = must(
      await tx.company.findUnique({
        where: { slug },
        include: { memberships: { where: { user_id: actorId, active: true } } },
      }),
      "Empresa no disponible.",
    );
    const member = company.memberships[0];
    if (!company.active || !member || !can(member.role, permission))
      throw new DomainError("No tienes permiso para esta operación.");
    await tx.$queryRaw`SELECT set_config('app.company_id', ${company.id}, true)`;
    return work(tx, {
      actorId,
      companyId: company.id,
      slug,
      timezone: company.timezone,
      role: member.role,
      name: company.name,
    });
  });
}
export async function audit(
  tx: Tx,
  ctx: Pick<CompanyContext, "actorId" | "companyId">,
  action: string,
  entityId: string,
  details: Prisma.InputJsonObject = {},
) {
  await tx.auditEvent.create({
    data: {
      company_id: ctx.companyId,
      actor_id: ctx.actorId,
      action,
      entity_id: entityId,
      details,
    },
  });
}
