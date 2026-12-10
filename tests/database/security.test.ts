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
let cashAccountId: string;
const simpleCompany = "10000000-0000-4000-8000-000000000003";
const simpleOwner = "20000000-0000-4000-8000-000000000006";
const laura = "20000000-0000-4000-8000-000000000007";
const lauraMember = "21000000-0000-4000-8000-000000000007";
const simpleOrder = "50000000-0000-4000-8000-000000000003";
const testCreditId = "80000000-0000-4000-8000-000000000001";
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
    .sort()) {
    if (path === "202611140001_simple_finance") {
      await exec(`
        INSERT INTO profile(id,email) VALUES('${simpleOwner}','dueno@test.local'),('${laura}','laura@test.local');
        INSERT INTO company(id,name,slug) VALUES('${simpleCompany}','Nueces Delitte','nueces-delitte');
        INSERT INTO membership(id,company_id,user_id,role) VALUES
          (gen_random_uuid(),'${simpleCompany}','${simpleOwner}','OWNER'),
          ('${lauraMember}','${simpleCompany}','${laura}','SALES');
        INSERT INTO financial_account(code,name,type,holder_id) VALUES
          ('historical-bank','Débito histórico','DEBIT','${simpleOwner}'),
          ('historical-credit','Crédito histórico','CREDIT','${simpleOwner}');
        INSERT INTO customer(id,company_id,name) VALUES('30000000-0000-4000-8000-000000000003','${simpleCompany}','Cliente histórico');
        INSERT INTO product(id,company_id,name,sku,price_cents) VALUES('40000000-0000-4000-8000-000000000003','${simpleCompany}','Nuez','N-1',10000);
        INSERT INTO sales_order(id,company_id,customer_id,number,created_by,subtotal_cents,total_cents)
          VALUES('${simpleOrder}','${simpleCompany}','30000000-0000-4000-8000-000000000003',1,'${simpleOwner}',10000,10000);
        INSERT INTO order_item(id,company_id,order_id,product_id,product_name,unit,quantity_milli,price_cents,total_cents)
          VALUES(gen_random_uuid(),'${simpleCompany}','${simpleOrder}','40000000-0000-4000-8000-000000000003','Nuez','pieza',1000,10000,10000);
        UPDATE sales_order SET status='CONFIRMED',confirmed_at=now() WHERE id='${simpleOrder}';
      `);
      await scoped(laura, simpleCompany, () =>
        exec(`
        INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id,payment_type)
          SELECT gen_random_uuid(),'${simpleCompany}',v.concept,'Otros',100,now(),'Laura','${laura}',a.id,v.method
          FROM (VALUES ('Efectivo de Laura anterior','cash-user:${simpleCompany}:${laura}','Efectivo'),
                       ('Efectivo de empresa anterior','cash-company:${simpleCompany}','Efectivo')) v(concept,code,method)
          JOIN financial_account a ON a.code=v.code;
      `),
      );
      await scoped(simpleOwner, simpleCompany, () =>
        exec(`
        INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id,payment_type)
          SELECT gen_random_uuid(),'${simpleCompany}',v.concept,'Otros',100,now(),'Miguel','${simpleOwner}',a.id,v.method
          FROM (VALUES ('Crédito anterior','historical-credit','Tarjeta de crédito'),
                       ('Efectivo de Miguel anterior','cash-user:${simpleCompany}:${simpleOwner}','Efectivo'),
                       ('Efectivo de Laura capturado por Miguel','cash-user:${simpleCompany}:${laura}','Efectivo')) v(concept,code,method)
          JOIN financial_account a ON a.code=v.code;
        INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key,account_id)
          SELECT gen_random_uuid(),'${simpleCompany}','${simpleOrder}',100,'Transferencia',now(),'${simpleOwner}','legacy',id
          FROM financial_account WHERE code='historical-bank';
      `),
      );
    }
    await exec(
      await readFile(`prisma/migrations/${path}/migration.sql`, "utf8"),
    );
  }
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
  cashAccountId = (
    await query<{ id: string }>(
      "SELECT id FROM financial_account WHERE code=$1",
      [`cash-company:${ids.a}`],
    )
  ).rows[0].id;
  await query(
    "INSERT INTO financial_account(id,name,type,holder_id) VALUES($1,'Test crédito','CREDIT',$2)",
    [testCreditId, ids.owner],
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
describe("catálogo de métodos de pago", () => {
  it("crea opciones iniciales por empresa y limita la lectura al ámbito", async () => {
    const result = await scoped(ids.finance, ids.a, () =>
      query<{ name: string; company_id: string }>(
        "SELECT name, company_id FROM payment_method ORDER BY name",
      ),
    );
    expect(result.rows.map((row) => row.name)).toEqual([
      "Efectivo",
      "Tarjeta",
      "Transferencia",
    ]);
    expect(result.rows.every((row) => row.company_id === ids.a)).toBe(true);
  });
  it("permite administrar métodos a finanzas y bloquea a ventas", async () => {
    await scoped(ids.finance, ids.a, () =>
      query(
        "INSERT INTO payment_method(company_id, name) VALUES ($1, 'Cheque')",
        [ids.a],
      ),
    );
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO payment_method(company_id, name) VALUES ($1, 'Otro')",
          [ids.a],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query(
          "INSERT INTO payment_method(company_id, name) VALUES ($1, ' transferencia ')",
          [ids.a],
        ),
      ),
    ).rejects.toThrow();
  });
});
describe("aislamiento y políticas con credencial real de ejecución", () => {
  it("atribuye clientes al usuario autenticado y protege su identidad", async () => {
    const customerId = "30000000-0000-4000-8000-000000000099";
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO customer(id,company_id,name,created_by) VALUES($1,$2,'Falso',$3)",
          [customerId, ids.a, ids.owner],
        ),
      ),
    ).rejects.toThrow();
    await scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO customer(id,company_id,name,created_by) VALUES($1,$2,'Propio',$3)",
        [customerId, ids.a, ids.sales],
      ),
    );
    await expect(
      scoped(ids.sales, ids.a, () =>
        query("UPDATE customer SET created_by=$1 WHERE id=$2", [
          ids.owner,
          customerId,
        ]),
      ),
    ).rejects.toThrow();
    const members = await scoped(ids.viewer, ids.a, () =>
      query<{ user_id: string }>(
        "SELECT user_id FROM membership WHERE company_id=$1",
        [ids.a],
      ),
    );
    expect(members.rows.map((m) => m.user_id)).toContain(ids.sales);
    await query("DELETE FROM customer WHERE id=$1", [customerId]);
  });
  it("limita a ventas con alcance propio sin cambiar el acceso del propietario", async () => {
    await query(
      "INSERT INTO erp_private.scoped_sales_membership SELECT company_id,id FROM membership WHERE company_id=$1 AND user_id=$2",
      [ids.a, ids.sales],
    );
    try {
      const readCustomer = () =>
        query("SELECT id FROM customer WHERE id=$1", [ids.customerA]);
      expect((await scoped(ids.sales, ids.a, readCustomer)).rows).toHaveLength(
        0,
      );
      expect((await scoped(ids.owner, ids.a, readCustomer)).rows).toHaveLength(
        1,
      );
      await expect(
        scoped(ids.sales, ids.a, () =>
          query(
            "INSERT INTO sales_order(id,company_id,customer_id,number,created_by) VALUES(gen_random_uuid(),$1,$2,999,$3)",
            [ids.a, ids.customerA, ids.sales],
          ),
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await query(
        "DELETE FROM erp_private.scoped_sales_membership WHERE company_id=$1",
        [ids.a],
      );
    }
  });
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
  it("permite actualizar la entrega de un pedido confirmado", async () => {
    const result = await scoped(ids.sales, ids.a, () =>
      query<{
        delivery_status: string;
        delivery_method: string;
        delivery_date: string;
      }>(
        `UPDATE sales_order SET delivery_status='PROCESSING', delivery_method='LA_42',
         delivery_date='2026-11-01', version=version+1 WHERE id=$1
         RETURNING delivery_status, delivery_method, delivery_date::text`,
        [ids.order],
      ),
    );
    expect(result.rows[0]).toEqual({
      delivery_status: "PROCESSING",
      delivery_method: "LA_42",
      delivery_date: "2026-11-01",
    });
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
        "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key,account_id) VALUES($1,$2,$3,6000,'transferencia',now(),$4,'first',(SELECT id FROM financial_account WHERE code='cash-company:'||$2::uuid::text))",
        [ids.payment, ids.a, ids.order, ids.finance],
      ),
    );
    await expect(
      scoped(ids.finance, ids.a, () =>
        query(
          "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key,account_id) VALUES(gen_random_uuid(),$1,$2,5000,'transferencia',now(),$3,'excess',(SELECT id FROM financial_account WHERE code='cash-company:'||$1::uuid::text))",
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
          "INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key,account_id) VALUES(gen_random_uuid(),$1,$2,100,'efectivo',now(),$3,'cancelled',(SELECT id FROM financial_account WHERE code='cash-company:'||$1::uuid::text))",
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
    it("espera una conexión disponible cuando el pool está ocupado", async () => {
      const { actorTransaction } = await import("@/shared/db/context");
      let started = 0;
      let releaseReady!: () => void;
      const ready = new Promise<void>((resolve) => {
        releaseReady = resolve;
      });
      const occupied = Array.from({ length: 2 }, () =>
        actorTransaction(ids.owner, async (tx) => {
          if (++started === 2) releaseReady();
          await tx.$queryRaw`SELECT pg_sleep(3)::text`;
        }),
      );
      await ready;
      const queued = actorTransaction(ids.owner, async (tx) => {
        const rows = await tx.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
        return rows[0].ok;
      });
      expect(await queued).toBe(1);
      await Promise.all(occupied);
    }, 12000);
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
        unit: "kg",
        allows_fractional: true,
        price_cents: "200.00",
        active: true,
      });
      expect(product.sku).toMatch(/^NUEZ-KG-[A-F0-9]{12}$/);
      const duplicate = await saveProduct(ids.sales, "delitte", {
        name: "Nuez kg",
        unit: "kg",
        allows_fractional: true,
        price_cents: "200.00",
        active: true,
      });
      expect(duplicate.sku).not.toBe(product.sku);
      const updated = await saveProduct(ids.sales, "delitte", {
        id: product.id,
        name: "Nuez renombrada",
        unit: "kg",
        allows_fractional: true,
        price_cents: "200.00",
        active: true,
      });
      expect(updated.sku).toBe(product.sku);
      expect(() =>
        saveProduct(ids.sales, "delitte", {
          name: "Unidad inválida",
          unit: "inventada",
          allows_fractional: false,
          price_cents: "1.00",
          active: true,
        }),
      ).toThrow();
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
    it("guarda y recupera los datos de entrega de un pedido confirmado", async () => {
      const { saveDelivery, getOrder } =
        await import("@/modules/orders/service");
      const before = await getOrder(ids.sales, "delitte", serviceOrder);
      await saveDelivery(ids.sales, "delitte", serviceOrder, {
        version: String(before.version),
        delivery_status: "PROCESSING",
        delivery_method: "HOME",
        delivery_address: "Calle de prueba 123",
        delivery_date: "2026-11-01",
      });
      const after = await getOrder(ids.sales, "delitte", serviceOrder);
      expect(after.delivery_status).toBe("PROCESSING");
      expect(after.delivery_method).toBe("HOME");
      expect(after.delivery_address).toBe("Calle de prueba 123");
      expect(after.delivery_date?.toISOString()).toBe(
        "2026-11-01T00:00:00.000Z",
      );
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
            account_id: cashAccountId,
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
        account_id: cashAccountId,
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
        account_id: testCreditId,
        concept: "Transporte",
        category: "Transporte y logística",
        responsible: "Laura",
        payment_type: "Tarjeta de crédito",
        amount: "12.34",
        spent_at: "2026-10-24T10:00",
        active: true,
      });
      const saved = await query<{ payment_type: string }>(
        "SELECT payment_type FROM expense WHERE concept = 'Transporte'",
      );
      expect(saved.rows[0].payment_type).toBe("Tarjeta de crédito");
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

describe("privacidad de movimientos y cuentas", () => {
  it("permite seleccionar cuentas de Miguel pero protege gastos y auditorías ajenos", async () => {
    const own = await scoped(ids.sales, ids.a, () =>
      query<{ id: string }>(
        "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id) VALUES(gen_random_uuid(),$1,'Propio Laura','Otros',100,now(),'Laura',$2,$3) RETURNING id",
        [ids.a, ids.sales, testCreditId],
      ),
    );
    const other = await scoped(ids.owner, ids.a, () =>
      query<{ id: string }>(
        "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id) VALUES(gen_random_uuid(),$1,'Privado Miguel','Otros',200,now(),'Miguel',$2,$3) RETURNING id",
        [ids.a, ids.owner, testCreditId],
      ),
    );
    const visible = await scoped(ids.sales, ids.a, () =>
      query<{ id: string }>("SELECT id FROM expense"),
    );
    expect(visible.rows.some((r) => r.id === own.rows[0].id)).toBe(true);
    expect(visible.rows.some((r) => r.id === other.rows[0].id)).toBe(false);
    const changed = await scoped(ids.sales, ids.a, () =>
      query("UPDATE expense SET amount_cents=1 WHERE id=$1 RETURNING id", [
        other.rows[0].id,
      ]),
    );
    expect(changed.rows).toHaveLength(0);
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "UPDATE financial_account SET name='Ajena' WHERE id=$1 RETURNING id",
          [testCreditId],
        ),
      ).then((r) => {
        if (!r.rows.length) throw new Error("denied");
      }),
    ).rejects.toThrow();
    const otherCash = (
      await query<{ id: string }>(
        "SELECT id FROM financial_account WHERE code=$1",
        [`cash-company:${ids.b}`],
      )
    ).rows[0].id;
    await expect(
      scoped(ids.sales, ids.a, () =>
        query(
          "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id) VALUES(gen_random_uuid(),$1,'Cruce','Otros',100,now(),'Laura',$2,$3)",
          [ids.a, ids.sales, otherCash],
        ),
      ),
    ).rejects.toThrow();
    await scoped(ids.owner, ids.a, () =>
      query("UPDATE expense SET active=false WHERE id IN ($1,$2)", [
        own.rows[0].id,
        other.rows[0].id,
      ]),
    );
  });
  it("restringe funciones y tablas nuevas ante la API pública y sin contexto", async () => {
    const privileges = await query<{ allowed: boolean }>(
      "SELECT has_table_privilege('authenticated','financial_account','SELECT') OR has_table_privilege('anon','credit_card_payment','SELECT') AS allowed",
    );
    expect(privileges.rows[0].allowed).toBe(false);
    const total = await scoped(ids.outsider, ids.a, () =>
      query<{ total: string }>(
        "SELECT erp_private.order_paid($1)::text AS total",
        [ids.order],
      ),
    );
    expect(total.rows[0].total).toBe("0");
    expect(
      (
        await scoped(ids.owner, "", () =>
          query("SELECT * FROM financial_account"),
        )
      ).rows,
    ).toHaveLength(0);
  });
});

describe("migración de origen y destino en Nueces Delitte", () => {
  it("exige clasificación en altas y mantiene el flujo anterior en otras empresas", async () => {
    await expect(
      scoped(laura, simpleCompany, () =>
        query(
          `
      INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by)
      VALUES(gen_random_uuid(),$1,'Inválido','Otros',100,now(),'Laura',$2)
    `,
          [simpleCompany, laura],
        ),
      ),
    ).rejects.toThrow("Fund location required");
    await expect(
      scoped(laura, simpleCompany, () =>
        query(
          `
      INSERT INTO payment(id,company_id,order_id,amount_cents,method,paid_at,created_by,idempotency_key)
      VALUES(gen_random_uuid(),$1,$2,100,'',now(),$3,'invalido')
    `,
          [simpleCompany, simpleOrder, laura],
        ),
      ),
    ).rejects.toThrow("Fund location required");
    await expect(
      scoped(ids.owner, ids.a, () =>
        query(
          `
      INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,fund_location,account_id)
      VALUES(gen_random_uuid(),$1,'Inválido','Otros',100,now(),'Miguel',$2,'OWNER_BANK',$3)
    `,
          [ids.a, ids.owner, cashAccountId],
        ),
      ),
    ).rejects.toThrow("Fund location unavailable");
  });

  it("conserva el historial y limita las clasificaciones a los movimientos visibles", async () => {
    const locations = (actor: string, company = simpleCompany) =>
      scoped(actor, company, () =>
        query<{ location: string }>(
          "SELECT location FROM erp_private.historical_fund_locations($1) ORDER BY location",
          [simpleCompany],
        ),
      );
    expect(
      (await locations(simpleOwner)).rows.map((row) => row.location),
    ).toEqual(["OWNER_BANK", "OWNER_CASH"]);
    expect((await locations(laura)).rows).toHaveLength(0);
    await expect(
      scoped(laura, simpleCompany, () =>
        query("UPDATE company SET laura_membership_id=$1 WHERE id=$2", [
          lauraMember,
          simpleCompany,
        ]),
      ),
    ).rejects.toThrow();
    const otherMember = (
      await query<{ id: string }>(
        "SELECT id FROM membership WHERE company_id=$1 AND user_id=$2",
        [ids.a, ids.sales],
      )
    ).rows[0].id;
    await expect(
      scoped(simpleOwner, simpleCompany, () =>
        query("UPDATE company SET laura_membership_id=$1 WHERE id=$2", [
          otherMember,
          simpleCompany,
        ]),
      ),
    ).rejects.toThrow("Invalid Laura membership");
    await scoped(simpleOwner, simpleCompany, () =>
      query("UPDATE company SET laura_membership_id=$1 WHERE id=$2", [
        lauraMember,
        simpleCompany,
      ]),
    );
    expect(
      (await locations(simpleOwner)).rows.map((row) => row.location),
    ).toEqual(["OWNER_BANK", "OWNER_CASH", "LAURA_CASH"]);
    expect((await locations(laura)).rows.map((row) => row.location)).toEqual([
      "LAURA_CASH",
    ]);
    expect((await locations(ids.owner, ids.a)).rows).toHaveLength(0);
    expect(
      (
        await query(
          "SELECT method,fund_location FROM payment WHERE order_id=$1",
          [simpleOrder],
        )
      ).rows,
    ).toEqual([{ method: "Transferencia", fund_location: null }]);
  });
});

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "clasificación y filtros en Nueces Delitte",
  () => {
    it("filtra antes de paginar y conserva el autor y la auditoría de cada corrección", async () => {
      const { listExpenses, saveExpense } =
        await import("@/modules/expenses/service");
      const { saveLauraMembership } = await import("@/modules/funds/service");
      await saveLauraMembership(simpleOwner, "nueces-delitte", "");
      await saveLauraMembership(simpleOwner, "nueces-delitte", lauraMember);
      await expect(
        saveLauraMembership(laura, "nueces-delitte", ""),
      ).rejects.toThrow();
      const ownerHistory = await listExpenses(simpleOwner, "nueces-delitte");
      expect(
        ownerHistory.find(
          (expense) =>
            expense.concept === "Efectivo de Laura capturado por Miguel",
        )?.origin,
      ).toBe("LAURA_CASH");
      const historicalCredit = ownerHistory.find(
        (expense) => expense.concept === "Crédito anterior",
      )!;
      expect(historicalCredit).toMatchObject({
        origin: null,
        payment_type: "Tarjeta de crédito",
      });
      const unclassified = await listExpenses(
        simpleOwner,
        "nueces-delitte",
        1,
        "",
        "unclassified",
      );
      expect(unclassified.map((expense) => expense.concept).sort()).toEqual([
        "Crédito anterior",
        "Efectivo de empresa anterior",
      ]);
      const input = {
        concept: "Gasto cruzado",
        category: "Otros",
        amount: "5",
        spent_at: "2026-11-06T10:00",
        responsible: "Laura",
      };
      const cross = await saveExpense(laura, "nueces-delitte", {
        ...input,
        fund_location: "OWNER_BANK",
      });
      await saveExpense(simpleOwner, "nueces-delitte", {
        ...input,
        id: cross.id,
        fund_location: "OWNER_CASH",
      });
      const own = await listExpenses(
        laura,
        "nueces-delitte",
        1,
        "",
        "OWNER_CASH",
      );
      expect(own).toMatchObject([
        { id: cross.id, origin: "OWNER_CASH", created_by: laura },
      ]);
      const audit = await query<{ details: object }>(
        "SELECT details FROM audit_event WHERE entity_id=$1 AND action='expense.updated'",
        [cross.id],
      );
      expect(audit.rows[0].details).toMatchObject({
        before: { fund_location: "OWNER_BANK" },
        after: { fund_location: "OWNER_CASH" },
      });
      await scoped(simpleOwner, simpleCompany, () =>
        query(
          `
        INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,fund_location)
        SELECT gen_random_uuid(),$1,'Gasto reciente','Otros',100,'2026-11-14'::timestamptz+n*interval '1 minute','Miguel',$2,
          CASE WHEN n <= 200 THEN 'LAURA_BANK'::"FundLocation" ELSE 'OWNER_CASH'::"FundLocation" END
        FROM generate_series(1,401) AS n
      `,
          [simpleCompany, simpleOwner],
        ),
      );
      const first = await listExpenses(
        simpleOwner,
        "nueces-delitte",
        1,
        simpleOwner,
        "LAURA_BANK",
      );
      const second = await listExpenses(
        simpleOwner,
        "nueces-delitte",
        2,
        simpleOwner,
        "LAURA_BANK",
      );
      expect(first).toHaveLength(200);
      expect(second).toHaveLength(0);
      expect(
        await listExpenses(
          simpleOwner,
          "nueces-delitte",
          2,
          simpleOwner,
          "OWNER_CASH",
        ),
      ).toHaveLength(2);
    });

    it("conserva el saldo del pedido, los métodos históricos y el destino al reintentar el cobro", async () => {
      const { recordPayment, listPayments, reversePayment, savePaymentMethod } =
        await import("@/modules/payments/service");
      const { getOrder } = await import("@/modules/orders/service");
      const { initializeOwnerAccounts } =
        await import("@/modules/accounts/service");
      const historical = await listPayments(
        simpleOwner,
        "nueces-delitte",
        1,
        "",
        "OWNER_BANK",
      );
      expect(historical).toMatchObject([
        { method: "Transferencia", destination: "OWNER_BANK" },
      ]);
      await expect(
        initializeOwnerAccounts(simpleOwner, "nueces-delitte"),
      ).rejects.toThrow("origen y destino");
      await expect(
        savePaymentMethod(simpleOwner, "nueces-delitte", {
          name: "Otro",
          active: true,
        }),
      ).rejects.toThrow("origen y destino");
      const input = {
        order_id: simpleOrder,
        amount: "3",
        paid_at: "2026-11-06T10:00",
        idempotency_key: "90000000-0000-4000-8000-000000000007",
        fund_location: "LAURA_BANK",
      };
      const payment = await recordPayment(laura, "nueces-delitte", input);
      expect((await recordPayment(laura, "nueces-delitte", input)).id).toBe(
        payment.id,
      );
      await expect(
        recordPayment(laura, "nueces-delitte", {
          ...input,
          fund_location: "OWNER_BANK",
        }),
      ).rejects.toThrow("otros datos");
      const detail = await getOrder(laura, "nueces-delitte", simpleOrder);
      expect(detail.paid_cents).toBe(400n);
      expect(detail.payments).toMatchObject([
        { id: payment.id, destination: "LAURA_BANK", method: "" },
      ]);
      await reversePayment(
        laura,
        "nueces-delitte",
        payment.id,
        "Destino incorrecto",
      );
      expect(
        (await getOrder(laura, "nueces-delitte", simpleOrder)).paid_cents,
      ).toBe(100n);
      expect(
        (
          await listPayments(
            simpleOwner,
            "nueces-delitte",
            1,
            laura,
            "LAURA_BANK",
          )
        )[0].reversal?.reason,
      ).toBe("Destino incorrecto");
    });
  },
);

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "cuentas integradas en los servicios",
  () => {
    let debit: string;
    let credit: string;
    let sale: string;
    let expenseId: string;
    let repayment: string;
    const paymentTime = "2026-11-06T10:00";
    it("crea las siete cuentas una sola vez y las comparte con saldos independientes", async () => {
      const { initializeOwnerAccounts, accountOverview, accountOptions } =
        await import("@/modules/accounts/service");
      await initializeOwnerAccounts(ids.owner, "delitte");
      await initializeOwnerAccounts(ids.owner, "delitte");
      const own = await accountOverview(ids.owner, "delitte");
      const preset = own.accounts.filter((a) =>
        a.code.startsWith(`owner:${ids.owner}:`),
      );
      expect(preset).toHaveLength(7);
      debit = preset.find((a) => a.name === "BBVA · Débito")!.id;
      credit = preset.find((a) => a.name === "BBVA · Crédito")!.id;
      expect(
        (await accountOptions(ids.sales, "delitte")).some(
          (a) => a.id === debit,
        ),
      ).toBe(true);
      const other = await accountOverview(ids.owner, "otra");
      expect(other.accounts.find((a) => a.id === debit)?.balance).toBe(0n);
      expect(other.accounts.find((a) => a.id === credit)?.balance).toBe(0n);
      await expect(
        initializeOwnerAccounts(ids.sales, "delitte"),
      ).rejects.toThrow();
    });
    it("conserva el total del pedido sin revelar cobros ajenos ni permitir sobrepagos", async () => {
      const { saveOrder, transitionOrder, getOrder } =
        await import("@/modules/orders/service");
      const { recordPayment, listPayments, reversePayment } =
        await import("@/modules/payments/service");
      const order = await saveOrder(ids.sales, "delitte", {
        customer_id: ids.customerA,
        discount: "0",
        shipping: "0",
        items: [{ product_id: ids.product, quantity: "1", price: "100" }],
      });
      sale = order.id;
      await transitionOrder(ids.sales, "delitte", sale, "CONFIRMED");
      const input = {
        order_id: sale,
        account_id: debit,
        amount: "60",
        method: "Transferencia",
        paid_at: paymentTime,
        idempotency_key: "90000000-0000-4000-8000-000000000001",
      };
      const ownerPayment = await recordPayment(ids.owner, "delitte", input);
      const detail = await getOrder(ids.sales, "delitte", sale);
      expect(detail.paid_cents).toBe(6000n);
      expect(detail.payments).toHaveLength(0);
      await expect(
        recordPayment(ids.sales, "delitte", {
          ...input,
          amount: "50",
          idempotency_key: "90000000-0000-4000-8000-000000000002",
        }),
      ).rejects.toThrow("supera");
      await expect(
        reversePayment(ids.sales, "delitte", ownerPayment.id, "Ajeno"),
      ).rejects.toThrow();
      await recordPayment(ids.sales, "delitte", {
        ...input,
        amount: "40",
        idempotency_key: "90000000-0000-4000-8000-000000000003",
      });
      expect(
        (await listPayments(ids.sales, "delitte")).every(
          (p) => p.created_by === ids.sales,
        ),
      ).toBe(true);
      expect((await getOrder(ids.sales, "delitte", sale)).paid_cents).toBe(
        10000n,
      );
      const { listOrders } = await import("@/modules/orders/service");
      expect(
        (await listOrders(ids.sales, "delitte")).find((o) => o.id === sale)
          ?.paid_cents,
      ).toBe(10000n);
    });
    it("un gasto a crédito crea deuda; el pago reduce deuda y banco sin sumar otro gasto", async () => {
      const { saveExpense, listExpenses } =
        await import("@/modules/expenses/service");
      const { accountOverview, payCreditCard } =
        await import("@/modules/accounts/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      const expense = await saveExpense(ids.sales, "delitte", {
        account_id: credit,
        concept: "Compra TDC Laura",
        category: "Otros",
        responsible: "Laura",
        amount: "20",
        spent_at: paymentTime,
        active: true,
      });
      expenseId = expense.id;
      expect(expense.payment_type).toBe("Tarjeta de crédito");
      expect(
        (await listExpenses(ids.sales, "delitte")).every(
          (e) => e.created_by === ids.sales,
        ),
      ).toBe(true);
      const before = await dashboard(
        ids.owner,
        "delitte",
        "2026-11-06",
        "2026-11-06",
      );
      const input = {
        source_account_id: debit,
        credit_account_id: credit,
        amount: "10",
        paid_at: paymentTime,
        reference: "Pago parcial",
        idempotency_key: "90000000-0000-4000-8000-000000000004",
      };
      const paid = await payCreditCard(ids.owner, "delitte", input);
      repayment = paid.id;
      expect((await payCreditCard(ids.owner, "delitte", input)).id).toBe(
        paid.id,
      );
      await expect(
        payCreditCard(ids.owner, "delitte", { ...input, amount: "11" }),
      ).rejects.toThrow();
      const overview = await accountOverview(ids.owner, "delitte");
      expect(overview.accounts.find((a) => a.id === credit)?.balance).toBe(
        1000n,
      );
      expect(overview.accounts.find((a) => a.id === debit)?.balance).toBe(
        9000n,
      );
      expect(
        (await dashboard(ids.owner, "delitte", "2026-11-06", "2026-11-06"))
          .spent,
      ).toBe(before.spent);
      expect(
        (await accountOverview(ids.owner, "otra")).accounts.find(
          (a) => a.id === debit,
        )?.balance,
      ).toBe(0n);
      const limited = await accountOverview(ids.sales, "delitte");
      expect(limited.accounts.every((a) => a.balance === null)).toBe(true);
      expect(limited.cardPayments).toHaveLength(0);
      await expect(
        payCreditCard(ids.sales, "delitte", {
          ...input,
          idempotency_key: "90000000-0000-4000-8000-000000000005",
        }),
      ).rejects.toThrow();
    });
    it("las correcciones de gastos y la anulación de pagos recalculan saldos", async () => {
      const { saveExpense } = await import("@/modules/expenses/service");
      const { accountOverview, cancelCardPayment, saveAccount } =
        await import("@/modules/accounts/service");
      await cancelCardPayment(
        ids.owner,
        "delitte",
        repayment,
        "Registro equivocado",
      );
      await saveExpense(ids.sales, "delitte", {
        id: expenseId,
        account_id: credit,
        concept: "Compra TDC Laura",
        category: "Otros",
        responsible: "Laura",
        amount: "30",
        spent_at: paymentTime,
        active: true,
      });
      let data = await accountOverview(ids.owner, "delitte");
      expect(data.accounts.find((a) => a.id === credit)?.balance).toBe(3000n);
      expect(data.accounts.find((a) => a.id === debit)?.balance).toBe(10000n);
      await saveExpense(ids.sales, "delitte", {
        id: expenseId,
        account_id: credit,
        concept: "Compra TDC Laura",
        category: "Otros",
        responsible: "Laura",
        amount: "30",
        spent_at: paymentTime,
        active: false,
      });
      await saveAccount(ids.owner, "delitte", {
        id: credit,
        name: "BBVA · Crédito",
        type: "CREDIT",
        active: false,
      });
      await expect(
        saveExpense(ids.sales, "delitte", {
          account_id: credit,
          concept: "Inactiva",
          category: "Otros",
          responsible: "Laura",
          amount: "1",
          spent_at: paymentTime,
          active: true,
        }),
      ).rejects.toThrow("activa");
      data = await accountOverview(ids.owner, "delitte");
      expect(data.accounts.find((a) => a.id === credit)?.balance).toBe(0n);
    });
  },
);

describe("seguridad de mano de obra", () => {
  const employee = "a0000000-0000-4000-8000-000000000001";
  const work = "a0000000-0000-4000-8000-000000000002";
  it("aísla empleados por empresa y rechaza escrituras de consulta", async () => {
    await scoped(simpleOwner, simpleCompany, () =>
      query(
        "INSERT INTO employee(id,company_id,name,created_by) VALUES($1,$2,'Empleado de prueba',$3)",
        [employee, simpleCompany, simpleOwner],
      ),
    );
    expect(
      (await scoped(ids.owner, ids.a, () => query("SELECT * FROM employee")))
        .rows,
    ).toHaveLength(0);
    await expect(
      scoped(ids.viewer, ids.a, () =>
        query(
          "INSERT INTO employee(company_id,name,created_by) VALUES($1,'Sin permiso',$2)",
          [ids.a, ids.viewer],
        ),
      ),
    ).rejects.toThrow();
  });
  it("protege el cálculo, la autoría y las referencias entre empresas", async () => {
    const insert =
      "INSERT INTO labor_entry(id,company_id,employee_id,worked_on,product,quantity_milli,rate_cents,total_cents,created_by) VALUES($1,$2,$3,'2026-11-18','Nuez garapiñada',5000,4000,$4,$5)";
    await expect(
      scoped(simpleOwner, simpleCompany, () =>
        query(insert, [work, simpleCompany, employee, 1, simpleOwner]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(simpleOwner, simpleCompany, () =>
        query(insert, [work, simpleCompany, employee, 20000, laura]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.owner, ids.a, () =>
        query(insert, [work, ids.a, employee, 20000, ids.owner]),
      ),
    ).rejects.toThrow();
    await scoped(simpleOwner, simpleCompany, () =>
      query(insert, [work, simpleCompany, employee, 20000, simpleOwner]),
    );
    expect(
      (
        await scoped(laura, simpleCompany, () =>
          query("SELECT * FROM labor_entry"),
        )
      ).rows,
    ).toHaveLength(0);
    await expect(
      scoped(simpleOwner, simpleCompany, () =>
        query("UPDATE labor_entry SET created_by=$1 WHERE id=$2", [
          laura,
          work,
        ]),
      ),
    ).rejects.toThrow();
  });
});

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "cortes de mano de obra con Prisma",
  () => {
    afterAll(async () => {
      const { database } = await import("@/shared/db/client");
      await database().$disconnect();
    });
    it("paga una sola vez, enlaza gastos, bloquea correcciones y permite anular y volver a pagar", async () => {
      const {
        saveEmployee,
        saveLaborEntry,
        payLabor,
        cancelLaborPayment,
        laborOverview,
      } = await import("@/modules/labor/service");
      const { saveExpense } = await import("@/modules/expenses/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      const employee = await saveEmployee(simpleOwner, "nueces-delitte", {
        name: "Ana producción",
      });
      const base = {
        employee_id: employee.id,
        worked_on: "2026-11-18",
        product: "Nuez garapiñada",
        kilos: "5",
        rate: "40",
      };
      const first = await saveLaborEntry(simpleOwner, "nueces-delitte", base);
      const second = await saveLaborEntry(simpleOwner, "nueces-delitte", {
        ...base,
        product: "Nuez con chocolate",
        kilos: "1.25",
      });
      const excluded = await saveLaborEntry(simpleOwner, "nueces-delitte", {
        ...base,
        active: false,
      });
      const input = {
        employee_id: employee.id,
        start: "2026-11-16",
        end: "2026-11-22",
        entry_ids: [first.id, second.id],
        expected_total: "250",
        idempotency_key: "a0000000-0000-4000-8000-000000000010",
        spent_at: "2026-11-23T12:00",
        responsible: "Miguel",
        fund_location: "OWNER_CASH",
      };
      const before = await dashboard(
        simpleOwner,
        "nueces-delitte",
        "2026-11-23",
        "2026-11-23",
      );
      const workDayBefore = await dashboard(
        simpleOwner,
        "nueces-delitte",
        "2026-11-18",
        "2026-11-18",
      );
      await expect(
        payLabor(simpleOwner, "nueces-delitte", {
          ...input,
          expected_total: "200",
        }),
      ).rejects.toThrow("corte cambió");
      const [payment, retry] = await Promise.all([
        payLabor(simpleOwner, "nueces-delitte", input),
        payLabor(simpleOwner, "nueces-delitte", input),
      ]);
      expect(retry.id).toBe(payment.id);
      await expect(
        payLabor(simpleOwner, "nueces-delitte", {
          ...input,
          fund_location: "OWNER_BANK",
        }),
      ).rejects.toThrow("otros datos");
      const data = await laborOverview(
        simpleOwner,
        "nueces-delitte",
        input.start,
        input.end,
        employee.id,
      );
      expect(
        data.entries.filter((entry) => entry.payment_id === payment.id),
      ).toHaveLength(2);
      expect(
        data.entries.find((entry) => entry.id === excluded.id)?.payment_id,
      ).toBeNull();
      expect(data.payments[0].expense.amount_cents).toBe(25000n);
      expect(data.payments[0].expense.spent_at.toISOString()).toBe(
        "2026-11-23T18:00:00.000Z",
      );
      expect(
        (
          await dashboard(
            simpleOwner,
            "nueces-delitte",
            "2026-11-23",
            "2026-11-23",
          )
        ).spent,
      ).toBe(before.spent + 25000n);
      expect(
        (
          await dashboard(
            simpleOwner,
            "nueces-delitte",
            "2026-11-18",
            "2026-11-18",
          )
        ).spent,
      ).toBe(workDayBefore.spent);
      await expect(
        saveLaborEntry(simpleOwner, "nueces-delitte", {
          ...base,
          id: first.id,
          kilos: "6",
        }),
      ).rejects.toThrow("Anula el corte");
      await expect(
        saveExpense(simpleOwner, "nueces-delitte", {
          id: payment.expense_id,
          concept: "Alterado",
          category: "Mano de obra",
          amount: "1",
          spent_at: input.spent_at,
          responsible: "Miguel",
          fund_location: "OWNER_CASH",
        }),
      ).rejects.toThrow("pertenece a un corte");
      await expect(
        scoped(simpleOwner, simpleCompany, () =>
          query("UPDATE expense SET amount_cents=1 WHERE id=$1", [
            payment.expense_id,
          ]),
        ),
      ).rejects.toThrow();
      await expect(
        scoped(simpleOwner, simpleCompany, () =>
          query("UPDATE labor_entry SET payment_id=NULL WHERE id=$1", [
            first.id,
          ]),
        ),
      ).rejects.toThrow();
      await expect(
        payLabor(simpleOwner, "nueces-delitte", {
          ...input,
          idempotency_key: "a0000000-0000-4000-8000-000000000011",
        }),
      ).rejects.toThrow("corte cambió");
      await expect(
        cancelLaborPayment(laura, "nueces-delitte", payment.id, "Ajeno"),
      ).rejects.toThrow();
      await cancelLaborPayment(
        simpleOwner,
        "nueces-delitte",
        payment.id,
        "Corregir kilos",
      );
      const cancelled = await laborOverview(
        simpleOwner,
        "nueces-delitte",
        input.start,
        input.end,
        employee.id,
      );
      expect(cancelled.entries.every((entry) => !entry.payment_id)).toBe(true);
      expect(cancelled.payments[0].expense.active).toBe(false);
      expect(
        (
          await dashboard(
            simpleOwner,
            "nueces-delitte",
            "2026-11-23",
            "2026-11-23",
          )
        ).spent,
      ).toBe(before.spent);
      await saveLaborEntry(simpleOwner, "nueces-delitte", {
        ...base,
        id: first.id,
        kilos: "6",
      });
      await expect(
        payLabor(simpleOwner, "nueces-delitte", {
          ...input,
          idempotency_key: "a0000000-0000-4000-8000-000000000012",
        }),
      ).rejects.toThrow("corte cambió");
      const corrected = await payLabor(simpleOwner, "nueces-delitte", {
        ...input,
        expected_total: "290",
        idempotency_key: "a0000000-0000-4000-8000-000000000012",
      });
      expect(corrected.expense_id).not.toBe(payment.expense_id);
      expect(
        (
          await dashboard(
            simpleOwner,
            "nueces-delitte",
            "2026-11-23",
            "2026-11-23",
          )
        ).spent,
      ).toBe(before.spent + 29000n);
      await saveEmployee(simpleOwner, "nueces-delitte", {
        id: employee.id,
        name: employee.name,
        active: false,
      });
      await expect(
        saveLaborEntry(simpleOwner, "nueces-delitte", base),
      ).rejects.toThrow("empleado activo");
    });
  },
);

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "reporte semanal por titular del dinero",
  () => {
    afterAll(async () => {
      const { database } = await import("@/shared/db/client");
      await database().$disconnect();
    });
    it("clasifica por fondos, respeta límites locales y permisos e incluye solo mano de obra pagada", async () => {
      const { weeklyReport } = await import("@/modules/reports/service");
      const { saveOrder, transitionOrder } =
        await import("@/modules/orders/service");
      const { recordPayment, reversePayment } =
        await import("@/modules/payments/service");
      const { saveExpense } = await import("@/modules/expenses/service");
      const { saveLauraMembership } = await import("@/modules/funds/service");
      const { saveEmployee, saveLaborEntry, payLabor } =
        await import("@/modules/labor/service");
      await saveLauraMembership(simpleOwner, "nueces-delitte", lauraMember);
      const order = await saveOrder(simpleOwner, "nueces-delitte", {
        customer_id: "30000000-0000-4000-8000-000000000003",
        discount: "0",
        shipping: "0",
        items: [
          {
            product_id: "40000000-0000-4000-8000-000000000003",
            quantity: "1",
            price: "1000",
          },
        ],
      });
      await transitionOrder(
        simpleOwner,
        "nueces-delitte",
        order.id,
        "CONFIRMED",
      );
      const pay = (
        actor: string,
        amount: string,
        fund_location: string,
        paid_at: string,
        key: number,
      ) =>
        recordPayment(actor, "nueces-delitte", {
          order_id: order.id,
          amount,
          fund_location,
          paid_at,
          idempotency_key: `b0000000-0000-4000-8000-${String(key).padStart(12, "0")}`,
        });
      await pay(simpleOwner, "100", "OWNER_BANK", "2030-01-07T00:00", 1);
      await pay(laura, "50", "OWNER_CASH", "2030-01-08T12:00", 2);
      await pay(simpleOwner, "30", "LAURA_BANK", "2030-01-13T23:59", 3);
      const reversed = await pay(
        simpleOwner,
        "20",
        "LAURA_CASH",
        "2030-01-09T12:00",
        4,
      );
      await reversePayment(
        simpleOwner,
        "nueces-delitte",
        reversed.id,
        "Duplicado",
      );
      await pay(simpleOwner, "10", "OWNER_CASH", "2030-01-14T00:00", 5);
      await pay(simpleOwner, "10", "OWNER_CASH", "2030-01-06T23:59", 6);
      await saveExpense(laura, "nueces-delitte", {
        concept: "Compra pagada con dinero de Miguel",
        category: "Materia prima",
        amount: "25",
        responsible: "Laura",
        fund_location: "OWNER_BANK",
        spent_at: "2030-01-07T12:00",
      });
      await saveExpense(simpleOwner, "nueces-delitte", {
        concept: "Entrega pagada con dinero de Laura",
        category: "Transporte y logística",
        amount: "10",
        responsible: "Miguel",
        fund_location: "LAURA_CASH",
        spent_at: "2030-01-13T12:00",
      });
      await saveExpense(simpleOwner, "nueces-delitte", {
        concept: "Excluido",
        category: "Otros",
        amount: "99",
        responsible: "Miguel",
        fund_location: "LAURA_BANK",
        spent_at: "2030-01-10T12:00",
        active: false,
      });
      await scoped(simpleOwner, simpleCompany, () =>
        query(
          "UPDATE expense SET spent_at='2030-01-09T18:00:00Z' WHERE concept IN ('Crédito anterior','Efectivo de Laura capturado por Miguel')",
        ),
      );
      const employee = await saveEmployee(simpleOwner, "nueces-delitte", {
        name: "Empleado reporte semanal",
      });
      const work = await saveLaborEntry(simpleOwner, "nueces-delitte", {
        employee_id: employee.id,
        worked_on: "2030-01-07",
        product: "Nuez garapiñada",
        kilos: "2",
        rate: "40",
      });
      const report = await weeklyReport(
        simpleOwner,
        "nueces-delitte",
        "2030-01-09",
      );
      expect(report.week.start).toBe("2030-01-07");
      expect(report.total).toMatchObject({
        sales: 18000n,
        expenses: 3700n,
        profit: 14300n,
        salesCount: 3,
      });
      expect(report.owners.find((row) => row.key === "owner")).toMatchObject({
        sales: 15000n,
        expenses: 2500n,
        profit: 12500n,
      });
      expect(report.owners.find((row) => row.key === "laura")).toMatchObject({
        sales: 3000n,
        expenses: 1100n,
        profit: 1900n,
      });
      expect(
        report.owners.find((row) => row.key === "unclassified")?.expenses,
      ).toBe(100n);
      expect(report.categories.some((row) => row.key === "Mano de obra")).toBe(
        false,
      );
      const lauraFunds = await weeklyReport(
        simpleOwner,
        "nueces-delitte",
        "2030-01-09",
        "laura",
      );
      expect(lauraFunds.total.profit).toBe(1900n);
      const limited = await weeklyReport(laura, "nueces-delitte", "2030-01-09");
      expect(limited.total).toMatchObject({ sales: 5000n, expenses: 2500n });
      expect(limited.owners.find((row) => row.key === "owner")?.sales).toBe(
        5000n,
      );
      expect(
        (await weeklyReport(ids.owner, "otra", "2030-01-09")).total.sales,
      ).toBe(0n);
      await expect(
        weeklyReport(ids.outsider, "nueces-delitte", "2030-01-09"),
      ).rejects.toThrow();
      await payLabor(simpleOwner, "nueces-delitte", {
        employee_id: employee.id,
        start: "2030-01-07",
        end: "2030-01-13",
        entry_ids: [work.id],
        expected_total: "80",
        idempotency_key: "b0000000-0000-4000-8000-000000000020",
        spent_at: "2030-01-11T12:00",
        responsible: "Miguel",
        fund_location: "LAURA_CASH",
      });
      const withLabor = await weeklyReport(
        simpleOwner,
        "nueces-delitte",
        "2030-01-09",
      );
      expect(withLabor.total).toMatchObject({
        sales: 18000n,
        expenses: 11700n,
        profit: 6300n,
      });
      expect(
        withLabor.categories.find((row) => row.key === "Mano de obra")
          ?.expenses,
      ).toBe(8000n);
      expect(withLabor.owners.find((row) => row.key === "laura")?.profit).toBe(
        -6100n,
      );
    });
  },
);

const detailCompany = "d1000000-0000-4000-8000-000000000001";
const detailConcept = "d2000000-0000-4000-8000-000000000001";
const foreignConcept = "d2000000-0000-4000-8000-000000000002";
const detailOwnerExpense = "d3000000-0000-4000-8000-000000000001";
const detailSalesExpense = "d3000000-0000-4000-8000-000000000002";
let detailAccount: string;
describe("migración y políticas del catálogo y desglose de gastos", () => {
  beforeAll(async () => {
    await query(
      "INSERT INTO company(id,name,slug) VALUES($1,'Pruebas de gastos','expense-details-test')",
      [detailCompany],
    );
    for (const [actor, role] of [
      [ids.owner, "OWNER"],
      [ids.sales, "SALES"],
      [ids.finance, "FINANCE"],
      [ids.viewer, "VIEWER"],
    ])
      await query(
        'INSERT INTO membership(id,company_id,user_id,role) VALUES(gen_random_uuid(),$1,$2,$3::"Role")',
        [detailCompany, actor, role],
      );
    detailAccount = (
      await query<{ id: string }>(
        "SELECT id FROM financial_account WHERE code=$1",
        [`cash-company:${detailCompany}`],
      )
    ).rows[0].id;
    await scoped(ids.owner, detailCompany, () =>
      query(
        "INSERT INTO expense_concept(id,company_id,name,category,unit,created_by) VALUES($1,$2,'Materia de prueba','Materia prima','kg',$3)",
        [detailConcept, detailCompany, ids.owner],
      ),
    );
    await scoped(ids.owner, ids.b, () =>
      query(
        "INSERT INTO expense_concept(id,company_id,name,category,unit,created_by) VALUES($1,$2,'Ajeno','Otros','pieza',$3)",
        [foreignConcept, ids.b, ids.owner],
      ),
    );
    for (const [actor, headerId] of [
      [ids.owner, detailOwnerExpense],
      [ids.sales, detailSalesExpense],
    ])
      await scoped(actor, detailCompany, async () => {
        await query(
          "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,account_id,itemized) VALUES($1,$2,'Materia de prueba','Materia prima',100,now(),'Miguel',$3,$4,true)",
          [headerId, detailCompany, actor, detailAccount],
        );
        await query(
          "INSERT INTO expense_item(company_id,expense_id,concept_id,position,concept_name,category,unit,quantity_milli,price_cents,total_cents) VALUES($1,$2,$3,0,'Materia de prueba','Materia prima','kg',1000,100,100)",
          [detailCompany, headerId, detailConcept],
        );
      });
  });
  it("carga los cinco conceptos solicitados y conserva los gastos anteriores sin inventar renglones", async () => {
    expect(
      (
        await query<{ name: string }>(
          "SELECT name FROM expense_concept WHERE company_id=$1 ORDER BY name",
          [simpleCompany],
        )
      ).rows.map((row) => row.name),
    ).toEqual([
      "Azúcar",
      "Cajas blancas para envíos",
      "Chocolate",
      "Nuez natural mitades",
      "Nuez natural pedacería",
    ]);
    const historical = (
      await query<{ itemized: boolean; amount_cents: string }>(
        "SELECT itemized,amount_cents::text FROM expense WHERE concept='Efectivo de empresa anterior'",
        [],
      )
    ).rows[0];
    expect(historical).toEqual({ itemized: false, amount_cents: "100" });
  });
  it("comparte el catálogo dentro de la empresa y hereda la privacidad del gasto", async () => {
    expect(
      (
        await scoped(ids.owner, detailCompany, () =>
          query("SELECT * FROM expense_item"),
        )
      ).rows,
    ).toHaveLength(2);
    expect(
      (
        await scoped(ids.sales, detailCompany, () =>
          query<{ expense_id: string }>("SELECT expense_id FROM expense_item"),
        )
      ).rows,
    ).toEqual([{ expense_id: detailSalesExpense }]);
    expect(
      (
        await scoped(ids.viewer, detailCompany, () =>
          query("SELECT * FROM expense_concept"),
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (
        await scoped(ids.viewer, detailCompany, () =>
          query("SELECT * FROM expense_item"),
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await scoped(ids.owner, ids.a, () =>
          query("SELECT * FROM expense_item"),
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await scoped(ids.owner, "", () =>
          query("SELECT * FROM expense_concept"),
        )
      ).rows,
    ).toHaveLength(0);
  });
  it("no expone tablas ni funciones a los roles de la API y bloquea altas de consulta", async () => {
    const permissions = await query<{ allowed: boolean }>(
      `SELECT has_table_privilege(role,table_name,'SELECT') AS allowed FROM unnest(ARRAY['anon','authenticated']) role CROSS JOIN unnest(ARRAY['public.expense_concept','public.expense_item']) table_name`,
    );
    expect(permissions.rows.every((row) => !row.allowed)).toBe(true);
    expect(
      (
        await query<{ allowed: boolean }>(
          "SELECT has_function_privilege('anon','erp_private.check_expense_items()','EXECUTE') AS allowed",
        )
      ).rows[0].allowed,
    ).toBe(false);
    await expect(
      scoped(ids.viewer, detailCompany, () =>
        query(
          "INSERT INTO expense_concept(company_id,name,category,unit,created_by) VALUES($1,'Prohibido','Otros','pieza',$2)",
          [detailCompany, ids.viewer],
        ),
      ),
    ).rejects.toThrow();
  });
  it("rechaza totales incongruentes, eliminación del último renglón y cambios de formato", async () => {
    await expect(
      scoped(ids.owner, detailCompany, () =>
        query("UPDATE expense SET amount_cents=99 WHERE id=$1", [
          detailOwnerExpense,
        ]),
      ),
    ).rejects.toThrow("Expense total differs");
    await expect(
      scoped(ids.owner, detailCompany, () =>
        query("DELETE FROM expense_item WHERE expense_id=$1", [
          detailOwnerExpense,
        ]),
      ),
    ).rejects.toThrow("Expense total differs");
    await expect(
      scoped(ids.owner, detailCompany, () =>
        query("UPDATE expense SET itemized=false WHERE id=$1", [
          detailOwnerExpense,
        ]),
      ),
    ).rejects.toThrow("immutable");
    expect(
      (
        await scoped(ids.sales, detailCompany, () =>
          query("DELETE FROM expense_item WHERE expense_id=$1 RETURNING id", [
            detailOwnerExpense,
          ]),
        )
      ).rows,
    ).toHaveLength(0);
    await expect(
      scoped(ids.owner, detailCompany, () =>
        query("UPDATE expense_item SET total_cents=99 WHERE expense_id=$1", [
          detailOwnerExpense,
        ]),
      ),
    ).rejects.toThrow();
  });
  it("bloquea relaciones entre empresas, snapshots falsos e importes incorrectos", async () => {
    for (const [concept, name, total] of [
      [foreignConcept, "Ajeno", 100],
      [detailConcept, "Nombre manipulado", 100],
      [detailConcept, "Materia de prueba", 99],
    ])
      await expect(
        scoped(ids.owner, detailCompany, () =>
          query(
            "INSERT INTO expense_item(company_id,expense_id,concept_id,position,concept_name,category,unit,quantity_milli,price_cents,total_cents) VALUES($1,$2,$3,1,$4,'Materia prima','kg',1000,100,$5)",
            [detailCompany, detailOwnerExpense, concept, name, total],
          ),
        ),
      ).rejects.toThrow();
  });
});

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "gastos desglosados con Prisma",
  () => {
    it("crea conceptos, corrige una compra mixta y concilia reportes, saldos, dashboard y auditoría", async () => {
      const { saveExpenseConcept, expenseConceptOptions } =
        await import("@/modules/expenses/concepts");
      const { saveExpenseEntry, saveExpense, listExpenses } =
        await import("@/modules/expenses/service");
      const { weeklyReport } = await import("@/modules/reports/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      const { accountOverview } = await import("@/modules/accounts/service");
      const nuts = await saveExpenseConcept(
        ids.finance,
        "expense-details-test",
        { name: "Nuez", category: "Materia prima", unit: "kg" },
      );
      const boxes = await saveExpenseConcept(
        ids.sales,
        "expense-details-test",
        { name: "Cajas", category: "Empaque", unit: "pieza" },
      );
      await expect(
        saveExpenseConcept(ids.owner, "expense-details-test", {
          name: " nuez ",
          category: "Otros",
          unit: "kg",
        }),
      ).rejects.toThrow();
      await expect(
        saveExpenseConcept(ids.viewer, "expense-details-test", {
          name: "Sin permiso",
          category: "Otros",
          unit: "pieza",
        }),
      ).rejects.toThrow();
      expect(
        (await expenseConceptOptions(ids.viewer, "expense-details-test")).map(
          (c) => c.name,
        ),
      ).toContain("Nuez");
      const data = {
        items: [
          { concept_id: nuts.id, quantity: "1.25", price: "100" },
          { concept_id: boxes.id, quantity: "3", price: "40" },
        ],
        spent_at: "2032-01-07T12:00",
        responsible: "Laura",
        account_id: detailAccount,
        amount: "0.01",
        category: "Otros",
        concept: "Ignorado",
      };
      const baseline = (
        await accountOverview(ids.owner, "expense-details-test")
      ).accounts.find((a) => a.id === detailAccount)!.balance!;
      const expense = await saveExpenseEntry(
        ids.finance,
        "expense-details-test",
        data,
      );
      expect(expense).toMatchObject({
        itemized: true,
        amount_cents: 24500n,
        category: "Varias categorías",
        concept: "Nuez, Cajas",
      });
      expect(
        (await listExpenses(ids.finance, "expense-details-test")).find(
          (e) => e.id === expense.id,
        )?.items,
      ).toMatchObject([
        {
          concept_name: "Nuez",
          unit: "kg",
          quantity_milli: 1250n,
          price_cents: 10000n,
          total_cents: 12500n,
        },
        {
          concept_name: "Cajas",
          unit: "pieza",
          quantity_milli: 3000n,
          price_cents: 4000n,
          total_cents: 12000n,
        },
      ]);
      expect(
        (
          await dashboard(
            ids.owner,
            "expense-details-test",
            "2032-01-05",
            "2032-01-11",
          )
        ).spent,
      ).toBe(24500n);
      expect(
        (
          await accountOverview(ids.owner, "expense-details-test")
        ).accounts.find((a) => a.id === detailAccount)!.balance,
      ).toBe(baseline - 24500n);
      const report = await weeklyReport(
        ids.owner,
        "expense-details-test",
        "2032-01-07",
      );
      expect(report.total).toMatchObject({
        expenses: 24500n,
        expensesCount: 1,
      });
      expect(report.categories).toMatchObject([
        { key: "Empaque", expenses: 12000n },
        { key: "Materia prima", expenses: 12500n },
      ]);
      await expect(
        saveExpenseEntry(ids.sales, "expense-details-test", {
          ...data,
          id: expense.id,
        }),
      ).rejects.toThrow();
      await expect(
        saveExpense(ids.owner, "expense-details-test", {
          ...data,
          id: expense.id,
          amount: "245",
          category: "Otros",
          concept: "Cambio de formato",
        }),
      ).rejects.toThrow("formato original");
      await expect(
        saveExpenseEntry(ids.owner, "expense-details-test", {
          ...data,
          items: [],
        }),
      ).rejects.toThrow();
      await expect(
        saveExpenseEntry(ids.owner, "expense-details-test", {
          ...data,
          items: [{ concept_id: foreignConcept, quantity: "1", price: "1" }],
        }),
      ).rejects.toThrow("esta empresa");
      await expect(
        saveExpenseEntry(ids.owner, "expense-details-test", {
          ...data,
          items: [{ concept_id: boxes.id, quantity: "1.5", price: "1" }],
        }),
      ).rejects.toThrow("enteras");
      await expect(
        saveExpenseEntry(ids.owner, "expense-details-test", {
          ...data,
          items: undefined,
        }),
      ).rejects.toThrow("catálogo");
      const corrected = {
        ...data,
        id: expense.id,
        items: [
          { concept_id: nuts.id, quantity: "1.5", price: "100" },
          { concept_id: boxes.id, quantity: "4", price: "40" },
        ],
      };
      await saveExpenseEntry(ids.owner, "expense-details-test", corrected);
      const changed = (
        await listExpenses(ids.owner, "expense-details-test")
      ).find((e) => e.id === expense.id)!;
      expect(changed).toMatchObject({
        created_by: ids.finance,
        amount_cents: 31000n,
      });
      expect(changed.items).toHaveLength(2);
      const audit = (
        await query<{
          details: {
            before: { amount_cents: string };
            after: { amount_cents: string; items: object[] };
          };
        }>(
          "SELECT details FROM audit_event WHERE entity_id=$1 AND action='expense.updated'",
          [expense.id],
        )
      ).rows[0].details;
      expect(audit.before.amount_cents).toBe("24500");
      expect(audit.after.amount_cents).toBe("31000");
      expect(audit.after.items).toHaveLength(2);
      await saveExpenseEntry(ids.finance, "expense-details-test", {
        ...corrected,
        active: false,
      });
      expect(
        (await weeklyReport(ids.owner, "expense-details-test", "2032-01-07"))
          .total.expenses,
      ).toBe(0n);
      expect(
        (
          await dashboard(
            ids.owner,
            "expense-details-test",
            "2032-01-05",
            "2032-01-11",
          )
        ).spent,
      ).toBe(0n);
      expect(
        (
          await accountOverview(ids.owner, "expense-details-test")
        ).accounts.find((a) => a.id === detailAccount)!.balance,
      ).toBe(baseline);
    });
  },
);

describe("proveedores y cuentas por pagar: seguridad", () => {
  const supplier = "e1000000-0000-4000-8000-000000000001";
  const pending = "e2000000-0000-4000-8000-000000000001";
  it("comparte el catálogo dentro de la empresa y conserva el aislamiento de los gastos", async () => {
    await scoped(ids.finance, ids.a, () =>
      query(
        "INSERT INTO supplier(id,company_id,name,category,created_by) VALUES($1,$2,'Proveedor de nuez','Nuez',$3)",
        [supplier, ids.a, ids.finance],
      ),
    );
    expect(
      (
        await scoped(ids.sales, ids.a, () =>
          query("SELECT id FROM supplier WHERE id=$1", [supplier]),
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (
        await scoped(ids.owner, ids.b, () =>
          query("SELECT id FROM supplier WHERE id=$1", [supplier]),
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (
        await scoped("e9000000-0000-4000-8000-000000000001", ids.a, () =>
          query("SELECT id FROM supplier"),
        )
      ).rows,
    ).toHaveLength(0);
    await expect(
      scoped(ids.viewer, ids.a, () =>
        query(
          "INSERT INTO supplier(company_id,name,created_by) VALUES($1,'No autorizado',$2)",
          [ids.a, ids.viewer],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.viewer, ids.a, () =>
        query("UPDATE supplier SET name='No autorizado' WHERE id=$1", [
          supplier,
        ]),
      ),
    ).resolves.toMatchObject({ rows: [] });
    await scoped(ids.finance, ids.a, () =>
      query(
        "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,supplier_id,paid,due_date) VALUES($1,$2,'Compra pendiente','Materia prima',12000,now(),'Laura',$3,$4,false,'2033-01-10')",
        [pending, ids.a, ids.finance, supplier],
      ),
    );
    expect(
      (
        await scoped(ids.owner, ids.a, () =>
          query(
            "SELECT paid,account_id,fund_location,paid_at FROM expense WHERE id=$1",
            [pending],
          ),
        )
      ).rows,
    ).toEqual([
      { paid: false, account_id: null, fund_location: null, paid_at: null },
    ]);
    expect(
      (
        await scoped(ids.sales, ids.a, () =>
          query("SELECT id FROM expense WHERE id=$1", [pending]),
        )
      ).rows,
    ).toHaveLength(0);
    await expect(
      scoped(ids.owner, ids.b, () =>
        query(
          "INSERT INTO expense(id,company_id,concept,category,amount_cents,spent_at,responsible,created_by,supplier_id,paid) VALUES(gen_random_uuid(),$1,'Cruce','Otros',100,now(),'Miguel',$2,$3,false)",
          [ids.b, ids.owner, supplier],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE expense SET paid=true WHERE id=$1", [pending]),
      ),
    ).rejects.toThrow("source required");
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE expense SET account_id=$1 WHERE id=$2", [
          cashAccountId,
          pending,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE supplier SET created_by=$1 WHERE id=$2", [
          ids.owner,
          supplier,
        ]),
      ),
    ).rejects.toThrow("Immutable identity");
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE supplier SET company_id=$1 WHERE id=$2", [
          ids.b,
          supplier,
        ]),
      ),
    ).rejects.toThrow();
    await expect(
      scoped(ids.finance, ids.a, () =>
        query("UPDATE expense SET supplier_id=NULL WHERE id=$1", [pending]),
      ),
    ).rejects.toThrow();
    const api = await query<{ allowed: boolean }>(
      "SELECT has_table_privilege(role,'public.supplier','SELECT,INSERT,UPDATE') allowed FROM unnest(ARRAY['anon','authenticated']) role",
    );
    expect(api.rows.every((row) => !row.allowed)).toBe(true);
    expect(
      (
        await query<{ relforcerowsecurity: boolean }>(
          "SELECT relforcerowsecurity FROM pg_class WHERE oid='public.supplier'::regclass",
        )
      ).rows[0].relforcerowsecurity,
    ).toBe(true);
  });
});

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "proveedores y cuentas por pagar con Prisma",
  () => {
    it("registra, filtra y liquida una factura sin duplicar egresos y concilia fechas, saldos y auditoría", async () => {
      const { saveSupplier, supplierOptions, listSuppliers } =
        await import("@/modules/suppliers/service");
      const { saveExpenseEntry, settleExpense, payableOverview, listExpenses } =
        await import("@/modules/expenses/service");
      const { saveExpenseConcept } =
        await import("@/modules/expenses/concepts");
      const { accountOverview } = await import("@/modules/accounts/service");
      const { dashboard } = await import("@/modules/dashboard/service");
      const { weeklyReport } = await import("@/modules/reports/service");
      const company = "e3000000-0000-4000-8000-000000000001";
      const slug = "payables-test";
      await query(
        "INSERT INTO company(id,name,slug) VALUES($1,'Prueba proveedores',$2)",
        [company, slug],
      );
      for (const [actor, role] of [
        [ids.owner, "OWNER"],
        [ids.finance, "FINANCE"],
        [ids.sales, "SALES"],
        [ids.viewer, "VIEWER"],
      ])
        await query(
          'INSERT INTO membership(id,company_id,user_id,role) VALUES(gen_random_uuid(),$1,$2,$3::"Role")',
          [company, actor, role],
        );
      const account = (
        await query<{ id: string }>(
          "SELECT id FROM financial_account WHERE code=$1",
          [`cash-company:${company}`],
        )
      ).rows[0].id;
      const supplier = await saveSupplier(ids.finance, slug, {
        name: "Empaques del Norte",
        category: "Empaques",
        contact: "Ana",
        phone: "6141234567",
        tax_id: "AAA010101AAA",
      });
      expect(await listSuppliers(ids.sales, slug, "empaques")).toHaveLength(1);
      expect(await supplierOptions(ids.viewer, slug)).toMatchObject([
        { id: supplier.id },
      ]);
      expect(await supplierOptions(ids.owner, "otra")).not.toContainEqual(
        expect.objectContaining({ id: supplier.id }),
      );
      await expect(
        saveSupplier(ids.viewer, slug, { name: "Bloqueado" }),
      ).rejects.toThrow("permiso");
      await expect(
        saveSupplier(ids.owner, slug, { name: " empaques del norte " }),
      ).rejects.toThrow();
      const concept = await saveExpenseConcept(ids.finance, slug, {
        name: "Caja",
        category: "Empaque",
        unit: "pieza",
      });
      const data = {
        items: [{ concept_id: concept.id, quantity: "3", price: "40" }],
        spent_at: "2033-01-03T12:00",
        responsible: "Laura",
        supplier_id: supplier.id,
        paid: false,
        due_date: "2033-01-10",
      };
      await expect(
        saveExpenseEntry(ids.finance, slug, { ...data, supplier_id: "" }),
      ).rejects.toThrow("proveedor");
      const expense = await saveExpenseEntry(ids.finance, slug, data);
      expect(expense).toMatchObject({
        paid: false,
        amount_cents: 12000n,
        account_id: null,
        fund_location: null,
        paid_at: null,
      });
      const balance = async () =>
        (await accountOverview(ids.owner, slug)).accounts.find(
          (a) => a.id === account,
        )!.balance;
      expect(await balance()).toBe(0n);
      expect((await payableOverview(ids.owner, slug, supplier.id)).total).toBe(
        12000n,
      );
      expect((await payableOverview(ids.sales, slug)).total).toBe(0n);
      expect(
        (await dashboard(ids.owner, slug, "2033-01-01", "2033-01-05")).payable,
      ).toBe(12000n);
      expect(
        (await weeklyReport(ids.owner, slug, "2033-01-03")).total.expenses,
      ).toBe(0n);
      expect(
        await listExpenses(ids.owner, slug, 1, "", "", supplier.id, "pending"),
      ).toHaveLength(1);
      await expect(
        settleExpense(ids.sales, slug, {
          id: expense.id,
          paid_at: "2033-01-11T12:00",
          account_id: account,
        }),
      ).rejects.toThrow();
      await expect(
        settleExpense(ids.finance, slug, {
          id: expense.id,
          paid_at: "2033-01-11T12:00",
        }),
      ).rejects.toThrow();
      await expect(
        settleExpense(ids.finance, slug, {
          id: expense.id,
          paid_at: "2033-01-01T12:00",
          account_id: account,
        }),
      ).rejects.toThrow("anterior");
      const paid = await settleExpense(ids.finance, slug, {
        id: expense.id,
        paid_at: "2033-01-11T12:00",
        account_id: account,
      });
      expect(paid).toMatchObject({
        paid: true,
        account_id: account,
        supplier_id: supplier.id,
      });
      expect(await balance()).toBe(-12000n);
      expect((await payableOverview(ids.owner, slug)).total).toBe(0n);
      expect(
        (await dashboard(ids.owner, slug, "2033-01-01", "2033-01-05")).payable,
      ).toBe(12000n);
      expect(
        (await dashboard(ids.owner, slug, "2033-01-01", "2033-01-12")).payable,
      ).toBe(0n);
      expect(
        (await weeklyReport(ids.owner, slug, "2033-01-03")).total.expenses,
      ).toBe(0n);
      expect(
        (await weeklyReport(ids.owner, slug, "2033-01-10")).total.expenses,
      ).toBe(12000n);
      await expect(
        settleExpense(ids.finance, slug, {
          id: expense.id,
          paid_at: "2033-01-11T12:00",
          account_id: account,
        }),
      ).rejects.toThrow("ya está pagado");
      expect(await balance()).toBe(-12000n);
      expect(
        (
          await scoped(ids.owner, company, () =>
            query(
              "SELECT id FROM audit_event WHERE entity_id=$1 AND action='expense.paid'",
              [expense.id],
            ),
          )
        ).rows,
      ).toHaveLength(1);
      await saveSupplier(ids.finance, slug, {
        id: supplier.id,
        name: supplier.name,
        active: false,
      });
      await expect(saveExpenseEntry(ids.finance, slug, data)).rejects.toThrow(
        "activo",
      );
      // Existing links remain correctable even after the supplier is deactivated.
      await saveExpenseEntry(ids.finance, slug, {
        ...data,
        id: expense.id,
        paid: true,
        paid_at: "2033-01-11T12:00",
        account_id: account,
      });
      expect(await balance()).toBe(-12000n);
    });
    it("permite pendientes sin origen y exige clasificar su pago en Nueces Delitte", async () => {
      const { saveSupplier } = await import("@/modules/suppliers/service");
      const { saveExpense, settleExpense, payableOverview } =
        await import("@/modules/expenses/service");
      const supplier = await saveSupplier(simpleOwner, "nueces-delitte", {
        name: "Nuez a crédito",
        category: "Nuez",
      });
      const expense = await saveExpense(simpleOwner, "nueces-delitte", {
        supplier_id: supplier.id,
        concept: "Nuez pendiente",
        category: "Materia prima",
        amount: "150",
        spent_at: "2033-02-01T12:00",
        responsible: "Miguel",
        paid: false,
      });
      expect(
        (await payableOverview(simpleOwner, "nueces-delitte", supplier.id))
          .total,
      ).toBe(15000n);
      await expect(
        settleExpense(simpleOwner, "nueces-delitte", {
          id: expense.id,
          paid_at: "2033-02-02T12:00",
        }),
      ).rejects.toThrow();
      const record = await settleExpense(simpleOwner, "nueces-delitte", {
        id: expense.id,
        paid_at: "2033-02-02T12:00",
        fund_location: "OWNER_BANK",
      });
      expect(record).toMatchObject({
        paid: true,
        fund_location: "OWNER_BANK",
        account_id: null,
      });
      expect(
        (await payableOverview(simpleOwner, "nueces-delitte", supplier.id))
          .total,
      ).toBe(0n);
    });
  },
);

it("conserva el lote y limita las entregas de consignación al saldo y a la asignación", async () => {
  const store = "75000000-0000-4000-8000-000000000001";
  const lot = "75000000-0000-4000-8000-000000000002";
  const transfer = "75000000-0000-4000-8000-000000000003";
  await scoped(ids.owner, ids.a, async () => {
    await query(
      "INSERT INTO distributor(company_id,membership_id,commission_basis_points) SELECT company_id,id,1000 FROM membership WHERE company_id=$1 AND user_id=$2",
      [ids.a, ids.sales],
    );
    await query(
      "INSERT INTO retail_store(id,company_id,customer_id,distributor_id,name,default_mode,created_by) SELECT $1,company_id,$2,membership_id,'Prueba consignación','CONSIGNMENT',$3 FROM distributor WHERE company_id=$4",
      [store, ids.customerA, ids.owner, ids.a],
    );
    await query(
      "INSERT INTO inventory_lot(id,company_id,product_id,code,expires_on) VALUES($1,$2,$3,'PRUEBA-CONSIG','2027-07-01')",
      [lot, ids.a, ids.product],
    );
    await query(
      "INSERT INTO inventory_receipt(id,company_id,lot_id,quantity_milli,origin,received_on,created_by) VALUES(gen_random_uuid(),$1,$2,5000,'PRODUCTION','2027-06-01',$3)",
      [ids.a, lot, ids.owner],
    );
  });
  const deliver = (record: string, amount: number, date: string) =>
    scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO consignment_transfer(id,company_id,store_id,lot_id,quantity_milli,delivered_on,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [record, ids.a, store, lot, amount, date, ids.sales],
      ),
    );
  await deliver(transfer, 3000, "2027-06-02");
  await deliver(transfer, 3000, "2027-06-02");
  await expect(
    deliver("75000000-0000-4000-8000-000000000004", 3000, "2027-06-02"),
  ).rejects.toThrow(/Existencias insuficientes/);
  await expect(
    deliver("75000000-0000-4000-8000-000000000005", 1000, "2027-08-02"),
  ).rejects.toThrow(/Lote o cantidad inválidos/);
  const list = () =>
    query("SELECT lot_id FROM consignment_transfer WHERE store_id=$1", [store]);
  expect((await scoped(ids.sales, ids.a, list)).rows).toEqual([
    { lot_id: lot },
  ]);
  expect((await scoped(ids.viewer, ids.a, list)).rows).toEqual([]);
  await scoped(ids.owner, ids.a, () =>
    query(
      "INSERT INTO consignment_terms(company_id,store_id,product_id,retail_cents,store_basis_points) VALUES($1,$2,$3,3000,2000)",
      [ids.a, store, ids.product],
    ),
  );
  const sale = "75000000-0000-4000-8000-000000000006";
  const sell = () =>
    scoped(ids.sales, ids.a, () =>
      query(
        "SELECT erp_private.record_consignment_sale($1,$2,$3,'2027-06-03',2000)",
        [sale, store, lot],
      ),
    );
  await sell();
  await sell();
  const orders = await scoped(ids.sales, ids.a, () =>
    query("SELECT status,total_cents::text FROM sales_order WHERE id=$1", [
      sale,
    ]),
  );
  expect(orders.rows).toEqual([{ status: "CONFIRMED", total_cents: "4800" }]);
  await expect(
    scoped(ids.sales, ids.a, () =>
      query(
        "SELECT erp_private.record_consignment_sale(gen_random_uuid(),$1,$2,'2027-06-03',2000)",
        [store, lot],
      ),
    ),
  ).rejects.toThrow(/Existencias insuficientes en la sucursal/);
  const direct = "75000000-0000-4000-8000-000000000007";
  await scoped(ids.sales, ids.a, () =>
    query(
      "SELECT erp_private.record_consignment_sale($1,$2,$3,'2027-06-03',2000,true)",
      [direct, store, lot],
    ),
  );
  const directDelivery = await scoped(ids.sales, ids.a, () =>
    query(
      "SELECT t.mode,o.total_cents::text FROM consignment_transfer t JOIN sales_order o ON o.id=t.id WHERE t.id=$1",
      [direct],
    ),
  );
  expect(directDelivery.rows).toEqual([
    { mode: "DIRECT", total_cents: "20000" },
  ]);
  await expect(
    deliver("75000000-0000-4000-8000-000000000008", 1000, "2027-06-04"),
  ).rejects.toThrow(/Existencias insuficientes/);
  const retail = "75000000-0000-4000-8000-000000000009";
  const sellthrough = (id: string, amount: number) =>
    scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO retail_sellthrough(id,company_id,store_id,lot_id,quantity_milli,sold_on,created_by) VALUES($1,$2,$3,$4,$5,'2027-06-04',$6)",
        [id, ids.a, store, lot, amount, ids.sales],
      ),
    );
  await sellthrough(retail, 1000);
  await sellthrough(retail, 1000);
  await expect(
    sellthrough("75000000-0000-4000-8000-000000000010", 2000),
  ).rejects.toThrow(/Existencias compradas insuficientes/);
  expect(
    (await query("SELECT id FROM sales_order WHERE id=$1", [retail])).rows,
  ).toEqual([]);

  await query("UPDATE company SET slug='nueces-delitte-fixture' WHERE id=$1", [
    simpleCompany,
  ]);
  await query("UPDATE company SET slug='nueces-delitte' WHERE id=$1", [ids.a]);
  try {
    const receipt = "75000000-0000-4000-8000-000000000011";
    await scoped(ids.sales, ids.a, () =>
      query(
        "SELECT erp_private.record_store_receipt($1,$2,'2027-06-05','DISTRIBUTOR_CUSTODY',5000,$3::uuid[],$4::bigint[])",
        [receipt, store, [sale, direct], [3000, 2000]],
      ),
    );
    const balances = () =>
      scoped(ids.sales, ids.a, () =>
        query("SELECT balance::text FROM erp_private.custody_balances($1)", [
          ids.a,
        ]),
      );
    expect((await balances()).rows).toEqual([{ balance: "5000" }]);
    const reverse = (actor: string) =>
      scoped(actor, ids.a, () =>
        query(
          "SELECT erp_private.reverse_store_receipt($1,'Captura incorrecta')",
          [receipt],
        ),
      );
    await expect(reverse(ids.sales)).rejects.toThrow(/Recibo no disponible/);
    await reverse(ids.owner);
    await reverse(ids.owner);
    expect((await balances()).rows).toEqual([{ balance: "0" }]);
    const entries = await query(
      "SELECT count(*)::text AS count FROM store_receipt_application a JOIN payment_reversal r ON r.payment_id=a.payment_id WHERE a.receipt_id=$1",
      [receipt],
    );
    expect(entries.rows).toEqual([{ count: "2" }]);
    await scoped(ids.sales, ids.a, () =>
      query(
        "SELECT erp_private.record_store_receipt(gen_random_uuid(),$1,'2027-06-05','OWNER_CASH',10000,$2::uuid[],$3::bigint[])",
        [store, [direct], [10000]],
      ),
    );
    const commission = () =>
      scoped(ids.sales, ids.a, () =>
        query(
          "SELECT generated::text,adjustments::text,paid::text FROM erp_private.distributor_commission_balances($1)",
          [ids.a],
        ),
      );
    expect((await commission()).rows).toEqual([
      { generated: "1000", adjustments: "0", paid: "0" },
    ]);
    const payout = "75000000-0000-4000-8000-000000000017";
    const pay = () =>
      scoped(ids.owner, ids.a, () =>
        query(
          "SELECT erp_private.pay_distributor_commission($1,d.membership_id,500,'2027-06-06','OWNER_CASH') FROM distributor d",
          [payout],
        ),
      );
    await pay();
    await pay();
    expect((await commission()).rows).toEqual([
      { generated: "1000", adjustments: "0", paid: "500" },
    ]);
    const returned = "75000000-0000-4000-8000-000000000016";
    await scoped(ids.owner, ids.a, () =>
      query(
        "SELECT erp_private.record_commercial_return($1,$2,2000,'CREDIT',NULL,'Devolución de prueba')",
        [returned, direct],
      ),
    );
    expect((await commission()).rows).toEqual([
      { generated: "1000", adjustments: "1000", paid: "500" },
    ]);
    expect(
      (
        await query(
          "SELECT debt_reduction_cents::text AS debt,credit_cents::text AS credit FROM store_sale_return WHERE id=$1",
          [returned],
        )
      ).rows,
    ).toEqual([{ debt: "10000", credit: "10000" }]);
    await scoped(ids.owner, ids.a, () =>
      query(
        "SELECT erp_private.apply_store_credit(gen_random_uuid(),$1,$2,1000)",
        [returned, sale],
      ),
    );
    expect(
      (
        await scoped(ids.sales, ids.a, () =>
          query("SELECT erp_private.store_order_balance($1)::text AS balance", [
            sale,
          ]),
        )
      ).rows,
    ).toEqual([{ balance: "3800" }]);
    await scoped(ids.sales, ids.a, () =>
      query(
        "SELECT erp_private.record_store_receipt(gen_random_uuid(),$1,'2027-06-05','OWNER_CASH',2000,$2::uuid[],$3::bigint[])",
        [store, [sale], [2000]],
      ),
    );
    const refund = "75000000-0000-4000-8000-000000000018";
    const refundSale = () =>
      scoped(ids.owner, ids.a, () =>
        query(
          "SELECT erp_private.record_commercial_return($1,$2,1000,'REFUND','OWNER_CASH','Devolución con reembolso','AVAILABLE','2027-06-06')",
          [refund, sale],
        ),
      );
    await refundSale();
    await refundSale();
    expect(
      (
        await query(
          "SELECT amount_cents::text AS amount FROM expense WHERE id=$1",
          [refund],
        )
      ).rows,
    ).toEqual([{ amount: "600" }]);
    expect(
      (
        await query(
          "SELECT quantity_milli::text AS quantity FROM inventory_receipt WHERE id=$1 AND lot_id=$2",
          [refund, lot],
        )
      ).rows,
    ).toEqual([{ quantity: "1000" }]);
  } finally {
    await query("UPDATE company SET slug='delitte' WHERE id=$1", [ids.a]);
    await query("UPDATE company SET slug='nueces-delitte' WHERE id=$1", [
      simpleCompany,
    ]);
  }
  const adjustment = "75000000-0000-4000-8000-000000000012";
  const movement = (record: string, kind: string, date = "2027-06-06") =>
    scoped(ids.sales, ids.a, () =>
      query(
        "INSERT INTO store_inventory_adjustment(id,company_id,store_id,lot_id,mode,kind,quantity_milli,occurred_on,reason,created_by) VALUES($1,$2,$3,$4,'CONSIGNMENT',$5,1000,$7,'Prueba',$6)",
        [record, ids.a, store, lot, kind, ids.sales, date],
      ),
    );
  await movement(adjustment, "RETURN_AVAILABLE");
  await movement(adjustment, "RETURN_AVAILABLE");
  await expect(
    movement("75000000-0000-4000-8000-000000000013", "LOSS"),
  ).rejects.toThrow(/Existencias insuficientes/);
  await deliver("75000000-0000-4000-8000-000000000014", 1000, "2027-06-07");
  const loss = "75000000-0000-4000-8000-000000000015";
  await movement(loss, "LOSS", "2027-06-07");
  const resolveLoss = (actor: string) =>
    scoped(actor, ids.a, () =>
      query<{ order_id: string }>(
        "SELECT erp_private.resolve_store_loss($1,2500,'Acuerdo con la sucursal') AS order_id",
        [loss],
      ),
    );
  await expect(resolveLoss(ids.sales)).rejects.toThrow(
    /Merma de consignación no disponible/,
  );
  const resolved = (await resolveLoss(ids.owner)).rows[0];
  expect((await resolveLoss(ids.owner)).rows[0]).toEqual(resolved);
  expect(
    (
      await query(
        "SELECT status,total_cents::text FROM sales_order WHERE id=$1",
        [resolved.order_id],
      )
    ).rows,
  ).toEqual([{ status: "CONFIRMED", total_cents: "2500" }]);
});
