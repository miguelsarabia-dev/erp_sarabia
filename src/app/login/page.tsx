import { loginAction, recoveryAction } from "@/app/actions";
import {
  localAuthEnabled,
  localAuthConfigured,
} from "@/modules/identity/local";
import { authConfigured } from "@/modules/identity/supabase";
import { Input, Field, Notice } from "@/shared/ui/forms";
import { Submit } from "@/shared/ui/submit";
import { FragmentSession } from "@/modules/identity/fragment-session";
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ message?: string }>;
}) {
  const { message } = await searchParams;
  const local = localAuthEnabled();
  const ready = local ? await localAuthConfigured() : authConfigured();
  return (
    <div className="auth-screen">
      {ready && !local ? <FragmentSession /> : null}
      <aside className="auth-story">
        <div className="brand">
          <span className="brand-symbol">d</span>
          <span>
            delitte<small>Administración</small>
          </span>
        </div>
        <div>
          <p className="eyebrow !text-[#b8cd9f] !mb-6">
            Un lugar para todo tu negocio
          </p>
          <h1>
            Más claridad.
            <br />
            Mejores decisiones.
          </h1>
          <p>
            Clientes, pedidos y finanzas conectados para acompañar el
            crecimiento de tu empresa.
          </p>
        </div>
        <small className="text-[#a9bcae]">
          Nueces Delitte · Hecho para tu día a día
        </small>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <p className="eyebrow">Bienvenido de nuevo</p>
          <h1>Accede a tu espacio</h1>
          <p className="subtitle">
            {local
              ? "Ingresa con tu usuario de pruebas."
              : "Usa el correo con el que recibiste tu invitación."}
          </p>
          <div className="mt-6">
            <Notice message={message} />
            {!ready ? (
              <Notice
                message={
                  local
                    ? "Crea un usuario con npm run user:local para habilitar el acceso."
                    : "Este despliegue necesita la URL y la clave publicable de Supabase en sus variables de entorno."
                }
              />
            ) : null}
          </div>
          <form action={loginAction}>
            <Field label="Correo electrónico">
              <Input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="tu@empresa.com"
                required
                disabled={!ready}
              />
            </Field>
            <Field label="Contraseña">
              <Input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                disabled={!ready}
              />
            </Field>
            {ready ? <Submit>Iniciar sesión →</Submit> : null}
          </form>
          {!local ? (
            <details className="mt-6">
              <summary className="text-xs text-primary">
                ¿Olvidaste tu contraseña?
              </summary>
              <form action={recoveryAction}>
                <Field label="Correo de tu cuenta">
                  <Input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    disabled={!ready}
                  />
                </Field>
                {ready ? (
                  <Submit variant="outline">Enviar enlace</Submit>
                ) : null}
              </form>
            </details>
          ) : null}
          <p className="auth-note">
            Tu acceso y permisos se administran de forma independiente en cada
            empresa.
          </p>
        </div>
      </main>
    </div>
  );
}
