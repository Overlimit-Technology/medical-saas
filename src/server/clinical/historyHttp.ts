import { NextResponse } from "next/server";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalHistoryError } from "@/server/clinical/ClinicalHistoryService";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";

/** PA03 · Errores de las rutas de historial, anexos y adjuntos. */
export function historyFail(error: unknown, fallback: string) {
  if (error instanceof ClinicalHistoryError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: error.status });
  return clinicalError(error, fallback);
}
