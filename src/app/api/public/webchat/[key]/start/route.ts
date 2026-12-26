import { NextResponse } from "next/server";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { WebChatService } from "@/server/webchat/WebChatService";
import { limited, noStore, publicFail, unavailable } from "@/server/webchat/publicWebChat";
import { parseVisitorStart } from "@/lib/webchat/webChatRules";

export const dynamic = "force-dynamic";

/** POST { name, email?, phone?, consent: true } -> abre el chat y entrega el token del visitante. */
export async function POST(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "webchatStart")) return limited();
    const config = await WebChatService.publicConfig(params.key);
    if (!config) return unavailable();
    const parsed = parseVisitorStart(await req.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400, headers: noStore });
    const ip = clientIp(req);
    const { token, visitor } = await WebChatService.startVisitor(config.clinicId, parsed.value, ip === "unknown" ? null : ip);
    return NextResponse.json({ ok: true, token, name: visitor.displayName }, { headers: noStore });
  } catch (error) {
    return publicFail(error);
  }
}
