import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { WaitlistError, WaitlistService } from "@/server/waitlist/WaitlistService";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z.object({ action: z.enum(["accept", "decline"]) });

/** PA16 · El paciente toma o rechaza la hora ofrecida desde la lista de espera (sin sesión: el enlace basta). */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "selfService")) return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  try {
    if (parsed.data.action === "decline") {
      await WaitlistService.decline(params.token);
      return NextResponse.json({ ok: true, state: "declined" });
    }
    const r = await WaitlistService.accept(params.token, { ip: clientIp(req), userAgent: req.headers.get("user-agent") });
    return NextResponse.json({ ok: true, state: "accepted", startAt: r.startAt });
  } catch (error) {
    if (error instanceof WaitlistError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[lista-espera] error", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/public/waitlist/offers/[token]", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo guardar tu respuesta. Inténtalo de nuevo." }, { status: 500 });
  }
}
