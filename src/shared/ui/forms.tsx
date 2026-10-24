import type { ComponentProps, ReactNode } from "react";
import { cn } from "./button";
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn("input", className)} {...props} />;
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}
export function Select({ children, ...props }: ComponentProps<"select">) {
  return (
    <select className="input" {...props}>
      {children}
    </select>
  );
}
export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea className="input min-h-24" {...props} />;
}
export function Toggle({
  name,
  label,
  checked = true,
}: {
  name: string;
  label: string;
  checked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={checked}
        className="size-4 accent-primary"
      />
      {label}
    </label>
  );
}
export function Notice({ message }: { message?: string }) {
  return message ? (
    <div role="status" className="notice">
      {message}
    </div>
  ) : null;
}
