import "server-only";
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { cookies } from "next/headers";

type LocalUser = {
  id: string;
  email: string;
  salt: string;
  passwordHash: string;
};
type Store = { secret: string; users: LocalUser[] };
const demoAuthFile = process.env.ERP_DEMO_AUTH_FILE;
const cookieName = demoAuthFile ? "erp_demo_session" : "erp_test_session";
export function localAuthEnabled() {
  return (
    process.env.AUTH_MODE === "local" ||
    (!process.env.AUTH_MODE && process.env.NODE_ENV === "development")
  );
}
async function store(): Promise<Store | null> {
  try {
    const data = JSON.parse(
      await readFile(demoAuthFile ?? ".local-auth.json", "utf8"),
    ) as Store;
    return data.secret && Array.isArray(data.users) ? data : null;
  } catch {
    return null;
  }
}
export async function localAuthConfigured() {
  return Boolean(await store());
}
function signature(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}
function equal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function localLogin(email: string, password: string) {
  const data = await store();
  const user = data?.users.find((u) => u.email === email.trim().toLowerCase());
  if (
    !data ||
    !user ||
    !equal(
      scryptSync(password, user.salt, 64).toString("hex"),
      user.passwordHash,
    )
  )
    return false;
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      expires: Date.now() + 8 * 60 * 60 * 1000,
      passwordHash: user.passwordHash,
    }),
  ).toString("base64url");
  (await cookies()).set(
    cookieName,
    `${payload}.${signature(payload, data.secret)}`,
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 8 * 60 * 60,
    },
  );
  return true;
}
export async function localActor() {
  const data = await store();
  const value = (await cookies()).get(cookieName)?.value;
  if (!data || !value) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !equal(parts[1], signature(parts[0], data.secret)))
    return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[0], "base64url").toString(),
    ) as { id: string; expires: number; passwordHash: string };
    const user = data.users.find(
      (u) => u.id === payload.id && u.passwordHash === payload.passwordHash,
    );
    return user && payload.expires > Date.now()
      ? { id: user.id, email: user.email }
      : null;
  } catch {
    return null;
  }
}
export async function localLogout() {
  (await cookies()).delete(cookieName);
}
