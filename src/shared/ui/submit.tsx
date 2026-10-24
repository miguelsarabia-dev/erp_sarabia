"use client";
import { useFormStatus } from "react-dom";
import { Button } from "./button";
export function Submit({
  children = "Guardar",
  variant = "default",
}: {
  children?: React.ReactNode;
  variant?: "default" | "outline" | "destructive";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      {pending ? "Guardando…" : children}
    </Button>
  );
}
