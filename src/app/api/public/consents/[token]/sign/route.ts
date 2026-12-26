import { NextResponse } from "next/server";
import { z } from "zod";
import { ConsentError, ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { clientIp } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  answer: z.string().trim().min(1).max(40),
  signerName: z.string().trim().min(3).max(120),
  relation: z.enum(["SELF", "PARENT", "GUARDIAN", "OTHER"]),
  signature: z.string().max(420_000),
  accept: z.literal(true),
});

/** PA04 · Firma el consentimiento con el enlace. Un enlace firmado, anulado o vencido responde 410. */
export async function POST(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  try {
    if (Number(req.headers.get("content-length") ?? 0) > 500_000) return NextResponse.json({ ok: false, error: "La firma es demasiado grande." }, { status: 413 });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Completa tu nombre, quién firma, la firma y la aceptación." }, { status: 400 });
    const result = await ConsentRequestService.sign(params.token, { ...body.data, ip: clientIp(req), userAgent: req.headers.get("user-agent") });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const status = error instanceof ConsentError ? error.status : 500;
    if (!(error instanceof ConsentError)) console.error("[firmar]", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: error instanceof ConsentError ? error.message : "No se pudo guardar la firma. Inténtalo de nuevo." }, { status });
  }
}
