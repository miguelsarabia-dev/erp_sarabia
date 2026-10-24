import { requireActor } from "@/modules/identity/service";
import { acceptAction } from "@/app/actions";
import { Input, Field, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { previewInvitation } from "@/modules/companies/service";
import { DomainError } from "@/shared/validation";
import Link from "next/link";
export const dynamic = "force-dynamic";
export default async function Accept({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; message?: string }>;
}) {
  const actor = await requireActor();
  const { token, message } = await searchParams;
  try {
    await previewInvitation(actor.id, token ?? "");
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    return (
      <main className="max-w-lg mx-auto p-8 mt-16">
        <h1>Invitación no disponible</h1>
        <p className="subtitle mb-6">{error.message}</p>
        <Link className="link" href="/">
          Ir a mis empresas
        </Link>
      </main>
    );
  }
  return (
    <main className="max-w-lg mx-auto p-8 mt-16">
      <p className="eyebrow">Tu nuevo espacio de trabajo</p>
      <h1>Aceptar invitación</h1>
      <p className="subtitle mb-6">
        Conectado como {actor.email}. Define la contraseña que usarás para
        entrar.
      </p>
      <Notice message={message} />
      <form action={acceptAction} className="grid gap-5">
        <input type="hidden" name="token" value={token ?? ""} />
        <Field
          label="Contraseña de tu cuenta"
          hint="Al menos 12 caracteres. Se actualizará también si ya tenías una cuenta."
        >
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
          />
        </Field>
        <Submit>Unirme a la empresa</Submit>
      </form>
    </main>
  );
}
