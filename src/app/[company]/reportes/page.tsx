import Link from "next/link";
import { reports } from "@/modules/reports/catalog";
import { PageHeading, Panel } from "@/shared/ui/page";
import { Button } from "@/shared/ui/button";
export default async function Reports({
  params,
}: {
  params: Promise<{ company: string }>;
}) {
  const { company } = await params;
  return (
    <>
      <PageHeading
        eyebrow="Información para decidir"
        title="Reportes"
        description="Consulta los cortes y desgloses de tu empresa. Selecciona un reporte para comenzar."
      />
      <Panel title="Reportes disponibles">
        {reports.map((report) => (
          <article key={report.path} className="editor-body">
            <h3>{report.title}</h3>
            <p className="subtitle mb-4">{report.description}</p>
            <Button asChild variant="outline">
              <Link href={`/${company}/reportes/${report.path}`}>
                Abrir {report.title.toLowerCase()}
              </Link>
            </Button>
          </article>
        ))}
      </Panel>
    </>
  );
}
