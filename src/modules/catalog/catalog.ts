export const sellableUnits = [
  { value: "pieza", label: "Pieza" },
  { value: "paquete", label: "Paquete" },
  { value: "caja", label: "Caja" },
  { value: "bolsa", label: "Bolsa" },
  { value: "kg", label: "Kilogramo (kg)" },
  { value: "g", label: "Gramo (g)" },
  { value: "l", label: "Litro (l)" },
  { value: "ml", label: "Mililitro (ml)" },
] as const;

export const sellableUnitValues = sellableUnits.map((unit) => unit.value) as [
  (typeof sellableUnits)[number]["value"],
  ...(typeof sellableUnits)[number]["value"][],
];

export function skuPrefix(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "PRODUCTO"
  );
}
