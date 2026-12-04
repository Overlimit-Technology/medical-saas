import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { apiError } from "@/server/http/apiError";
import { AutomationError } from "@/server/automations/AppointmentAutomationService";

/** OP01 · Respuesta de error de las rutas de automatizaciones (la validación muestra su mensaje). */
export const automationFail = (error: unknown, fallback: string) => {
  if (error instanceof AutomationError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
  return apiError(error, fallback);
};
