/**
 * Utilidades comunes de las rutas que abren la ficha clinica: respuesta 423 cuando falta el PIN y registro
 * de ediciones sin inundar la tabla (el autoguardado escribe cada pocos segundos).
 */
import { NextResponse } from "next/server";
import { ClinicalConflictError, VisitClosedError } from "@/server/clinical/ClinicalVersions";
import { prisma } from "@/lib/prisma";
import { ClinicalLockedError } from "@/server/clinical/clinicalPin";
import { CareAccessError, ReservedNoteError } from "@/server/clinical/CareAccess";
import { ClinicChangedError } from "@/server/auth/requireSession";
import { ClinicalKeyError } from "@/server/security/fieldCrypto";
import { classifyUnexpected } from "@/server/monitoring/scrub";
import { currentRoute, reportErrorNow } from "@/server/monitoring/errorMonitor";
import { ClinicalAccessService, type ClinicalAccessEntry } from "@/server/clinical/ClinicalAccessService";

const EDIT_LOG_WINDOW_MS = 5 * 60 * 1000;

export async function clinicalError(error: unknown, fallback: string) {
  if (error instanceof ClinicalLockedError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 423 });
  }
  // No atiende a esta persona: la pantalla ofrece los motivos en vez de un error.
  if (error instanceof CareAccessError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code, patientId: error.patientId }, { status: error.status });
  }
  if (error instanceof ReservedNoteError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  if (error instanceof ClinicChangedError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  // PS09: falta la clave, es inválida o no coincide con los datos: 503 con el aviso para el equipo.
  if (error instanceof ClinicalKeyError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 503 });
  }
  // PA03: otra persona editó el registro desde la versión que tenía la pantalla.
  if (error instanceof ClinicalConflictError || error instanceof VisitClosedError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 409 });
  }
  const unexpected = classifyUnexpected(error);
  if (unexpected && !unexpected.report) return NextResponse.json({ ok: false, error: unexpected.message }, { status: unexpected.status });
  if (unexpected?.report) {
    await reportErrorNow(error, { source: "api", route: (await currentRoute()) ?? fallback, status: 500 });
    return NextResponse.json({ ok: false, error: `${fallback} Ya quedó registrado para revisarlo.` }, { status: 500 });
  }
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  const status = message === "No autorizado." ? 401 : lower.includes("no encontrada") ? 404 : lower.includes("conflicto") ? 409 : message === "Acceso denegado." ? 403 : 400;
  return NextResponse.json({ ok: false, error: message }, { status });
}

/** Anota una edicion solo si el mismo usuario no edito ese recurso en los ultimos minutos. */
export async function logEditThrottled(entry: Omit<ClinicalAccessEntry, "action">) {
  const recent = await prisma.clinicalAccessLog.findFirst({
    where: {
      userId: entry.userId,
      action: "EDIT",
      resource: entry.resource,
      resourceId: entry.resourceId ?? null,
      occurredAt: { gte: new Date(Date.now() - EDIT_LOG_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (!recent) await ClinicalAccessService.log({ ...entry, action: "EDIT" });
}
