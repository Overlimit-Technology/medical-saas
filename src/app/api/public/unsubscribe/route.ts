import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readUnsubscribeToken } from "@/server/mass/unsubscribe";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

/** GET (desde el encabezado List-Unsubscribe) -> lleva a la página de baja. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  return NextResponse.redirect(new URL(`/baja/${encodeURIComponent(token)}`, req.url));
}

/**
 * POST -> da de baja: el paciente deja de aceptar comunicaciones de la sede. Sirve para el botón de
 * la página de baja y para la baja en un clic de los clientes de correo (List-Unsubscribe-Post).
 */
export async function POST(req: Request) {
  if (isPublicRateLimited(req, "read")) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera un momento." }, { status: 429 });
  }
  const fromQuery = new URL(req.url).searchParams.get("token");
  let token = fromQuery ?? "";
  if (!token) {
    const body = (await req.json().catch(() => null)) as { token?: string } | null;
    token = body?.token ?? "";
  }
  const patientId = token ? readUnsubscribeToken(token) : null;
  if (!patientId) return NextResponse.json({ ok: false, error: "El enlace de baja no es válido." }, { status: 400 });

  await prisma.patient.updateMany({
    where: { id: patientId },
    data: { communicationsConsent: false, communicationsConsentAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
