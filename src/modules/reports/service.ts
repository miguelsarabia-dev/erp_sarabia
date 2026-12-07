import "server-only";
import { formatInTimeZone } from "date-fns-tz";
import { companyTransaction } from "@/shared/db/context";
import { period } from "@/shared/dates";
import {
  historicalFundLocations,
  movementFundLocation,
} from "@/modules/funds/service";
import { usesSimpleFinance } from "@/modules/funds/locations";
import {
  reportWeek,
  selectedOwner,
  weeklyCut,
  type ReportMovement,
} from "./domain";

export function weeklyReport(
  actor: string,
  slug: string,
  date: string,
  owner = "all",
) {
  const week = reportWeek(date);
  const filter = selectedOwner(owner);
  return companyTransaction(actor, slug, "read", async (tx, ctx) => {
    const { from, to } = period(week.start, week.end, ctx.timezone);
    const history = await historicalFundLocations(tx, ctx);
    if (!usesSimpleFinance(ctx.slug)) {
      const owners = await tx.membership.findMany({
        where: { company_id: ctx.companyId, role: "OWNER" },
        select: { user_id: true },
      });
      const ownerIds = new Set(owners.map((member) => member.user_id));
      const accounts = await tx.financialAccount.findMany({
        select: { id: true, holder_id: true, type: true },
      });
      for (const account of accounts) {
        if (!account.holder_id || !ownerIds.has(account.holder_id)) continue;
        if (account.type === "CASH") history.set(account.id, "OWNER_CASH");
        if (account.type === "DEBIT") history.set(account.id, "OWNER_BANK");
      }
    }
    const payments = await tx.payment.findMany({
      where: { paid_at: { gte: from, lt: to }, reversal: null },
      select: {
        amount_cents: true,
        paid_at: true,
        fund_location: true,
        account_id: true,
      },
    });
    const expenses = await tx.expense.findMany({
      where: {
        active: true,
        paid: true,
        OR: [
          { paid_at: { gte: from, lt: to } },
          { paid_at: null, spent_at: { gte: from, lt: to } },
        ],
      },
      select: {
        amount_cents: true,
        spent_at: true,
        paid_at: true,
        fund_location: true,
        account_id: true,
        category: true,
        items: { select: { category: true, total_cents: true } },
      },
    });
    const movements: ReportMovement[] = [
      ...payments.map((payment) => ({
        kind: "sale" as const,
        amount: payment.amount_cents,
        day: formatInTimeZone(payment.paid_at, ctx.timezone, "yyyy-MM-dd"),
        location: movementFundLocation(payment, history),
        category: "Ventas cobradas",
      })),
      ...expenses.map((expense) => ({
        kind: "expense" as const,
        amount: expense.amount_cents,
        day: formatInTimeZone(
          expense.paid_at ?? expense.spent_at,
          ctx.timezone,
          "yyyy-MM-dd",
        ),
        location: movementFundLocation(expense, history),
        category: expense.category,
        categoryParts: expense.items.length
          ? expense.items.map((item) => ({
              category: item.category,
              amount: item.total_cents,
            }))
          : undefined,
      })),
    ];
    return { ctx, week, filter, ...weeklyCut(movements, week.days, filter) };
  });
}
