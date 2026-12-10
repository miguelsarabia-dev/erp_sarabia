import { Field, Select } from "@/shared/ui/forms";
import {
  fundLocations,
  standardFundLocations,
  type FundFilter,
} from "./locations";

export function FundSelect({
  label,
  value = "",
  placeholder,
  required = true,
}: {
  label: string;
  value?: string;
  placeholder: string;
  required?: boolean;
}) {
  return (
    <Field label={label}>
      <Select name="fund_location" defaultValue={value} required={required}>
        <option value="" disabled={required}>
          {placeholder}
        </option>
        {standardFundLocations.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function FundFilterSelect({
  label,
  value,
}: {
  label: string;
  value: FundFilter;
}) {
  return (
    <Field label={label}>
      <Select name="fund" defaultValue={value}>
        <option value="">Todas las opciones</option>
        {Object.entries(fundLocations).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
        <option value="unclassified">Sin clasificar</option>
      </Select>
    </Field>
  );
}
