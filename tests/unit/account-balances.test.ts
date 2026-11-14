import { describe, expect, it } from "vitest";
import { accountBalance } from "@/modules/accounts/balances";

describe("saldos de cuentas por empresa", () => {
  it("inicia en cero y separa movimientos de diferentes empresas", () => {
    const receipts = [
      { companyId: "delitte", accountId: "bbva", amountCents: 10000n },
      { companyId: "otra", accountId: "bbva", amountCents: 50000n },
    ];
    expect(accountBalance("delitte", "efectivo", "CASH", [], [], [])).toBe(0n);
    expect(accountBalance("delitte", "bbva", "DEBIT", receipts, [], [])).toBe(
      10000n,
    );
  });

  it("registra una compra con tarjeta y su pago sin duplicar el gasto", () => {
    const receipts = [
      { companyId: "delitte", accountId: "bbva", amountCents: 10000n },
    ];
    const expenses = [
      { companyId: "delitte", accountId: "plata", amountCents: 3500n },
    ];
    const payments = [
      {
        companyId: "delitte",
        sourceAccountId: "bbva",
        creditAccountId: "plata",
        amountCents: 2000n,
      },
    ];
    expect(
      accountBalance("delitte", "bbva", "DEBIT", receipts, expenses, payments),
    ).toBe(8000n);
    expect(
      accountBalance(
        "delitte",
        "plata",
        "CREDIT",
        receipts,
        expenses,
        payments,
      ),
    ).toBe(1500n);
    expect(expenses.reduce((total, item) => total + item.amountCents, 0n)).toBe(
      3500n,
    );
  });
});
