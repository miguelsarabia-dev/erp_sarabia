const MAX = 9_000_000_000_000n;
export function parseFixed(value: string, scale: number): bigint {
  const clean = value.trim();
  const match = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${scale}}))?$`).exec(
    clean,
  );
  if (!match)
    throw new Error(
      `Introduce un importe positivo con hasta ${scale} decimales.`,
    );
  const result =
    BigInt(match[1]) * 10n ** BigInt(scale) +
    BigInt((match[2] ?? "").padEnd(scale, "0"));
  if (result > MAX) throw new Error("El valor excede el límite permitido.");
  return result;
}
export const cents = (value: string) => parseFixed(value, 2);
export const milli = (value: string) => parseFixed(value, 3);
export function lineTotal(price: bigint, quantity: bigint): bigint {
  if (price < 0n || quantity <= 0n)
    throw new Error("Precio o cantidad inválidos.");
  const result = (price * quantity + 500n) / 1000n;
  if (result > MAX) throw new Error("El total excede el límite permitido.");
  return result;
}
export function orderTotals(
  lines: bigint[],
  discount: bigint,
  shipping: bigint,
) {
  const subtotal = lines.reduce((a, b) => a + b, 0n);
  if (discount < 0n || discount > subtotal || shipping < 0n)
    throw new Error("El descuento debe estar entre cero y el subtotal.");
  const total = subtotal - discount + shipping;
  if (total > MAX) throw new Error("El total excede el límite permitido.");
  return { subtotal, total };
}
export function decimal(value: bigint, scale = 2) {
  const factor = 10n ** BigInt(scale);
  return `${value / factor}.${(value % factor).toString().padStart(scale, "0")}`;
}
export function money(value: bigint) {
  const sign = value < 0n ? "−" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}$${(absolute / 100n).toLocaleString("es-MX")}.${(absolute % 100n).toString().padStart(2, "0")}`;
}
