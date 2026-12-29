import { NextResponse } from "next/server";
import { ClinicalKeyError } from "@/server/security/fieldCrypto";
import { classifyUnexpected } from "@/server/monitoring/scrub";
import { currentRoute, reportErrorNow } from "@/server/monitoring/errorMonitor";

/** Respuesta de error con el código correcto: 401 sin sesión, 403 sin permiso, 400 en lo demás. */
export async function apiError(error: unknown, fallback: string) {
  // PS09: problema con la clave de cifrado clínico (falta, inválida o no coincide).
  if (error instanceof ClinicalKeyError) {
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 503 });
  }
  // No atiende a esta persona: la pantalla ofrece los motivos en vez de un error.
  if (error instanceof Error && (error.name === "CareAccessError" || error.name === "ReservedNoteError")) {
    const e = error as Error & { status?: number; code?: string; patientId?: string };
    return NextResponse.json({ ok: false, error: e.message, code: e.code, patientId: e.patientId }, { status: e.status ?? 403 });
  }
  // PS12: errores del servicio de mensajería con su código (404 destinatario, 409 sin WhatsApp conectado…).
  if (error instanceof Error && (error.name === "MessagingError" || error.name === "MessagingSetupError")) {
    const status = (error as Error & { status?: number }).status ?? 400;
    return NextResponse.json({ ok: false, error: error.message }, { status });
  }
  // PS03: funcionalidad fuera del plan (403) o tope del plan alcanzado (409), con su código para la interfaz.
  if (error instanceof Error && error.name === "PlanLimitError") {
    const e = error as Error & { status?: number; code?: string };
    return NextResponse.json({ ok: false, error: e.message, code: e.code }, { status: e.status ?? 403 });
  }
  // 3.5: cuenta en solo lectura por suscripción impaga (423) y errores del cobro de la suscripción.
  // También la pantalla que quedó en otra sede (409).
  if (error instanceof Error && (error.name === "ClinicChangedError" || error.name === "SubscriptionLockedError" || error.name === "BillingError" || error.name === "FlowError")) {
    const e = error as Error & { status?: number; code?: string };
    return NextResponse.json({ ok: false, error: e.message, code: e.code }, { status: e.status ?? 400 });
  }
  if (error instanceof Error && error.name === "MetaGraphError") {
    return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
  }
  // P1 #9: un error del programa o de la base no se muestra tal cual (puede traer datos): 500 genérico y queda registrado.
  const unexpected = classifyUnexpected(error);
  if (unexpected && !unexpected.report) return NextResponse.json({ ok: false, error: unexpected.message }, { status: unexpected.status });
  if (unexpected?.report) {
    await reportErrorNow(error, { source: "api", route: (await currentRoute()) ?? fallback, status: 500 });
    return NextResponse.json({ ok: false, error: `${fallback} Ya quedó registrado para revisarlo.` }, { status: 500 });
  }
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // sin tildes, para comparar
  // QA sesión 10: si falta un servicio externo (p. ej. la base del chat), no mostrar el texto técnico.
  if (lower.includes("mongodb") || lower.includes("mongoserver") || lower.includes("econnrefused")) {
    await reportErrorNow(error, { source: "api", route: (await currentRoute()) ?? fallback, status: 503 });
    return NextResponse.json(
      { ok: false, error: "Esta sección no está disponible en este momento. Inténtalo más tarde o avísale al administrador." },
      { status: 503 }
    );
  }
  const status = lower.includes("no autorizado")
    ? 401
    : lower.includes("acceso denegado") || lower.includes("clinica no seleccionada") || lower.includes("cambiar tu contrasena") || lower.includes("segundo factor (2fa) para continuar")
      ? 403
      : 400;
  return NextResponse.json({ ok: false, error: status === 403 ? "No tienes acceso a esta información." : message }, { status });
}
