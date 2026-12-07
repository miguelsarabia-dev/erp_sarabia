import "server-only";
import { companyTransaction } from "@/shared/db/context";
import { period } from "@/shared/dates";
export function dashboard(
  actor: string,
  slug: string,
  start: string,
  end: string,
  user = "",
) {
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const { from, to } = period(start, end, ctx.timezone);
    const orders = await tx.order.findMany({
      where: {
        ...(user ? { created_by: user } : {}),
        confirmed_at: { gte: from, lt: to },
        OR: [{ cancelled_at: null }, { cancelled_at: { gte: to } }],
      },
      orderBy: { confirmed_at: "desc" },
    });
    const payments = await tx.payment.findMany({
      where: {
        paid_at: { gte: from, lt: to },
        reversal: null,
        ...(user ? { created_by: user } : {}),
      },
    });
    const expenses = await tx.expense.findMany({
      where: {
        active: true,
        spent_at: { gte: from, lt: to },
        ...(user ? { created_by: user } : {}),
      },
      orderBy: { spent_at: "desc" },
    });
    const allOrders = await tx.order.findMany({
      where: {
        ...(user ? { created_by: user } : {}),
        confirmed_at: { lt: to },
        OR: [{ cancelled_at: null }, { cancelled_at: { gte: to } }],
      },
    });
    const allPayments = await tx.$queryRaw<
      { order_id: string; amount_cents: bigint }[]
    >`SELECT id AS order_id, erp_private.order_paid_at(id,${to}::timestamptz) AS amount_cents FROM sales_order`;
    const pending = await tx.expense.aggregate({
      where: {
        active: true,
        spent_at: { lt: to },
        ...(user ? { created_by: user } : {}),
        OR: [{ paid: false }, { paid_at: { gte: to } }],
      },
      _sum: { amount_cents: true },
    });
    const sales = orders.reduce((a, o) => a + o.total_cents, 0n);
    const collected = payments.reduce((a, p) => a + p.amount_cents, 0n);
    const spent = expenses.reduce((a, e) => a + e.amount_cents, 0n);
    const validOrderIds = new Set(allOrders.map((o) => o.id));
    const paid = allPayments
      .filter((p) => validOrderIds.has(p.order_id))
      .reduce((a, p) => a + p.amount_cents, 0n);
    return {
      ctx,
      sales,
      collected,
      spent,
      payable: pending._sum.amount_cents ?? 0n,
      receivable: allOrders.reduce((a, o) => a + o.total_cents, 0n) - paid,
      count: orders.length,
      recentExpenses: expenses.slice(0, 5),
      recentOrders: orders.slice(0, 5),
    };
  });
}
