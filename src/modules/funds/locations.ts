import type { FundLocation } from "@/generated/prisma/client";

export const fundLocations = {
  OWNER_BANK: "Banco de Miguel",
  OWNER_CASH: "Efectivo de Miguel",
  LAURA_BANK: "Banco de Laura",
  LAURA_CASH: "Efectivo de Laura",
  DISTRIBUTOR_CUSTODY: "Custodia de distribuidor",
} satisfies Record<FundLocation, string>;

export type FundFilter = FundLocation | "unclassified" | "";

export function usesSimpleFinance(slug: string) {
  return slug === "nueces-delitte";
}

export function selectedFund(value?: string): FundFilter {
  if (value === "unclassified") return value;
  return value && Object.hasOwn(fundLocations, value)
    ? (value as FundLocation)
    : "";
}

export function fundLabel(value: FundLocation | null) {
  return value ? fundLocations[value] : "Sin clasificar";
}

export const standardFundLocations = Object.entries(fundLocations).filter(
  ([key]) => key !== "DISTRIBUTOR_CUSTODY",
);
