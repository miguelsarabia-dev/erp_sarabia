import EmbeddedPostgres from "embedded-postgres";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
const port = await new Promise<number>((resolve, reject) => {
  const socket = createServer();
  socket.once("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const address = socket.address();
    const p = typeof address === "object" && address ? address.port : 0;
    socket.close(() => resolve(p));
  });
});
const directory = await mkdtemp(join(tmpdir(), "delitte-pg-test-"));
const db = new EmbeddedPostgres({
  databaseDir: join(directory, "data"),
  user: "postgres",
  password: "local-test-only",
  port,
  persistent: true,
  postgresFlags: ["-h", "127.0.0.1", "-k", directory],
  onLog: () => {},
  onError: () => {},
});
let exitCode = 1;
let started = false;
let restore: EmbeddedPostgres | undefined;
let restoreStarted = false;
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
  await db.createDatabase("erp_test");
  await db.createDatabase("migration_smoke");
  const migrationCode = await run(
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      ...process.env,
      DIRECT_URL: `postgresql://postgres:local-test-only@127.0.0.1:${port}/migration_smoke`,
    },
  );
  if (migrationCode) throw new Error("Migration deployment failed");
  exitCode = await run(
    ["node_modules/vitest/vitest.mjs", "run", "tests/database"],
    {
      ...process.env,
      TEST_DATABASE_URL: `postgresql://postgres:local-test-only@127.0.0.1:${port}/erp_test`,
    },
  );
  if (!exitCode) {
    const source = db.getPgClient("erp_test");
    await source.connect();
    const expected = (
      await source.query("SELECT count(*)::text AS count FROM audit_event")
    ).rows[0].count;
    await source.end();
    await db.stop();
    started = false;
    // A stopped cluster is a consistent physical snapshot; never copy live PGDATA.
    await cp(join(directory, "data"), join(directory, "restore"), {
      recursive: true,
    });
    restore = new EmbeddedPostgres({
      databaseDir: join(directory, "restore"),
      user: "postgres",
      password: "local-test-only",
      port,
      persistent: false,
      postgresFlags: ["-h", "127.0.0.1", "-k", directory],
      onLog: () => {},
      onError: () => {},
    });
    await restore.start();
    restoreStarted = true;
    const restored = restore.getPgClient("erp_test");
    await restored.connect();
    try {
      const count = (
        await restored.query("SELECT count(*)::text AS count FROM audit_event")
      ).rows[0].count;
      if (count !== expected || count === "0")
        throw new Error("Restored audit count differs");
      await restored.query("BEGIN; SET LOCAL ROLE erp_runtime");
      const rows = await restored.query("SELECT * FROM customer");
      await restored.query("ROLLBACK");
      if (rows.rows.length)
        throw new Error("Restored RLS did not deny missing context");
      console.log(
        `Backup/restore verified: ${count} audit events preserved; RLS denies missing context.`,
      );
    } finally {
      await restored.end();
    }
  }
} finally {
  if (restoreStarted) await restore!.stop();
  if (started) await db.stop();
  await rm(directory, { recursive: true, force: true });
}

process.exit(exitCode);
