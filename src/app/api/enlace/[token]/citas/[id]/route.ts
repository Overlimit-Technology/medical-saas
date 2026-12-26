import { NextResponse } from "next/server";
import { z } from "zod";
import { PortalError, PortalLinkService } from "@/server/portal/PortalLinkService";
import { SelfServiceError } from "@/server/appointments/SelfService";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirmar") }),
  z.object({ action: z.literal("cancelar") }),
  // PA15: cambiar a otra hora libre.
  z.object({ action: z.literal("reagendar"), newStartAt: z.string().datetime(), doctorId: z.string().min(1).max(64).nullish() }),
]);

/** POST /api/enlace/[token]/citas/[id] {action} -> el paciente confirma, cancela o cambia la hora de su propia cita. */
export async function POST(req: Request, props: { params: Promise<{ token: string; id: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "selfService")) return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Acción inválida." }, { status: 400 });
  try {
    const input = parsed.data;
    const result = await PortalLinkService.changeAppointment(
      params.token,
      params.id,
      input.action,
      input.action === "reagendar" ? { newStartAt: input.newStartAt, doctorId: input.doctorId ?? null } : {},
      { ip: clientIp(req), userAgent: req.headers.get("user-agent"), origin: new URL(req.url).origin },
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof SelfServiceError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    console.error("[portal]", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/enlace/[token]/citas/[id]", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo cambiar la cita. Llama a la clínica." }, { status: 500 });
  }
}
