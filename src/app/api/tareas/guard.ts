import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";

/** Sesión con permiso de Tareas (TAREAS o administrador). */
export async function taskSession() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], "TAREAS");
  return session;
}

const NOT_FOUND = new Set(["Tarea no encontrada.", "Subtarea no encontrada.", "Plantilla no encontrada."]);

export function fail(error: unknown, fallback: string) {
  if (error instanceof Error && NOT_FOUND.has(error.message)) return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
  return apiError(error, fallback);
}

export const invalid = (error: ZodError) => NextResponse.json({ ok: false, error: error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
