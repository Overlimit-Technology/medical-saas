import { NextResponse } from "next/server";
import { z } from "zod";
import { PortalError, PortalLinkService } from "@/server/portal/PortalLinkService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

const schema = z.object({ action: z.enum(["confirmar", "cancelar"]) });

/** POST /api/portal/[token]/citas/[id] {action} -> el paciente confirma o cancela su propia cita. */
export async function POST(req: Request, { params }: { params: { token: string; id: string } }) {
  if (isPublicRateLimited(req, "book")) return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Acción inválida." }, { status: 400 });
  try {
    await PortalLinkService.changeAppointment(params.token, params.id, parsed.data.action);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    console.error("[portal]", error);
    return NextResponse.json({ ok: false, error: "No se pudo cambiar la cita. Llama a la clínica." }, { status: 500 });
  }
}
