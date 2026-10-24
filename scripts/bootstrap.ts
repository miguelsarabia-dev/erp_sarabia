import "dotenv/config";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
const {
  DIRECT_URL,
  NEXT_PUBLIC_SUPABASE_URL,
  SUPABASE_SECRET_KEY,
  OPERATOR_USER_ID,
  RUNTIME_DATABASE_PASSWORD,
} = process.env;
if (
  !DIRECT_URL ||
  !NEXT_PUBLIC_SUPABASE_URL ||
  !SUPABASE_SECRET_KEY ||
  !OPERATOR_USER_ID ||
  !RUNTIME_DATABASE_PASSWORD
)
  throw new Error(
    "Required: DIRECT_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, OPERATOR_USER_ID, RUNTIME_DATABASE_PASSWORD",
  );
const auth = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});
const {
  data: { user },
  error,
} = await auth.auth.admin.getUserById(OPERATOR_USER_ID);
if (error || !user?.email || !user.email_confirmed_at)
  throw new Error(
    "El operador debe ser un usuario confirmado de Supabase Auth.",
  );
const db = new pg.Client({ connectionString: DIRECT_URL });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query(
    "INSERT INTO profile(id,email,name) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email",
    [user.id, user.email.toLowerCase(), user.user_metadata?.name ?? ""],
  );
  await db.query(
    "INSERT INTO platform_operator(user_id) VALUES($1) ON CONFLICT DO NOTHING",
    [user.id],
  );
  const { rows } = await db.query(
    "SELECT format('ALTER ROLE erp_runtime LOGIN PASSWORD %L', $1::text) AS statement",
    [RUNTIME_DATABASE_PASSWORD],
  );
  await db.query(rows[0].statement);
  await db.query("COMMIT");
  console.log(
    "Operador y credencial de ejecución configurados. Ningún secreto se imprime.",
  );
} catch (error) {
  await db.query("ROLLBACK");
  throw error;
} finally {
  await db.end();
}
