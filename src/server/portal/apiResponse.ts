import { currentRoute, reportErrorNow } from "@/server/monitoring/errorMonitor";
import { NextResponse } from "next/server";
import { BookingError } from "@/server/booking/BookingService";
import { PortalError, resolvePortalClinic } from "./PortalAuthService";

/** Respuesta de error de las rutas del portal: mensajes propios para el paciente, genericos para lo demas. */
export async function portalErrorResponse(error: unknown, fallback: string) {
  if (error instanceof PortalError || error instanceof BookingError) {
    const status = /sesi[oó]n|no est[aá] disponible/i.test(error.message) ? 401 : 400;
    return NextResponse.json({ ok: false, error: error.message }, { status });
  }
  await reportErrorNow(error, { source: "api", route: (await currentRoute()) ?? fallback, status: 500 });
  return NextResponse.json({ ok: false, error: fallback }, { status: 500 });
}

export const tooMany = () =>
  NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });

export function invalid(message?: string) {
  return NextResponse.json({ ok: false, error: message ?? "Datos inválidos." }, { status: 400 });
}

export async function requirePortalClinic(slug: string) {
  const clinic = await resolvePortalClinic(slug);
  if (!clinic) throw new PortalError("El portal no está disponible.");
  return clinic;
}
