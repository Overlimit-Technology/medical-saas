import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { canPerform } from "@/lib/permissions";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { CareAccessError, careOf } from "@/server/clinical/CareAccess";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";
import { DocumentError, type DocumentActor } from "@/server/documents/PatientDocumentsService";

/**
 * PA07 · Sesión y permisos de las rutas de documentos. Ver la lista: personal clínico o quien ve Pacientes. Emitir:
 * los tipos clínicos solo el personal clínico (con PIN); el resto, también quien edita Pacientes.
 */
export async function documentSession(need: "view" | "edit", patientId: string) {
  const session = await requireClinicSession();
  const team = canSeeClinical(session);
  // Del equipo clínico, los documentos clínicos los abre quien atiende a la persona; el resto elige un motivo.
  const clinical = team && (await careOf(session, patientId)).allowed;
  if (!clinical && !canPerform(session, "PATIENTS", need)) throw team ? new CareAccessError(patientId) : new Error("Acceso denegado.");
  const actor: DocumentActor = { userId: session.userId, role: session.role, clinical };
  return { session, actor, needsReason: team && !clinical ? patientId : null };
}

/** El motivo y el PIN clínico se piden solo cuando el documento es clínico. */
export async function unlockIfClinical({ session, needsReason }: Pick<Awaited<ReturnType<typeof documentSession>>, "session" | "needsReason">, clinical: boolean) {
  if (!clinical) return;
  if (needsReason) throw new CareAccessError(needsReason);
  await requireClinicalUnlock(session);
}

export function documentFail(error: unknown, fallback: string) {
  if (error instanceof DocumentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
  return clinicalError(error, fallback);
}

/** Archivo que no es PDF (adjuntos guardados desde la bandeja): se entrega con su tipo, como descarga. */
export function fileResponse(buffer: Buffer, name: string, mimeType: string) {
  if (mimeType === "application/pdf") return pdfResponse(buffer, name);
  const safe = name.replace(/[^A-Za-z0-9À-ÿ _.-]+/g, "").trim() || "archivo";
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `attachment; filename="archivo"; filename*=UTF-8''${encodeURIComponent(safe)}`,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function pdfResponse(buffer: Buffer, name: string, extra?: Record<string, string>) {
  const safe = name.replace(/[^A-Za-z0-9À-ÿ _.-]+/g, "").trim() || "documento";
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="documento.pdf"; filename*=UTF-8''${encodeURIComponent(safe)}.pdf`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

export const documentInputSchema = z.object({
  templateId: z.string().min(1),
  appointmentId: z.string().min(1).nullish(),
  treatmentPlanId: z.string().min(1).nullish(),
  title: z.string().max(160).nullish(),
});
