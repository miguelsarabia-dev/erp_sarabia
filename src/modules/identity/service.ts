import "server-only";
import { redirect } from "next/navigation";
import { authClient } from "./supabase";
import { localActor, localAuthEnabled } from "./local";
import { actorTransaction } from "@/shared/db/context";
import { cache } from "react";
export const requireActor = cache(async function requireActor() {
  if (localAuthEnabled()) {
    const actor = await localActor();
    if (!actor) redirect("/login");
    return actor;
  }
  const supabase = await authClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user?.email) redirect("/login");
  if (!user.email_confirmed_at)
    redirect("/login?message=Confirma+tu+correo+para+continuar");
  const [setup] = await actorTransaction(
    user.id,
    (tx) =>
      tx.$queryRaw<
        { pending: boolean; changed_epoch: bigint | null }[]
      >`SELECT * FROM erp_private.password_setup_state()`,
  );
  if (setup?.pending) redirect("/login/password");
  if (setup?.changed_epoch != null) {
    const { data } = await supabase.auth.getClaims();
    const methods = data?.claims.amr;
    const freshPasswordSession =
      data?.claims.sub === user.id &&
      Array.isArray(methods) &&
      methods.some(
        (entry) =>
          typeof entry === "object" &&
          entry.method === "password" &&
          typeof entry.timestamp === "number" &&
          entry.timestamp > Number(setup.changed_epoch),
      );
    if (!freshPasswordSession)
      redirect("/login?message=Entra+con+tu+nueva+contraseña");
  }
  await actorTransaction(user.id, async (tx) => {
    await tx.profile.upsert({
      where: { id: user.id },
      create: {
        id: user.id,
        email: user.email!.toLowerCase(),
        name: String(user.user_metadata?.name ?? ""),
      },
      update: { email: user.email!.toLowerCase() },
    });
  });
  return { id: user.id, email: user.email };
});
