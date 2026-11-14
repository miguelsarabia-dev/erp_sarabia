import "dotenv/config";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import pg from "pg";

type User = { id: string; email: string; salt: string; passwordHash: string };
type Store = { secret: string; users: User[] };
const args = process.argv.slice(2);
function option(name: string) {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? undefined : args[index + 1];
}
const email = option("email")?.trim().toLowerCase();
const slug = option("company");
const companyName = option("company-name");
const role = option("role") ?? "OWNER";
const password = option("password") ?? randomBytes(6).toString("base64url");
if (
  !email ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  !process.env.DIRECT_URL ||
  (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) ||
  !["OWNER", "ADMIN", "SALES", "FINANCE", "VIEWER"].includes(role) ||
  !password ||
  (companyName && !slug)
) {
  throw new Error(
    "Uso: npm run user:local -- --email usuario@ejemplo.com [--password clave] [--operator] [--company identificador --company-name Nombre --role OWNER|ADMIN|SALES|FINANCE|VIEWER]. Requiere DIRECT_URL.",
  );
}
let data: Store;
try {
  data = JSON.parse(await readFile(".local-auth.json", "utf8")) as Store;
  if (!data.secret || !Array.isArray(data.users))
    throw new Error("Formato inválido");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  data = { secret: randomBytes(32).toString("hex"), users: [] };
}
const existing = data.users.find((user) => user.email === email);
const user: User = {
  id: existing?.id ?? randomUUID(),
  email,
  salt: randomBytes(16).toString("hex"),
  passwordHash: "",
};
user.passwordHash = scryptSync(password, user.salt, 64).toString("hex");
const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query(
    "INSERT INTO profile(id,email) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email",
    [user.id, user.email],
  );
  if (args.includes("--operator"))
    await db.query(
      "INSERT INTO platform_operator(user_id) VALUES($1) ON CONFLICT DO NOTHING",
      [user.id],
    );
  if (slug) {
    if (companyName)
      await db.query(
        "INSERT INTO company(id,name,slug) VALUES($1,$2,$3) ON CONFLICT(slug) DO NOTHING",
        [randomUUID(), companyName, slug],
      );
    const company = await db.query("SELECT id FROM company WHERE slug=$1", [
      slug,
    ]);
    if (!company.rows.length)
      throw new Error("La empresa no existe; usa --company-name para crearla.");
    await db.query(
      "INSERT INTO membership(id,company_id,user_id,role,active) VALUES($1,$2,$3,$4,true) ON CONFLICT(company_id,user_id) DO UPDATE SET role=EXCLUDED.role, active=true",
      [randomUUID(), company.rows[0].id, user.id, role],
    );
  }
  await db.query("COMMIT");
} catch (error) {
  await db.query("ROLLBACK");
  if (
    (error as { constraint?: string }).constraint === "profile_auth_user_fk"
  ) {
    throw new Error(
      "La base de datos vincula profile con auth.users mediante profile_auth_user_fk; no puede crear una identidad local hasta adaptar esa restricción.",
    );
  }
  throw error;
} finally {
  await db.end();
}
data.users = [...data.users.filter((u) => u.email !== email), user];
await writeFile(".local-auth.json", JSON.stringify(data, null, 2) + "\n", {
  mode: 0o600,
});
console.log(
  `Usuario de pruebas: ${email}\nContraseña: ${password}${slug ? `\nEmpresa: ${slug} (${role})` : ""}${args.includes("--operator") ? "\nOperador de plataforma" : ""}`,
);
