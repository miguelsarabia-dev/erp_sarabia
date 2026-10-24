import { fromZonedTime, formatInTimeZone } from "date-fns-tz";
export function validTimezone(zone: string) {
  try {
    new Intl.DateTimeFormat("es-MX", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
export function localInstant(value: string, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !validTimezone(zone))
    throw new Error("Fecha inválida.");
  const instant = fromZonedTime(value, zone);
  if (
    !Number.isFinite(instant.getTime()) ||
    formatInTimeZone(instant, zone, "yyyy-MM-dd'T'HH:mm") !== value
  )
    throw new Error("La fecha no existe en esta zona horaria.");
  return instant;
}
export function period(start: string, end: string, zone: string) {
  const from = localInstant(`${start}T00:00`, zone);
  const last = localInstant(`${end}T00:00`, zone);
  if (last < from) throw new Error("El periodo es inválido.");
  const next = new Date(`${end}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const to = localInstant(`${next.toISOString().slice(0, 10)}T00:00`, zone);
  return { from, to };
}
export const localDate = (date: Date, zone: string) =>
  formatInTimeZone(date, zone, "dd MMM yyyy, HH:mm");
export const localInput = (date: Date, zone: string) =>
  formatInTimeZone(date, zone, "yyyy-MM-dd'T'HH:mm");
