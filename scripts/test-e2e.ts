import EmbeddedPostgres from "embedded-postgres";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { testAuthServer, operatorId } from "../tests/e2e/auth-server";
async function port() {
  return new Promise<number>((resolve, reject) => {
    const socket = createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const address = socket.address();
      const p = typeof address === "object" && address ? address.port : 0;
      socket.close(() => resolve(p));
    });
  });
}
const pgPort = await port();
const appPort = await port();
const directory = await mkdtemp(join(tmpdir(), "delitte-e2e-"));
const db = new EmbeddedPostgres({
  databaseDir: join(directory, "data"),
  user: "postgres",
  password: "local-test-only",
  port: pgPort,
  persistent: false,
  postgresFlags: ["-h", "127.0.0.1", "-k", directory],
  onLog: () => {},
  onError: () => {},
});
let exitCode = 1;
let started = false;
let app: ChildProcess | undefined;
let auth: Awaited<ReturnType<typeof testAuthServer>> | undefined;
async function run(args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, args, { stdio: "inherit", env });
  return new Promise<number>((resolve) =>
    child.on("exit", (code) => resolve(code ?? 1)),
  );
}
try {
  await db.initialise();
  await db.start();
  started = true;
  await db.createDatabase("erp_e2e");
  const admin = db.getPgClient("erp_e2e");
  await admin.connect();
  for (const path of (
    await readdir("prisma/migrations", { withFileTypes: true })
  )
    .filter((p) => p.isDirectory())
    .map((p) => p.name)
    .sort())
    await admin.query(
      await readFile(`prisma/migrations/${path}/migration.sql`, "utf8"),
    );
  await admin.query("ALTER ROLE erp_runtime LOGIN PASSWORD 'local-test-only'");
  await admin.query(
    "INSERT INTO profile(id,email) VALUES($1,'operator@example.test')",
    [operatorId],
  );
  await admin.query("INSERT INTO platform_operator(user_id) VALUES($1)", [
    operatorId,
  ]);
  await admin.end();
  auth = await testAuthServer();
  const env = {
    ...process.env,
    AUTH_MODE: "supabase",
    NEXT_PUBLIC_SUPABASE_URL: auth.url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SECRET_KEY: "test-secret-key",
    NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${appPort}`,
    DATABASE_URL: `postgresql://erp_runtime:local-test-only@127.0.0.1:${pgPort}/erp_e2e`,
    E2E_BASE_URL: `http://127.0.0.1:${appPort}`,
    E2E_AUTH_URL: auth.url,
  };
  if (await run(["node_modules/next/dist/bin/next", "build", "--webpack"], env))
    throw new Error("E2E production build failed");
  app = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    { stdio: "inherit", env },
  );
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      ready = (await fetch(`${env.E2E_BASE_URL}/login`)).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error("Test app did not start");
  exitCode = await run(["node_modules/@playwright/test/cli.js", "test"], env);
} finally {
  if (app) {
    app.kill("SIGTERM");
    await new Promise((resolve) => app!.once("exit", resolve));
  }
  await auth?.close();
  if (started) await db.stop();
  await rm(directory, { recursive: true, force: true });
}

process.exit(exitCode);
