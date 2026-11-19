export type Role = "OWNER" | "ADMIN" | "SALES" | "FINANCE" | "VIEWER";
export type Permission =
  | "cash.write"
  | "read"
  | "sales.write"
  | "finance.write"
  | "members.write"
  | "company.write";
const grants: Record<Permission, readonly Role[]> = {
  "cash.write": ["OWNER", "ADMIN", "SALES", "FINANCE"],
  read: ["OWNER", "ADMIN", "SALES", "FINANCE", "VIEWER"],
  "sales.write": ["OWNER", "ADMIN", "SALES"],
  "finance.write": ["OWNER", "ADMIN", "FINANCE"],
  "members.write": ["OWNER", "ADMIN"],
  "company.write": ["OWNER"],
};
export function can(role: Role, permission: Permission) {
  return grants[permission].includes(role);
}
export const roleNames: Record<Role, string> = {
  OWNER: "Miguel",
  ADMIN: "Administrador",
  SALES: "Ventas",
  FINANCE: "Finanzas",
  VIEWER: "Consulta",
};
