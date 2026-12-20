import { prisma } from "@/lib/prisma";
import { attachmentTitle, NOT_LINKED_MESSAGE, recordFileType } from "@/lib/messaging/attachmentToRecord";
import { savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { AuditService } from "@/server/audit/AuditService";
import { downloadInboxAttachment } from "./attachmentDownload";
import { InboxError } from "./transport";

/**
 * 2.1 (b) · «Guardar en ficha»: copia un adjunto recibido a los documentos privados del paciente vinculado.
 * Usa el mismo almacenamiento que PatientDocument y respeta la cuota del plan (StorageService lanza STORAGE_FULL).
 * No queda visible en el portal: lo publica la clínica si quiere.
 */
export async function saveAttachmentToRecord(input: { clinicId: string; userId: string; role: string; messageId: string; index: number }) {
  const { found, media } = await downloadInboxAttachment(input.clinicId, input.userId, input.messageId, input.index);
  if (found.store === "demo") throw new InboxError("En el modo prototipo los archivos no se guardan en fichas reales.", 409, "DEMO_ONLY");
  if (found.direction !== "INBOUND") throw new InboxError("Solo se guardan en la ficha los archivos que envió el contacto.", 400, "VALIDATION");
  if (!found.patientId) throw new InboxError(NOT_LINKED_MESSAGE, 409, "NOT_LINKED");
  const patient = await prisma.patient.findFirst({ where: { id: found.patientId, clinicId: input.clinicId }, select: { id: true } });
  if (!patient) throw new InboxError(NOT_LINKED_MESSAGE, 409, "NOT_LINKED");
  const type = recordFileType(media.mimeType || found.attachment.mimeType);
  if (!type) throw new InboxError("Este tipo de archivo no se puede guardar en la ficha.", 415, "VALIDATION");

  const doc = await savePatientDocument({
    clinicId: input.clinicId,
    patientId: patient.id,
    pdf: media.data,
    fileType: type,
    title: attachmentTitle({ channel: found.channel, name: found.attachment.name ?? null, type: found.attachment.type, receivedAt: new Date(found.receivedAt) }),
    templateId: null,
    templateVersion: null,
    templateType: "GENERIC",
    status: "RECEIVED",
    category: "CHAT_ATTACHMENT",
    actor: { userId: input.userId, role: input.role },
  });
  await AuditService.log(
    "crm.attachment.saved_to_record",
    input.userId,
    JSON.stringify({ clinicId: input.clinicId, patientId: patient.id, documentId: doc.id, conversationId: found.conversationId, channel: found.channel }),
  );
  return { documentId: doc.id, patientId: patient.id, title: doc.title };
}
