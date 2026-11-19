// Initial expense catalogs. Stored values remain readable on historical records.
export const expenseCategories = [
  "Materia prima",
  "Empaque",
  "Transporte y logística",
  "Servicios",
  "Renta",
  "Nómina",
  "Mano de obra",
  "Equipo y mantenimiento",
  "Publicidad",
  "Impuestos y comisiones",
  "Otros",
] as const;

export const expensePaymentTypes = [
  "Efectivo",
  "Tarjeta de crédito",
  "Tarjeta de débito",
  "Transferencia",
] as const;

export const expenseResponsibles = ["Miguel", "Laura"] as const;

export function isCatalogValue(
  value: string,
  catalog: readonly string[],
  previous?: string,
) {
  return catalog.includes(value) || value === previous;
}
