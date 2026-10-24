"use client";
import { Button } from "@/shared/ui/button";
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-xl mx-auto p-10">
      <h1>No pudimos completar esta consulta</h1>
      <p className="subtitle mb-6">
        Comprueba la conexión e inténtalo de nuevo. Si el problema continúa,
        contacta al administrador.
      </p>
      <Button onClick={reset}>Volver a intentar</Button>
    </div>
  );
}
