import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
const globalDb = globalThis as unknown as { erpDb?: PrismaClient };
export function database() {
  if (!process.env.DATABASE_URL)
    throw new Error("Falta configurar DATABASE_URL.");
  const ca = process.env.DATABASE_CA_CERT_BASE64;
  if (ca) {
    const url = new URL(process.env.DATABASE_URL);
    if (
      ["sslmode", "sslrootcert", "sslcert", "sslkey"].some((key) =>
        url.searchParams.has(key),
      )
    )
      throw new Error(
        "DATABASE_URL no debe incluir parámetros SSL cuando se configura DATABASE_CA_CERT_BASE64.",
      );
  }
  // During development, a schema regeneration can leave the previous client
  // in the global cache after Next.js reloads this module.
  if (
    process.env.NODE_ENV === "development" &&
    globalDb.erpDb &&
    (!globalDb.erpDb.paymentMethod ||
      !globalDb.erpDb.financialAccount ||
      !globalDb.erpDb.employee ||
      !globalDb.erpDb.laborEntry ||
      !globalDb.erpDb.laborPayment ||
      !globalDb.erpDb.expenseConcept ||
      !globalDb.erpDb.expenseItem ||
      !globalDb.erpDb.supplier)
  ) {
    void globalDb.erpDb.$disconnect();
    globalDb.erpDb = undefined;
  }
  if (!globalDb.erpDb)
    globalDb.erpDb = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env.DATABASE_URL,
        ...(ca
          ? {
              ssl: {
                ca: Buffer.from(ca, "base64").toString("utf8"),
                rejectUnauthorized: true,
              },
            }
          : {}),
        max: 2,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 10000,
      }),
    });
  return globalDb.erpDb;
}
