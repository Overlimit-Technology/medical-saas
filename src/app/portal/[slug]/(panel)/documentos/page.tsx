import { FileText, ScanLine } from "lucide-react";
import PortalDocumentButton from "@/presentation/portal/PortalDocumentButton";
import PortalImagingButton from "@/presentation/portal/PortalImagingButton";
import { DicomReviewService } from "@/server/imaging/DicomReviewService";
import PortalConsents from "@/presentation/portal/PortalConsents";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import { studyTitle } from "@/lib/imaging/modality";
import { capFirst, shortDate } from "@/presentation/portal/format";
import { PortalService, requirePortalPage } from "@/server/portal/PortalService";
import { PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { DOCUMENT_TYPE_META, type DocumentTemplateType } from "@/lib/documents/documentTemplate";

export const dynamic = "force-dynamic";

export default async function PortalDocumentos(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const ctx = await requirePortalPage(params.slug);
  const [docs, issued, pendingConsents, imaging] = await Promise.all([
    PortalService.documents(ctx),
    PatientDocumentsService.portalList(ctx.clinic.clinicId, ctx.patient.id),
    ConsentRequestService.portalPending(ctx.clinic.clinicId, ctx.patient.id),
    DicomReviewService.portalStudies(ctx.clinic.clinicId, ctx.patient.id),
  ]);

  return (
    <section className="view" aria-label="Documentos">
      <div className="page-head">
        <div>
          <span className="tag">Documentos</span>
          <h1>
            Tus exámenes, <span className="accent">siempre a mano</span>
          </h1>
          <p className="lead">Consentimientos por firmar, documentos emitidos e imágenes y exámenes de tu ficha.</p>
        </div>
      </div>

      <PortalConsents
        slug={params.slug}
        clinicName={ctx.clinic.name}
        pending={pendingConsents.map((c) => ({ id: c.id, title: c.title, expiresAt: c.expiresAt.toISOString() }))}
      />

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

      {imaging.length ? (
        <div className="card" aria-label="Imágenes">
          <h2 className="small" style={{ fontWeight: 700, marginBottom: 8 }}>
            Imágenes
          </h2>
          <div className="rows">
            {imaging.map((st) => (
              <div className="lrow" key={st.id}>
                <span className="icon">
                  <ScanLine size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <b>{studyTitle(st.description, st.modalities)}</b>
                  <span className="small">
                    {st.studyDate ? shortDate(new Date(st.studyDate)) : "Sin fecha"} · {st.instanceCount} {st.instanceCount === 1 ? "imagen" : "imágenes"}
                  </span>
                </div>
                <span className="st ok">Disponible</span>
                <PortalImagingButton slug={params.slug} studyId={st.id} />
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
