import { NextResponse } from "next/server";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { WebChatService } from "@/server/webchat/WebChatService";
import { limited, noStore, publicFail, unavailable, visitorOf } from "@/server/webchat/publicWebChat";

export const dynamic = "force-dynamic";

function sessionExpired() {
  return NextResponse.json({ ok: false, code: "NO_SESSION", error: "Tu conversación anterior ya no está disponible. Escríbenos de nuevo." }, { status: 401, headers: noStore });
}

/** GET ?after=ISO -> mensajes del visitante y respuestas de la clínica (el visitante consulta cada pocos segundos). */
export async function GET(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) return limited();
    const { config, visitor } = await visitorOf(req, params.key);
    if (!config) return unavailable();
    if (!visitor) return sessionExpired();
    const afterRaw = new URL(req.url).searchParams.get("after");
    const after = afterRaw && !Number.isNaN(Date.parse(afterRaw)) ? new Date(afterRaw) : null;
    return NextResponse.json({ ok: true, messages: await WebChatService.visitorMessages(config.clinicId, visitor.id, after) }, { headers: noStore });
  } catch (error) {
    return publicFail(error);
  }
}

/** POST { text } -> mensaje del visitante; entra a la bandeja de Mensajes como canal «Sitio web». */
export async function POST(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "webchatSend")) return limited();
    const { config, visitor } = await visitorOf(req, params.key);
    if (!config) return unavailable();
    if (!visitor) return sessionExpired();
    const body = (await req.json().catch(() => ({}))) as { text?: unknown };
    const messages = await WebChatService.postVisitorMessage(config.clinicId, visitor, body.text);
    return NextResponse.json({ ok: true, messages }, { headers: noStore });
  } catch (error) {
    return publicFail(error);
  }
}
