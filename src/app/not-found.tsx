import Link from "next/link";
export default function NotFound() {
  return (
    <div className="max-w-xl mx-auto p-10">
      <h1>Página no disponible</h1>
      <p className="subtitle mb-6">El registro no existe o no tienes acceso.</p>
      <Link className="link" href="/">
        Volver a mis empresas
      </Link>
    </div>
  );
}
