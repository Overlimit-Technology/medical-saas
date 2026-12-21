import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { isAiRateLimited } from "@/server/ai/rateLimit";
import { runBookingAssistant } from "@/server/ai/features/bookingAssistant";
import { assistantContext, composeAssistantReply } from "@/server/webchat/webChatAssistant";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(600) }))
    .min(1)
    .max(12),
});

/**
 * F-073 · Laboratorio del asistente: Administración conversa con el asistente como si fuera un paciente y ve
 * exactamente lo que respondería en el chat del sitio. No guarda mensajes ni escribe a nadie.
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    if (await isAiRateLimited(session.userId)) return NextResponse.json({ ok: false, error: "Demasiadas pruebas seguidas. Espera un minuto." }, { status: 429 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Escribe un mensaje." }, { status: 400 });
    const ctx = await assistantContext(session.clinicId);
    if (!ctx) return NextResponse.json({ ok: false, error: "La sede no está activa." }, { status: 400 });
    const result = await runBookingAssistant({ clinic: ctx.clinic, messages: parsed.data.messages, allowSlots: ctx.bookingUrl !== null });
    return NextResponse.json({
      ok: true,
      text: composeAssistantReply(result, ctx.bookingUrl),
      intent: result.intent,
      slots: result.slots.length,
      simulated: result.simulated === true,
      bookingOnline: ctx.bookingUrl !== null,
    });
  } catch (error) {
    if (error instanceof Error && /^(No pude|Escribe)/.test(error.message)) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return apiError(error, "El asistente no pudo responder.");
  }
}
