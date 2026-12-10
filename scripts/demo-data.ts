import { saveExpenseConcept } from "@/modules/expenses/concepts";
import { initialExpenseConcepts } from "@/modules/expenses/domain";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { writeFile } from "node:fs/promises";
import type { Client } from "pg";
import type {
  DeliveryMethod,
  DeliveryStatus,
  FundLocation,
  Role,
} from "@/generated/prisma/client";
import {
  cancelCardPayment,
  payCreditCard,
  saveAccount,
} from "@/modules/accounts/service";
import { saveProduct } from "@/modules/catalog/service";
import { saveCustomer } from "@/modules/crm/service";
import { saveExpense, saveExpenseEntry } from "@/modules/expenses/service";
import { saveLauraMembership } from "@/modules/funds/service";
import {
  saveDelivery,
  saveOrder,
  transitionOrder,
} from "@/modules/orders/service";
import {
  recordPayment,
  reversePayment,
  savePaymentMethod,
} from "@/modules/payments/service";
import { localInput } from "@/shared/dates";
import { decimal } from "@/shared/money";

const delitte = "nueces-delitte";
const tienda = "tienda-demo";
const timezone = "America/Chihuahua";
export const demoPassword = "delitte-demo";
export const demoOwnerEmail = "miguel@delit.com";

type Product = Pick<
  Awaited<ReturnType<typeof saveProduct>>,
  "id" | "price_cents"
>;
type Customer = Pick<
  Awaited<ReturnType<typeof saveCustomer>>,
  "id" | "address"
>;
type OrderExample = {
  customer: Customer;
  items: [Product, string][];
  notes?: string;
  discount?: string;
  shipping?: string;
  status?: "DRAFT" | "CANCELLED";
  delivery?: [DeliveryStatus, DeliveryMethod, string];
  payment?: ["full" | "partial" | "reversed", FundLocation];
};

function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function draftOrder(actor: string, slug: string, example: OrderExample) {
  return saveOrder(actor, slug, {
    customer_id: example.customer.id,
    discount: example.discount ?? "0",
    shipping: example.shipping ?? "0",
    notes: example.notes ?? "",
    items: example.items.map(([product, quantity]) => ({
      product_id: product.id,
      quantity,
      price: decimal(product.price_cents),
    })),
  });
}

async function seedDelitte(owner: string, laura: string, finance: string) {
  const today = localInput(new Date(), timezone).slice(0, 10);
  const [cafe, ana, hotel, frida, mercado, miguel] = await Promise.all(
    [
      [
        "Café Jacaranda",
        "jacaranda",
        "Paseo del Ahuehuete 24",
        "Pedido semanal para barra y repostería.",
      ],
      [
        "Ana Montoya",
        "ana.montoya",
        "Privada del Mirador 18",
        "Prefiere recoger por la tarde.",
      ],
      [
        "Posada del Desierto",
        "posada",
        "Camino del Mezquite 51",
        "Solicita referencias para conciliar pagos.",
      ],
      [
        "Frida Salas",
        "frida.salas",
        "Andador de la Noria 39",
        "Avisar antes de salir a domicilio.",
      ],
      [
        "Mercado Sabino",
        "mercado",
        "Plaza del Sabino 86",
        "Empaque por separado para mostrador.",
      ],
      ["Miguel Ríos", "miguel.rios", "Paseo de las Nubes 12", ""],
      ["Repostería Estación", "estacion", "", "Cliente archivado de ejemplo."],
    ].map(([name, email, address, notes], index) =>
      saveCustomer(index % 2 ? laura : owner, delitte, {
        name,
        email: `${email}@ejemplo.test`,
        address,
        notes,
        active: index < 6,
      }),
    ),
  );
  const [nuez, garapinada, mix, regalo, crema, miel] = await Promise.all(
    [
      ["Nuez pecana natural", "kg", "389.00"],
      ["Nuez garapiñada 250 g", "bolsa", "129.50"],
      ["Mezcla de nueces y arándanos", "kg", "325.00"],
      ["Caja de regalo regional", "caja", "485.00"],
      ["Crema de nuez 220 g", "pieza", "149.00"],
      ["Miel con nuez 300 g", "pieza", "179.00"],
      ["Surtido de temporada", "paquete", "325.00"],
    ].map(([name, unit, price_cents], index) =>
      saveProduct(owner, delitte, {
        name,
        unit,
        price_cents,
        allows_fractional: unit === "kg",
        active: index < 6,
      }),
    ),
  );
  const cashiers: Record<FundLocation, string> = {
    OWNER_BANK: finance,
    OWNER_CASH: owner,
    LAURA_BANK: laura,
    LAURA_CASH: laura,
    DISTRIBUTOR_CUSTODY: owner,
  };
  const orders: OrderExample[] = [
    {
      customer: cafe,
      items: [
        [nuez, "3.5"],
        [mix, "1.25"],
      ],
      delivery: ["DELIVERED", "HOME", today],
      shipping: "85",
      payment: ["full", "OWNER_BANK"],
      notes: "Entregar en la barra antes del servicio.",
    },
    {
      customer: ana,
      items: [
        [regalo, "2"],
        [miel, "1"],
      ],
      discount: "50",
      delivery: ["DELIVERED", "LA_42", today],
      payment: ["full", "LAURA_CASH"],
    },
    {
      customer: hotel,
      items: [
        [garapinada, "24"],
        [crema, "12"],
      ],
      discount: "240",
      delivery: ["PROCESSING", "VERTICE", shiftDate(today, 2)],
      payment: ["partial", "LAURA_BANK"],
      notes: "Abono inicial. Liquidar al recoger.",
    },
    {
      customer: frida,
      items: [
        [mix, "0.75"],
        [crema, "1"],
      ],
      status: "CANCELLED",
      notes: "La clienta pidió cancelar la entrega.",
    },
    {
      customer: mercado,
      items: [
        [regalo, "8"],
        [garapinada, "6"],
      ],
      delivery: ["PENDING", "HOME", shiftDate(today, 3)],
      shipping: "110",
      notes: "Cobrar al entregar. Separar las bolsas de las cajas.",
    },
    {
      customer: miguel,
      items: [
        [nuez, "1.25"],
        [miel, "2"],
      ],
      delivery: ["PROCESSING", "LA_42", shiftDate(today, 1)],
      payment: ["reversed", "OWNER_CASH"],
    },
    {
      customer: cafe,
      items: [
        [garapinada, "10"],
        [crema, "4"],
      ],
      delivery: ["DELIVERED", "VERTICE", today],
      payment: ["full", "LAURA_BANK"],
    },
    {
      customer: ana,
      items: [
        [nuez, "0.5"],
        [crema, "2"],
      ],
      status: "DRAFT",
      notes: "Pendiente de confirmar cantidades.",
    },
    {
      customer: hotel,
      items: [
        [regalo, "4"],
        [miel, "6"],
      ],
      delivery: ["PENDING", "HOME", shiftDate(today, 2)],
      shipping: "85",
      payment: ["partial", "OWNER_CASH"],
    },
    {
      customer: frida,
      items: [
        [nuez, "0.25"],
        [garapinada, "3"],
      ],
      status: "DRAFT",
      notes: "Cotización para regalo de fin de semana.",
    },
  ];
  for (const [index, example] of orders.entries()) {
    const actor = index % 2 ? laura : owner;
    const order = await draftOrder(actor, delitte, example);
    if (example.status === "DRAFT") continue;
    const confirmed = await transitionOrder(
      actor,
      delitte,
      order.id,
      "CONFIRMED",
    );
    if (example.status === "CANCELLED") {
      await transitionOrder(actor, delitte, order.id, "CANCELLED");
      continue;
    }
    if (example.delivery) {
      const [delivery_status, delivery_method, delivery_date] =
        example.delivery;
      await saveDelivery(actor, delitte, order.id, {
        version: confirmed.version,
        delivery_status,
        delivery_method,
        delivery_date,
        delivery_address: example.customer.address,
      });
    }
    if (example.payment) {
      const [kind, fund_location] = example.payment;
      const cashier = cashiers[fund_location];
      const payment = await recordPayment(cashier, delitte, {
        order_id: order.id,
        amount: decimal(
          kind === "partial" ? order.total_cents / 3n : order.total_cents,
        ),
        fund_location,
        reference: `DEMO-${order.number}`,
        paid_at: localInput(new Date(), timezone),
        idempotency_key: randomUUID(),
      });
      if (kind === "reversed")
        await reversePayment(
          cashier,
          delitte,
          payment.id,
          "Captura duplicada de ejemplo.",
        );
    }
  }

  const recent = (daysAgo: number) =>
    shiftDate(today, -Math.min(daysAgo, Number(today.slice(8)) - 1));
  const expenseConcepts = [];
  for (const concept of initialExpenseConcepts)
    expenseConcepts.push(await saveExpenseConcept(owner, delitte, concept));
  await saveExpenseEntry(owner, delitte, {
    items: [
      { concept_id: expenseConcepts[0].id, quantity: "2.5", price: "285.00" },
      { concept_id: expenseConcepts[4].id, quantity: "6", price: "40.00" },
    ],
    fund_location: "OWNER_BANK",
    responsible: "Miguel",
    spent_at: `${today}T11:30`,
  });
  const expenses = [
    [
      "Compra de nuez a granel",
      "Materia prima",
      "1450.00",
      "OWNER_BANK",
      today,
    ],
    [
      "Cajas y etiquetas para pedidos",
      "Empaque",
      "389.40",
      "LAURA_CASH",
      recent(1),
    ],
    [
      "Reparto local de pedidos",
      "Transporte y logística",
      "175.00",
      "OWNER_CASH",
      recent(2),
    ],
    [
      "Sesión de fotos de catálogo",
      "Publicidad",
      "650.00",
      "LAURA_BANK",
      recent(3),
    ],
    [
      "Servicio de selladora",
      "Equipo y mantenimiento",
      "295.00",
      "OWNER_BANK",
      recent(5),
    ],
    [
      "Impresión de etiquetas duplicada",
      "Empaque",
      "110.00",
      "LAURA_CASH",
      recent(6),
      false,
    ],
    [
      "Renta de espacio de empaque",
      "Renta",
      "1250.00",
      "OWNER_BANK",
      shiftDate(today, -40),
    ],
  ] as const;
  for (const [
    concept,
    category,
    amount,
    fund_location,
    date,
    active = true,
  ] of expenses) {
    const isLaura = fund_location.startsWith("LAURA_");
    await saveExpense(isLaura ? laura : owner, delitte, {
      concept,
      category,
      amount,
      fund_location,
      responsible: isLaura ? "Laura" : "Miguel",
      spent_at: `${date}T10:30`,
      active,
    });
  }
}

async function seedTienda(owner: string) {
  const date = localInput(new Date(), timezone);
  const customer = await saveCustomer(owner, tienda, {
    name: "Cafetería Loma Alta",
    email: "loma.alta@ejemplo.test",
    address: "Calle del Encino 7",
  });
  const product = await saveProduct(owner, tienda, {
    name: "Caja de botanas para oficina",
    unit: "caja",
    price_cents: "560.00",
    allows_fractional: false,
  });
  const order = await draftOrder(owner, tienda, {
    customer,
    items: [[product, "4"]],
  });
  await transitionOrder(owner, tienda, order.id, "CONFIRMED");
  const bank = await saveAccount(owner, tienda, {
    name: "Banco de demostración",
    type: "DEBIT",
    active: true,
  });
  const credit = await saveAccount(owner, tienda, {
    name: "Tarjeta de crédito demo",
    type: "CREDIT",
    active: true,
  });
  await savePaymentMethod(owner, tienda, { name: "Cheque", active: false });
  await recordPayment(owner, tienda, {
    order_id: order.id,
    account_id: bank.id,
    amount: "1800.00",
    method: "Transferencia",
    paid_at: date,
    reference: "DEMO-TIENDA-01",
    idempotency_key: randomUUID(),
  });
  await saveExpense(owner, tienda, {
    concept: "Compra de material de empaque",
    category: "Empaque",
    amount: "730.00",
    account_id: credit.id,
    spent_at: date,
    responsible: "Miguel",
  });
  await payCreditCard(owner, tienda, {
    source_account_id: bank.id,
    credit_account_id: credit.id,
    amount: "300.00",
    paid_at: date,
    reference: "DEMO-TARJETA-01",
    idempotency_key: randomUUID(),
  });
  const duplicate = await payCreditCard(owner, tienda, {
    source_account_id: bank.id,
    credit_account_id: credit.id,
    amount: "300.00",
    paid_at: date,
    reference: "DEMO-TARJETA-02",
    idempotency_key: randomUUID(),
  });
  await cancelCardPayment(
    owner,
    tienda,
    duplicate.id,
    "Transferencia capturada dos veces.",
  );
}

export async function seedDemo(admin: Client, authFile: string) {
  const demoUsers: [string, string, Role][] = [
    [demoOwnerEmail, "Miguel", "OWNER"],
    ["laura@delit.com", "Laura Méndez", "SALES"],
    ["finanzas@delitte.test", "Diego Ruiz", "FINANCE"],
    ["consulta@delitte.test", "Lucía Acosta", "VIEWER"],
  ];
  const users = demoUsers.map(([email, name, role]) => ({
    id: randomUUID(),
    email,
    name,
    role,
    membershipId: randomUUID(),
  }));
  const [owner, laura, finance] = users;
  const delitteId = randomUUID();
  const tiendaId = randomUUID();
  await admin.query(
    "INSERT INTO company(id, slug, name, timezone) VALUES ($1, $2, $3, $7), ($4, $5, $6, $7)",
    [
      delitteId,
      delitte,
      "Nueces Delitte · Demo",
      tiendaId,
      tienda,
      "Tienda Vértice · Demo",
      timezone,
    ],
  );
  for (const user of users) {
    await admin.query(
      "INSERT INTO profile(id, email, name) VALUES ($1, $2, $3)",
      [user.id, user.email, user.name],
    );
    await admin.query(
      "INSERT INTO membership(id, company_id, user_id, role) VALUES ($1, $2, $3, $4)",
      [user.membershipId, delitteId, user.id, user.role],
    );
  }
  await admin.query(
    "INSERT INTO membership(id, company_id, user_id, role) VALUES ($1, $2, $3, 'OWNER')",
    [randomUUID(), tiendaId, owner.id],
  );
  await admin.query("INSERT INTO platform_operator(user_id) VALUES ($1)", [
    owner.id,
  ]);
  await admin.query(
    `INSERT INTO invitation(id, company_id, email, role, token_hash, expires_at, created_by)
     VALUES ($1, $2, 'ventas@ejemplo.test', 'SALES', $3, now() + interval '7 days', $4)`,
    [randomUUID(), delitteId, randomBytes(32).toString("hex"), owner.id],
  );
  await saveLauraMembership(owner.id, delitte, laura.membershipId);
  await seedDelitte(owner.id, laura.id, finance.id);
  await seedTienda(owner.id);
  await writeFile(
    authFile,
    JSON.stringify({
      secret: randomBytes(32).toString("hex"),
      users: users.map(({ id, email }) => {
        const salt = randomBytes(16).toString("hex");
        return {
          id,
          email,
          salt,
          passwordHash: scryptSync(demoPassword, salt, 64).toString("hex"),
        };
      }),
    }),
    { mode: 0o600 },
  );
}
