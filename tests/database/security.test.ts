import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import pg from "pg";
const ids = {
  a: "10000000-0000-4000-8000-000000000001",
  b: "10000000-0000-4000-8000-000000000002",
  owner: "20000000-0000-4000-8000-000000000001",
  sales: "20000000-0000-4000-8000-000000000002",
  finance: "20000000-0000-4000-8000-000000000003",
  viewer: "20000000-0000-4000-8000-000000000004",
  outsider: "20000000-0000-4000-8000-000000000005",
  customerA: "30000000-0000-4000-8000-000000000001",
  customerB: "30000000-0000-4000-8000-000000000002",
  product: "40000000-0000-4000-8000-000000000001",
  order: "50000000-0000-4000-8000-000000000001",
  payment: "60000000-0000-4000-8000-000000000001",
};
let memory: PGlite | undefined;
let native: pg.Client | undefined;
async function query<T extends pg.QueryResultRow = Record<string, unknown>>(
  sql: string,
  args: unknown[] = [],
) {
  return memory ? memory.query<T>(sql, args) : native!.query<T>(sql, args);
}
async function exec(sql: string) {
  if (memory) await memory.exec(sql);
  else await native!.query(sql);
}
async function scoped<T>(
  actor: string,
  company: string,
  work: () => Promise<T>,
) {
  await exec("BEGIN; SET LOCAL ROLE erp_runtime");
  try {
    await query(
      "SELECT set_config('app.actor_id',$1,true),set_config('app.company_id',$2,true)",
      [actor, company],
    );
    const result = await work();
    await exec("COMMIT");
    return result;
  } catch (e) {
    await exec("ROLLBACK");
    throw e;
  }
}
beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL) {
    native = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await native.connect();
  } else memory = await PGlite.create();
  // Match Supabase's explicit API-role grants, beyond PostgreSQL's PUBLIC grant.
  await exec(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  END $$;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;`);
  const migrations = await readdir("prisma/migrations", {
    withFileTypes: true,
  });
  for (const path of migrations
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort())
    await exec(
      await readFile(`prisma/migrations/${path}/migration.sql`, "utf8"),
    );
  await query(
    "INSERT INTO company(id,name,slug) VALUES($1,'Delitte','delitte'),($2,'Otra','otra')",
    [ids.a, ids.b],
  );
  for (const [key, email] of [
    ["owner", "owner@test.local"],
    ["sales", "sales@test.local"],
    ["finance", "finance@test.local"],
    ["viewer", "viewer@test.local"],
    ["outsider", "outsider@test.local"],
  ] as const)
    await query("INSERT INTO profile(id,email) VALUES($1,$2)", [
      ids[key],
      email,
    ]);
  for (const [user, role] of [
    [ids.owner, "OWNER"],
    [ids.sales, "SALES"],
    [ids.finance, "FINANCE"],
    [ids.viewer, "VIEWER"],
  ])
    await query(
      'INSERT INTO membership(id,company_id,user_id,role) VALUES(gen_random_uuid(),$1,$2,$3::"Role")',
      [ids.a, user, role],
    );
  await query(
    "INSERT INTO membership(id,company_id,user_id,role) VALUES(gen_random_uuid(),$1,$2,'OWNER')",
    [ids.b, ids.owner],
  );
  await query(
    "INSERT INTO customer(id,company_id,name) VALUES($1,$2,'Cliente A'),($3,$4,'Cliente B')",
    [ids.customerA, ids.a, ids.customerB, ids.b],
  );
  await query(
    "INSERT INTO product(id,company_id,name,sku,price_cents) VALUES($1,$2,'Paquete','P-1',10000)",
    [ids.product, ids.a],
  );
});
afterAll(async () => {
  await memory?.close();
  await native?.end();
});
it("keeps invitation functions inaccessible to Supabase API roles", async () => {
  const result = await query<{
    role: string;
    can_accept: boolean;
    can_preview: boolean;
  }>(`
    SELECT role,
      has_function_privilege(role,'public.accept_invitation(text)','EXECUTE') AS can_accept,
      has_function_privilege(role,'public.preview_invitation(text)','EXECUTE') AS can_preview
    FROM unnest(ARRAY['anon','authenticated','erp_runtime']) AS role
    ORDER BY role
  `);
  expect(result.rows).toEqual([
    { role: "anon", can_accept: false, can_preview: false },
    { role: "authenticated", can_accept: false, can_preview: false },
    { role: "erp_runtime", can_accept: true, can_preview: true },
  ]);
});
describe("aislamiento y políticas con credencial real de ejecución", () => {
  it("deniega datos sin contexto", async () => {
    await exec("BEGIN; SET LOCAL ROLE erp_runtime");
    try {
      expect((await query("SELECT * FROM customer")).rows).toHaveLength(0);
    } finally {
      await exec("ROLLBACK");
    }
  });
  it("un miembro de dos empresas sólo consulta la seleccionada", async () => {
    const a = await scoped(ids.owner, ids.a, () =>
      query<{ name: string }>("SELECT name FROM customer"),
    );
    expect(a.rows.map((r) => r.name)).toEqual(["Cliente A"]);
    const b = await scoped(ids.owner, ids.b, () =>
      query<{ name: string }>("SELECT name FROM customer"),
    );
    expect(b.rows.map((r) => r.name)).toEqual(["Cliente B"]);
  });
  it("un extraño no obtiene datos aunque manipule la empresa", async () =>
    expect(
      (await scoped(ids.outsider, ids.a, () => query("SELECT * FROM customer")))
        .rows,
    ).toHaveLength(0));
  it("permite resolver membresías propias antes de seleccionar empresa", async () =>
    expect(
      (await scoped(ids.owner, "", () => query("SELECT * FROM membership")))
        .rows,
    ).toHaveLength(2));
  it("no filtra datos entre transacciones del pool", async () => {
    await scoped(ids.owner, ids.a, () => query("SELECT * FROM customer"));
    await exec("BEGIN; SET LOCAL ROLE erp_runtime");
    try {
      expect((await query("SELECT * FROM customer")).rows).toHaveLength(0);
    } finally {
      await exec("ROLLBACK");
    }
  });
  it("bloquea escrituras de consulta", async () => {
    await expect(
      scoped(ids.viewer, ids.a, () =>
        query(
          "INSERT INTO customer(id,company_id,name) VALUES(gen_random_uuid(),$1,'Ataque')",
          [ids.a],
        ),
      ),
    ).rejects.toThrow();
  });
  it("finanzas no puede escribir catálogo", async () => {
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE product SET price_cents=1 WHERE id=$1", [ids.product]),
      ),
    ).rejects.toThrow();
  });
  it("ventas no puede escribir gastos", async () => {
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by) VALUES(gen_random_uuid(),$1,'X','X',100,now(),'X',$2)",
          [ids.a, ids.sales],
        ),
      ),
    ).rejects.toThrow();
  });
  it("ventas no puede elevar su rol", async () => {
    const r = await scoped(ids.sales, ids.a, () =>
      query(
        "UPDATE membership SET role='OWNER' WHERE user_id=$1 RETURNING id",
        [ids.sales],
      ),
    );
    expect(r.rows).toHaveLength(0);
  });
  it("impide referencias entre empresas aun con IDs válidos", async () => {
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO sales_order(id,company_id,customer_id,number,created_by) VALUES(gen_random_uuid(),$1,$2,99,$3)",
          [ids.a, ids.customerB, ids.sales],
        ),
      ),
    ).rejects.toThrow();
  });
  it("revocación se aplica en la próxima operación", async () => {
    await query("UPDATE membership SET active=false WHERE user_id=$1", [
      ids.viewer,
    ]);
    expect(
      (await scoped(ids.viewer, ids.a, () => query("SELECT * FROM customer")))
        .rows,
    ).toHaveLength(0);
    await query("UPDATE membership SET active=true WHERE user_id=$1", [
      ids.viewer,
    ]);
  });
});
describe("invariantes financieras en PostgreSQL", () => {
  it("crea borrador, valida cantidades y confirma", async () => {
    await scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO sales_order(id,company_id,customer_id,number,created_by,subtotal_cents,total_cents) VALUES($1,$2,$3,1,$4,10000,10000)",
        [ids.order, ids.a, ids.customerA, ids.sales],
      ),
    );
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO order_item(id,company_id,order_id,product_id,product_name,unit,quantity_milli,price_cents,total_cents) VALUES(gen_random_uuid(),$1,$2,$3,'Paquete','pieza',500,10000,5000)",
          [ids.a, ids.order, ids.product],
        ),
      ),
    ).rejects.toThrow();
    await scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO order_item(id,company_id,order_id,product_id,product_name,unit,quantity_milli,price_cents,total_cents) VALUES(gen_random_uuid(),$1,$2,$3,'Paquete','pieza',1000,10000,10000)",
        [ids.a, ids.order, ids.product],
      ),
    );
    await scoped(ids.sales, ids.a, () =>
      query(
        "UPDATE sales_order SET status='CONFIRMED',confirmed_at=now() WHERE id=$1",
        [ids.order],
      ),
    );
  });
  it("conserva importes y líneas confirmadas", async () => {
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "UPDATE sales_order SET total_cents=1,subtotal_cents=1 WHERE id=$1",
          [ids.order],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.sales, ids.a, () =>
        query("DELETE FROM order_item WHERE order_id=$1", [ids.order]),
      ),
    ).rejects.toThrow();
  });
  it("acepta abono y bloquea sobrepago", async () => {
    await scoped(ids.finance, ids.a, () =>
      query(
        "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key) VALUES($1,$2,$3,6000,'transferencia',now(),$4,'first')",
        [ids.payment, ids.a, ids.order, ids.finance],
      ),
    );
    await expect(
      scoped(ids.finance, ids.a, () =>
        query(
          "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key) VALUES(gen_random_uuid(),$1,$2,5000,'transferencia',now(),$3,'excess')",
          [ids.a, ids.order, ids.finance],
        ),
      ),
    ).rejects.toThrow();
  });
  it("bloquea cancelar con abonos y mutar cobros", async () => {
    await expect(
      scoped(ids.sales, ids.a, () =>
        query("UPDATE sales_order SET status='CANCELLED' WHERE id=$1", [
          ids.order,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE payment SET amount_cents=1 WHERE id=$1", [ids.payment]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("DELETE FROM payment WHERE id=$1", [ids.payment]),
      ),
    ).rejects.toThrow();
  });
  it("reversa una vez, preserva historial y permite cancelar", async () => {
    await scoped(ids.finance, ids.a, () =>
      query(
        "INSERT INTO payment_reversal(id,company_id,payment_id,reason,created_by) VALUES(gen_random_uuid(),$1,$2,'Registro duplicado',$3)",
        [ids.a, ids.payment, ids.finance],
      ),
    );
    await expect(
      scoped(ids.finance, ids.a, () =>
        query(
          "INSERT INTO payment_reversal(id,company_id,payment_id,reason,created_by) VALUES(gen_random_uuid(),$1,$2,'Otra corrección',$3)",
          [ids.a, ids.payment, ids.finance],
        ),
      ),
    ).rejects.toThrow();
    await scoped(ids.sales, ids.a, () =>
      query(
        "UPDATE sales_order SET status='CANCELLED',cancelled_at=now() WHERE id=$1",
        [ids.order],
      ),
    );
    expect(
      (await scoped(ids.owner, ids.a, () => query("SELECT * FROM payment")))
        .rows,
    ).toHaveLength(1);
  });
  it("bloquea cobrar pedidos cancelados", async () => {
    await expect(
      scoped(ids.finance, ids.a, () =>
        query(
          "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key) VALUES(gen_random_uuid(),$1,$2,100,'efectivo',now(),$3,'cancelled')",
          [ids.a, ids.order, ids.finance],
        ),
      ),
    ).rejects.toThrow();
  });
});
describe("invitaciones", () => {
  const tokenHash = createHash("sha256").update("test-token").digest("hex");
  it("asocia correo, caducidad y consumo único", async () => {
    await query(
      "INSERT INTO invitation(id,company_id,email,role,token_hash,expires_at,created_by) VALUES(gen_random_uuid(),$1,'outsider@test.local','VIEWER',$2,now()+interval '1 day',$3)",
      [ids.a, tokenHash, ids.owner],
    );
    await expect(
      scoped(ids.sales, "", () =>
        query("SELECT * FROM accept_invitation($1)", [tokenHash]),
      ),
    ).rejects.toThrow();
    const result = await scoped(ids.outsider, "", () =>
      query<{ slug: string }>("SELECT * FROM accept_invitation($1)", [
        tokenHash,
      ]),
    );
    expect(result.rows[0].slug).toBe("delitte");
    await expect(
      scoped(ids.outsider, "", () =>
        query("SELECT * FROM accept_invitation($1)", [tokenHash]),
      ),
    ).rejects.toThrow();
  });
});
describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "casos de uso con Prisma y conexiones PostgreSQL independientes",
  () => {
    let serviceOrder: string;
    let servicePayment: string;
    beforeAll(async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-24T18:00:00Z"));
      await query("ALTER ROLE erp_runtime LOGIN PASSWORD 'local-test-only'");
      const url = new URL(process.env.TEST_DATABASE_URL!);
      url.username = "erp_runtime";
      url.password = "local-test-only";
      process.env.DATABASE_URL = url.toString();
    });
    afterAll(async () => {
      vi.useRealTimers();
      const { database } = await import("@/shared/db/client");
      await database().$disconnect();
    });
    it("crea cliente, producto y pedido fraccionario desde los servicios", async () => {
      const { saveCustomer } = await import("@/modules/crm/service");
      const { saveProduct } = await import("@/modules/catalog/service");
      const { saveOrder, transitionOrder } =
        await import("@/modules/orders/service");
      const customer = await saveCustomer(ids.sales, "delitte", {
        name: "Cliente servicio",
        email: "",
        active: true,
      });
      const product = await saveProduct(ids.sales, "delitte", {
        name: "Nuez kg",
        sku: "KG-SERVICE",
        unit: "kg",
        allows_fractional: true,
        price_cents: "200.00",
        active: true,
      });
      const order = await saveOrder(ids.sales, "delitte", {
        customer_id: customer.id,
        discount: "10.00",
        shipping: "10.00",
        items: [{ product_id: product.id, quantity: "0.500", price: "200.00" }],
      });
      serviceOrder = order.id;
      expect(order.total_cents).toBe(10000n);
      await transitionOrder(ids.sales, "delitte", order.id, "CONFIRMED");
    });
    it("rechaza referencias de otra empresa y permisos manipulados", async () => {
      const { saveCustomer } = await import("@/modules/crm/service");
      const { getOrder } = await import("@/modules/orders/service");
      await expect(
        saveCustomer(ids.sales, "delitte", {
          id: ids.customerB,
          name: "Ataque",
          email: "",
          active: true,
        }),
      ).rejects.toThrow();
      await expect(
        saveCustomer(ids.viewer, "delitte", {
          name: "Ataque",
          email: "",
          active: true,
        }),
      ).rejects.toThrow();
      await expect(getOrder(ids.sales, "otra", serviceOrder)).rejects.toThrow();
    });
    it("serializa dos abonos que juntos excederían el saldo", async () => {
      const { recordPayment } = await import("@/modules/payments/service");
      const payments = await Promise.allSettled(
        [
          "70000000-0000-4000-8000-000000000001",
          "70000000-0000-4000-8000-000000000002",
        ].map((key) =>
          recordPayment(ids.finance, "delitte", {
            order_id: serviceOrder,
            amount: "60.00",
            method: "Transferencia",
            reference: "CONCURRENT",
            paid_at: "2026-10-24T10:00",
            idempotency_key: key,
          }),
        ),
      );
      expect(payments.filter((p) => p.status === "fulfilled")).toHaveLength(1);
      expect(payments.filter((p) => p.status === "rejected")).toHaveLength(1);
      const success = payments.find((p) => p.status === "fulfilled");
      if (success?.status === "fulfilled") servicePayment = success.value.id;
      const { rows } = await query<{ total: string }>(
        "SELECT sum(amount_cents)::text AS total FROM payment WHERE order_id=$1",
        [serviceOrder],
      );
      expect(rows[0].total).toBe("6000");
    });
    it("reintentos idénticos no duplican un cobro", async () => {
      const { rows } = await query<{ idempotency_key: string }>(
        "SELECT idempotency_key FROM payment WHERE id=$1",
        [servicePayment],
      );
      const { recordPayment } = await import("@/modules/payments/service");
      const again = await recordPayment(ids.finance, "delitte", {
        order_id: serviceOrder,
        amount: "60.00",
        method: "Transferencia",
        reference: "CONCURRENT",
        paid_at: "2026-10-24T10:00",
        idempotency_key: rows[0].idempotency_key,
      });
      expect(again.id).toBe(servicePayment);
    });
    it("registra gasto y calcula cobros, saldo y gastos sin perder centavos", async () => {
      const { saveExpense } = await import("@/modules/expenses/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      await saveExpense(ids.finance, "delitte", {
        concept: "Transporte",
        category: "Logística",
        responsible: "Equipo",
        amount: "12.34",
        spent_at: "2026-10-24T10:00",
        active: true,
      });
      const result = await dashboard(
        ids.finance,
        "delitte",
        "2026-10-24",
        "2026-10-24",
      );
      expect(result.collected).toBe(6000n);
      expect(result.spent).toBe(1234n);
      expect(result.receivable).toBe(4000n);
    });
    it("el reverso retira el ingreso y permite cancelar conservando la auditoría", async () => {
      const { reversePayment } = await import("@/modules/payments/service");
      const { transitionOrder } = await import("@/modules/orders/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      await expect(
        transitionOrder(ids.sales, "delitte", serviceOrder, "CANCELLED"),
      ).rejects.toThrow();
      await reversePayment(
        ids.finance,
        "delitte",
        servicePayment,
        "Error de captura",
      );
      await transitionOrder(ids.sales, "delitte", serviceOrder, "CANCELLED");
      const result = await dashboard(
        ids.owner,
        "delitte",
        "2026-10-24",
        "2026-10-24",
      );
      expect(result.collected).toBe(0n);
      expect(result.receivable).toBe(0n);
      const history = await scoped(ids.owner, ids.a, () =>
        query("SELECT * FROM audit_event WHERE entity_id=$1", [servicePayment]),
      );
      expect(history.rows).toHaveLength(2);
    });
  },
);
describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "alta administrativa",
  () => {
    it("crea empresa e invitación inicial sin dar acceso operativo al operador", async () => {
      await query("INSERT INTO platform_operator(user_id) VALUES($1)", [
        ids.owner,
      ]);
      const { createCompany } = await import("@/modules/companies/service");
      await expect(
        createCompany(ids.owner, {
          name: "Empresa nueva",
          slug: "empresa-nueva",
          timezone: "America/Chihuahua",
          owner_email: "new-owner@test.local",
        }),
      ).rejects.toThrow("Empresa creada");
      const result = await query(
        "SELECT * FROM company WHERE slug='empresa-nueva'",
      );
      expect(result.rows).toHaveLength(1);
    });
  },
);
