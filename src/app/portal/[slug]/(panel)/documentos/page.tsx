import { FileText, ScanLine } from "lucide-react";
import PortalDocumentButton from "@/presentation/portal/PortalDocumentButton";
import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import { capFirst, shortDate } from "@/presentation/portal/format";
import { PortalService, requirePortalPage } from "@/server/portal/PortalService";
import { PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { DOCUMENT_TYPE_META, type DocumentTemplateType } from "@/lib/documents/documentTemplate";

export const dynamic = "force-dynamic";

export default async function PortalDocumentos({ params }: { params: { slug: string } }) {
  const ctx = await requirePortalPage(params.slug);
  const [docs, issued] = await Promise.all([PortalService.documents(ctx), PatientDocumentsService.portalList(ctx.clinic.clinicId, ctx.patient.id)]);

  return (
    <section className="view" aria-label="Documentos">
      <div className="page-head">
        <div>
          <span className="tag">Documentos</span>
          <h1>
            Tus exámenes, <span className="accent">siempre a mano</span>
          </h1>
          <p className="lead">Imágenes y exámenes que la clínica registró en tu ficha.</p>
        </div>
      </div>

      {issued.length ? (
        <div className="card">
          <div className="rows">
            {issued.map((doc) => (
              <div className="lrow" key={doc.id}>
                <span className="icon">
                  <FileText size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <b>{doc.title}</b>
                  <span className="small">
                    {shortDate(doc.issuedAt)} · {DOCUMENT_TYPE_META[doc.templateType as DocumentTemplateType]?.label ?? "Documento"}
                  </span>
                </div>
                <span className="st ok">Disponible</span>
                <PortalDocumentButton src={`/api/portal/${params.slug}/documentos/emitidos/${doc.id}`} title={doc.title} isPdf />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="card">
        {docs.length ? (
          <div className="rows">
            {docs.map((doc) => (
              <div className="lrow" key={doc.id}>
                <span className="icon">
                  <ScanLine size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <b>{doc.studyName}</b>
                  <span className="small">
                    {shortDate(doc.studiedAt)} · {doc.doctorName}
                  </span>
                  {doc.observation ? <p className="small">{doc.observation}</p> : null}
                </div>
                <span className={`st ${doc.fileUrl ? "ok" : "warn"}`}>
                  {doc.fileUrl ? "Disponible" : capFirst(doc.status)}
                </span>
                {doc.fileUrl ? <PortalDocumentButton src={doc.fileUrl} title={doc.studyName} isPdf={doc.mimeType === "application/pdf"} /> : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <ZensyaLogo size={44} />
            <b>Aún no tienes documentos</b>
            <p className="small">Cuando la clínica suba tus exámenes o imágenes, aparecerán aquí.</p>
          </div>
        )}
      </div>
    </section>
  );
}
