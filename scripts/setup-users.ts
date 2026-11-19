import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const { DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY } =
  process.env;
if (!DIRECT_URL || !NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SECRET_KEY)
  throw new Error(
    "Configura DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SECRET_KEY.",
  );
const auth = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const db = new pg.Client({ connectionString: DIRECT_URL });
await db.connect();
try {
  const company = await db.query<{ id: string }>(
    "SELECT id FROM company WHERE slug='nueces-delitte'",
  );
  if (!company.rows.length)
    throw new Error("No existe la empresa nueces-delitte.");
  for (const account of [
    {
      name: "Miguel",
      email: "miguel@delit.com",
      legacy: "dueno.prueba@example.com",
      role: "OWNER",
      password: process.env.MIGUEL_PASSWORD,
    },
    {
      name: "Laura",
      email: "laura@delit.com",
      legacy: "laura.prueba@example.com",
      role: "ADMIN",
      password: process.env.LAURA_PASSWORD,
    },
  ]) {
    const profiles = await db.query<{ id: string }>(
      "SELECT id FROM profile WHERE lower(email) IN ($1,$2)",
      [account.email, account.legacy],
    );
    if (profiles.rows.length > 1)
      throw new Error(
        `Hay dos perfiles para ${account.email}; revisa sus identidades antes de continuar.`,
      );
    // Preserve the identity used by existing orders, expenses and memberships.
    const id = profiles.rows[0]?.id ?? randomUUID();
    const password = account.password ?? randomBytes(12).toString("base64url");
    const current = await auth.auth.admin.getUserById(id);
    if (current.error && current.error.status !== 404) throw current.error;
    const attributes = {
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: {
        ...current.data.user?.user_metadata,
        name: account.name,
      },
    };
    const result = current.data.user
      ? await auth.auth.admin.updateUserById(id, attributes)
      : await auth.auth.admin.createUser({ id, ...attributes });
    if (result.error) throw result.error;
    if (result.data.user.id !== id)
      throw new Error("Auth devolvió otra identidad.");
    await db.query("BEGIN");
    try {
      await db.query(
        "INSERT INTO profile(id,email,name) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,name=EXCLUDED.name",
        [id, account.email, account.name],
      );
      const membership = await db.query<{ id: string }>(
        "INSERT INTO membership(id,company_id,user_id,role,active) VALUES($1,$2,$3,$4,true) ON CONFLICT(company_id,user_id) DO UPDATE SET role=EXCLUDED.role,active=true RETURNING id",
        [randomUUID(), company.rows[0].id, id, account.role],
      );
      if (account.name === "Laura")
        await db.query(
          "UPDATE company SET laura_membership_id=$1 WHERE id=$2",
          [membership.rows[0].id, company.rows[0].id],
        );
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
    console.log(`${account.name}: ${account.email}\nContraseña: ${password}`);
  }
} finally {
  await db.end();
}
