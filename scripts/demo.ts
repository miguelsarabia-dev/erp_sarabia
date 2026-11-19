import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const host = "127.0.0.1";
const appPort = "3100";
const appUrl = `http://${host}:${appPort}`;
const pgPort = await new Promise<number>((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, host, () => {
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close(() =>
        reject(new Error("No se pudo asignar un puerto local.")),
      );
      return;
    }
    server.close(() => resolve(address.port));
  });
});
const directory = await mkdtemp(join(tmpdir(), "delitte-demo-"));
const adminPassword = randomBytes(24).toString("hex");
const runtimePassword = randomBytes(24).toString("hex");
const db = new EmbeddedPostgres({
  databaseDir: directory,
  user: "postgres",
  password: adminPassword,
  port: pgPort,
  postgresFlags: ["-h", host, "-k", ""],
  persistent: false,
  onLog: (log) => {
    if (!stopping && /\b(?:FATAL|PANIC):/.test(log)) console.error(log.trim());
  },
});

const authFile = join(directory, "auth.json");
const databaseAddress = `@${host}:${pgPort}/postgres`;
const env = {
  ...process.env,
  AUTH_MODE: "local",
  ERP_DEMO_AUTH_FILE: authFile,
  DATABASE_URL: `postgresql://erp_runtime:${runtimePassword}${databaseAddress}`,
  DATABASE_CA_CERT_BASE64: "",
  DIRECT_URL: `postgresql://postgres:${adminPassword}${databaseAddress}`,
  DOTENV_PATH: join(directory, ".env"),
  NEXT_PUBLIC_APP_URL: appUrl,
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SECRET_KEY: "",
};

let child: ChildProcess | undefined;
let stopping = false;
let started = false;
let exitCode = 0;
function stop() {
  stopping = true;
  child?.kill("SIGTERM");
}
function run(...args: string[]) {
  if (stopping) throw new Error("Demo interrumpida.");
  return new Promise<void>((resolve, reject) => {
    const command = spawn(process.execPath, args, { env, stdio: "inherit" });
    child = command;
    command.once("error", reject);
    command.once("close", (code, signal) => {
      child = undefined;
      if (code === 0 || stopping) resolve();
      else reject(new Error(`${args[0]} terminó con ${signal ?? code}.`));
    });
  });
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
try {
  await db.initialise();
  await db.start();
  started = true;
  await run("node_modules/prisma/build/index.js", "migrate", "deploy");
  await run("node_modules/prisma/build/index.js", "generate");

  // The seed services use the same restricted runtime role as the app.
  process.env.DATABASE_URL = env.DATABASE_URL;
  process.env.DATABASE_CA_CERT_BASE64 = "";
  const { seedDemo, demoOwnerEmail, demoPassword } =
    await import("./demo-data");
  const { database } = await import("../src/shared/db/client");
  const admin = db.getPgClient("postgres", host);
  await admin.connect();
  try {
    // runtimePassword is generated above from hex digits.
    await admin.query(
      `ALTER ROLE erp_runtime LOGIN PASSWORD '${runtimePassword}'`,
    );
    await seedDemo(admin, authFile);
  } finally {
    await Promise.all([admin.end(), database().$disconnect()]);
  }

  console.log(`\nDemo local · ${appUrl}/login`);
  console.log(`Miguel · ${demoOwnerEmail} · ${demoPassword}\n`);
  await run(
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    host,
    "--port",
    appPort,
  );
} catch (error) {
  if (!stopping) {
    console.error("La demo se detuvo.", error);
    exitCode = 1;
  }
} finally {
  // EmbeddedPostgres already stops and removes its directory on SIGINT/SIGTERM.
  if (!stopping || !started) {
    try {
      if (started) await db.stop();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
if (!stopping) process.exit(exitCode);
