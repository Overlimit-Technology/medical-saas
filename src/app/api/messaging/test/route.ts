import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { toE164 } from "@/lib/phone";
import { AuditService } from "@/server/audit/AuditService";
import { MessagingService } from "@/server/messaging/MessagingService";
import { catalogByKey } from "@/server/messaging/catalog";

export const dynamic = "force-dynamic";

const schema = z.object({
  channel: z.enum(["whatsapp", "email"]),
  phone: z.string().max(30).optional(),
  email: z.string().email().max(200).optional(),
});

const TEST_LIMIT_PER_HOUR = 10;

/** PS12 · Envío de prueba del recordatorio a tu propio número o correo (datos de ejemplo, nunca de un paciente). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa el número o el correo." }, { status: 400 });
    const { channel, phone, email } = parsed.data;
    if (channel === "whatsapp" && !toE164(phone)) {
      return NextResponse.json({ ok: false, error: "Escribe un celular válido, por ejemplo +56 9 1234 5678." }, { status: 400 });
    }
    if (channel === "email" && !email) return NextResponse.json({ ok: false, error: "Escribe tu correo." }, { status: 400 });

    const recent = await prisma.outboundMessage.count({ where: { clinicId: session.clinicId, purpose: "prueba", createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= TEST_LIMIT_PER_HOUR) {
      return NextResponse.json({ ok: false, error: "Ya hiciste varias pruebas esta hora. Espera un rato e inténtalo de nuevo." }, { status: 429 });
    }

    const result = await MessagingService.send({
      clinicId: session.clinicId,
      channel,
      template: "recordatorio_cita",
      variables: catalogByKey("recordatorio_cita")!.example,
      purpose: "prueba",
      createdByUserId: session.userId,
      testAddress: channel === "email" ? { email } : { phone },
    });
    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "test_sent", entityType: "outbound_message", entityId: result.id, summary: `Envío de prueba por ${channel === "email" ? "correo" : "WhatsApp"}: ${result.status}` },
      req,
    );
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return apiError(error, "No se pudo hacer el envío de prueba.");
  }
}
