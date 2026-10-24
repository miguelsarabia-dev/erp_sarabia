// Test-only Supabase Auth HTTP double. Never imported by application code.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
type User = {
  id: string;
  email: string;
  aud: string;
  role: string;
  email_confirmed_at: string;
  created_at: string;
  app_metadata: Record<string, string>;
  user_metadata: Record<string, string>;
  identities: unknown[];
};
export const operatorId = "90000000-0000-4000-8000-000000000001";
export async function testAuthServer() {
  const users = new Map<string, User>();
  const mail: { email: string; url: string }[] = [];
  const tokens = new Map<string, User>();
  const add = (email: string, id = randomUUID()) => {
    const user: User = {
      id,
      email,
      aud: "authenticated",
      role: "authenticated",
      email_confirmed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      app_metadata: { provider: "email" },
      user_metadata: {},
      identities: [],
    };
    users.set(email, user);
    return user;
  };
  add("operator@example.test", operatorId);
  const session = (user: User) => {
    const payload = Buffer.from(
      JSON.stringify({
        sub: user.id,
        email: user.email,
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
        aud: "authenticated",
        role: "authenticated",
      }),
    ).toString("base64url");
    return {
      access_token: `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${payload}.local`,
      refresh_token: randomUUID(),
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: "bearer",
      user,
    };
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const data = body ? JSON.parse(body) : {};
    const url = new URL(req.url!, "http://127.0.0.1");
    res.setHeader("Content-Type", "application/json");
    const send = (value: unknown, status = 200) => {
      res.statusCode = status;
      res.end(JSON.stringify(value));
    };
    let current: User | undefined;
    try {
      const token = req.headers.authorization?.replace("Bearer ", "");
      const sub = JSON.parse(
        Buffer.from(token?.split(".")[1] ?? "", "base64url").toString(),
      ).sub;
      current = [...users.values()].find((u) => u.id === sub);
    } catch {}
    if (url.pathname === "/__test/mail") return send(mail);
    if (url.pathname === "/auth/v1/token") {
      const user = users.get(data.email);
      return user
        ? send(session(user))
        : send(
            { msg: "Invalid login credentials", code: "invalid_credentials" },
            400,
          );
    }
    if (url.pathname === "/auth/v1/user")
      return current
        ? send(req.method === "PUT" ? current : current)
        : send({ msg: "Not authenticated" }, 401);
    if (
      url.pathname === "/auth/v1/logout" ||
      url.pathname === "/auth/v1/recover"
    )
      return send({});
    if (url.pathname === "/auth/v1/invite" || url.pathname === "/auth/v1/otp") {
      let user = users.get(data.email);
      if (user && url.pathname.endsWith("invite"))
        return send(
          { msg: "User already registered", code: "email_exists" },
          422,
        );
      user ??= add(data.email);
      const token = randomUUID();
      tokens.set(token, user);
      const target = new URL(
        url.searchParams.get("redirect_to") ??
          data.email_redirect_to ??
          data.options?.emailRedirectTo ??
          "http://localhost:3000/auth/callback",
      );
      target.searchParams.set("token_hash", token);
      target.searchParams.set(
        "type",
        url.pathname.endsWith("invite") ? "invite" : "magiclink",
      );
      mail.push({ email: user.email, url: target.toString() });
      return send(url.pathname.endsWith("invite") ? user : {});
    }
    if (url.pathname === "/auth/v1/verify") {
      const user = tokens.get(data.token_hash);
      if (!user) return send({ msg: "Expired token" }, 400);
      tokens.delete(data.token_hash);
      return send(session(user));
    }
    return send(
      { msg: `Unexpected test Auth request: ${req.method} ${url.pathname}` },
      404,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
