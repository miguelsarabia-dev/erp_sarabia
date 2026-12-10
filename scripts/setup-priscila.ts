import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const { DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } =
  process.env;
if (!DIRECT_URL || !NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY)
  throw new Error("Configura la conexión administrativa y Supabase.");

const email = "priscila@delitte.com";
const auth = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const db = new pg.Client({ connectionString: DIRECT_URL });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [email]);
  const company = await db.query<{ id: string }>(
    "SELECT id FROM public.company WHERE slug = 'nueces-delitte' AND active",
  );
  if (company.rows.length !== 1) throw new Error("Empresa no disponible.");
  const companyId = company.rows[0].id;
  const existing = await db.query<{ id: string; managed: boolean }>(
    "SELECT id, coalesce(raw_app_meta_data->>'erp_provisioned' = $1, false) AS managed FROM auth.users WHERE lower(email) = $1",
    [email],
  );
  if (existing.rows.length > 1 || existing.rows.some((user) => !user.managed))
    throw new Error("La cuenta existente requiere verificar su identidad.");

  const id = existing.rows[0]?.id ?? randomUUID();
  const password = existing.rows.length
    ? undefined
    : randomBytes(20).toString("base64url");
  if (password) {
    const result = await auth.auth.admin.createUser({
      id,
      email,
      password,
      email_confirm: true,
      user_metadata: { name: "Priscila" },
      app_metadata: { erp_provisioned: email },
    });
    if (result.error) throw result.error;
    if (result.data.user.id !== id)
      throw new Error("Auth devolvió otra identidad.");
  }

  await db.query(
    "INSERT INTO public.profile(id,email,name) VALUES($1,$2,'Priscila') ON CONFLICT(id) DO NOTHING",
    [id, email],
  );
  await db.query(
    "INSERT INTO erp_private.password_setup(user_id) VALUES($1) ON CONFLICT DO NOTHING",
    [id],
  );
  await db.query(
    "INSERT INTO public.membership(id,company_id,user_id,role) VALUES($1,$2,$3,'SALES') ON CONFLICT(company_id,user_id) DO NOTHING",
    [randomUUID(), companyId, id],
  );
  const membership = await db.query<{ id: string }>(
    "SELECT id FROM public.membership WHERE company_id=$1 AND user_id=$2 AND role='SALES' AND active",
    [companyId, id],
  );
  if (!membership.rows[0])
    throw new Error("La membresía de ventas no está activa.");
  await db.query(
    "INSERT INTO erp_private.scoped_sales_membership(company_id,membership_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    [companyId, membership.rows[0].id],
  );
  await db.query("COMMIT");
  if (password) console.log(`Contraseña temporal de ${email}: ${password}`);
  else console.log(`Membresía verificada para ${email}.`);
} catch (error) {
  await db.query("ROLLBACK");
  throw error;
} finally {
  await db.end();
}
