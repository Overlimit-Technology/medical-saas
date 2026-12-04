import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeClinical } from "@/lib/navigation";
import { canPerform } from "@/lib/permissions";
import { requireClinicalUnlock } from "@/server/clinical/clinicalPin";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";
import { DocumentError, type DocumentActor } from "@/server/documents/PatientDocumentsService";

/**
 * PA07 · Sesión y permisos de las rutas de documentos. Ver la lista: personal clínico o quien ve Pacientes. Emitir:
 * los tipos clínicos solo el personal clínico (con PIN); el resto, también quien edita Pacientes.
 */
export async function documentSession(need: "view" | "edit") {
  const session = await requireClinicSession();
  const clinical = canSeeClinical(session);
  if (!clinical && !canPerform(session, "PATIENTS", need)) throw new Error("Acceso denegado.");
  const actor: DocumentActor = { userId: session.userId, role: session.role, clinical };
  return { session, actor };
}

/** El PIN clínico se pide solo cuando el documento es clínico. */
export async function unlockIfClinical(session: Awaited<ReturnType<typeof requireClinicSession>>, clinical: boolean) {
  if (clinical) await requireClinicalUnlock(session);
}

export function documentFail(error: unknown, fallback: string) {
  if (error instanceof DocumentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
  return clinicalError(error, fallback);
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
