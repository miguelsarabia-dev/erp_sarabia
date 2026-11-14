import { localAuthEnabled } from "@/modules/identity/local";
import { passwordAction } from "@/app/actions";
import { authClient } from "@/modules/identity/supabase";
import { redirect } from "next/navigation";
import { Field, Input, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
export const dynamic = "force-dynamic";
export default async function Password({
  searchParams,
}: {
  searchParams: Promise<{ message?: string }>;
}) {
  if (localAuthEnabled()) redirect("/login");
  const client = await authClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) redirect("/login");
  const { message } = await searchParams;
  return (
    <main className="max-w-md mx-auto p-8 mt-16">
      <h1>Define tu contraseña</h1>
      <Notice message={message} />
      <form action={passwordAction} className="grid gap-5 mt-6">
        <Field label="Nueva contraseña">
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
          />
        </Field>
        <Submit>Guardar contraseña</Submit>
      </form>
    </main>
  );
}
