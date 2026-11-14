import { Button } from "./button";
import { Field, Select } from "./forms";

type User = {
  user_id: string;
  active: boolean;
  user: { name: string; email: string };
};
export function selectedUser(
  value: string | undefined,
  users: User[],
  allowUnassigned = false,
) {
  return value &&
    (users.some((u) => u.user_id === value) ||
      (allowUnassigned && value === "unassigned"))
    ? value
    : "";
}
export function UserSelect({
  users,
  value,
  allowUnassigned = false,
}: {
  users: User[];
  value: string;
  allowUnassigned?: boolean;
}) {
  return (
    <Field label="Usuario">
      <Select name="user" defaultValue={value}>
        <option value="">Todos los usuarios</option>
        {users.map((u) => (
          <option key={u.user_id} value={u.user_id}>
            {u.user.name || u.user.email}
            {u.active ? "" : " (inactivo)"}
          </option>
        ))}
        {allowUnassigned ? (
          <option value="unassigned">Sin asignar</option>
        ) : null}
      </Select>
    </Field>
  );
}
export function UserFilter({
  users,
  value,
  allowUnassigned = false,
}: {
  users: User[];
  value: string;
  allowUnassigned?: boolean;
}) {
  return (
    <form className="toolbar">
      <UserSelect
        users={users}
        value={value}
        allowUnassigned={allowUnassigned}
      />
      <Button variant="outline">Filtrar</Button>
    </form>
  );
}
export function userName(users: User[], id: string | null) {
  const user = users.find((u) => u.user_id === id);
  return user ? user.user.name || user.user.email : id ? "Usuario no disponible" : "Sin asignar";
}
