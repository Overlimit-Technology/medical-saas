import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";

export const dynamic = "force-dynamic";

/**
 * Webhook de Resend (D-180): rebotes y reclamos de spam de las campañas de correo.
 * Firmado con Svix; el secreto va en RESEND_WEBHOOK_SECRET ("whsec_..."). Sin secreto, no hace nada.
 */
function verify(secret: string, id: string, timestamp: string, body: string, signatures: string) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ ok: false }, { status: 503 });
  const body = await req.text();
  const ok = verify(secret, req.headers.get("svix-id") ?? "", req.headers.get("svix-timestamp") ?? "", body, req.headers.get("svix-signature") ?? "");
  if (!ok) return NextResponse.json({ ok: false }, { status: 401 });
  const event = JSON.parse(body) as { type?: string; data?: { to?: string[] | string; bounce?: { message?: string } } };
  const to = Array.isArray(event.data?.to) ? event.data.to : event.data?.to ? [event.data.to] : [];
  const kind = event.type === "email.bounced" ? "bounce" : event.type === "email.complained" ? "complaint" : null;
  if (kind) for (const email of to) await EmailCampaignsService.providerEvent(kind, email, event.data?.bounce?.message);
  return NextResponse.json({ ok: true });
}
