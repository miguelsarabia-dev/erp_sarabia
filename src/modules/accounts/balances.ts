/** A movement attributed to one company, in integer centavos. */
export type AccountMovement = {
  companyId: string;
  accountId: string;
  amountCents: bigint;
};

export type CreditCardPayment = {
  companyId: string;
  sourceAccountId: string;
  creditAccountId: string;
  amountCents: bigint;
};

/**
 * Positive balances on cash and debit accounts are funds available. Positive
 * balances on credit cards are amounts owed. Card payments move money between
 * the two accounts and are not a second expense.
 */
export function accountBalance(
  companyId: string,
  accountId: string,
  type: "CASH" | "DEBIT" | "CREDIT",
  receipts: readonly AccountMovement[],
  expenses: readonly AccountMovement[],
  cardPayments: readonly CreditCardPayment[],
): bigint {
  const sum = (items: readonly AccountMovement[]) =>
    items.reduce(
      (total, item) =>
        item.companyId === companyId && item.accountId === accountId
          ? total + item.amountCents
          : total,
      0n,
    );
  const payments = cardPayments.reduce((total, payment) => {
    if (payment.companyId !== companyId) return total;
    if (type === "CREDIT" && payment.creditAccountId === accountId)
      return total + payment.amountCents;
    if (type !== "CREDIT" && payment.sourceAccountId === accountId)
      return total + payment.amountCents;
    return total;
  }, 0n);
  return type === "CREDIT"
    ? sum(expenses) - payments
    : sum(receipts) - sum(expenses) - payments;
}
