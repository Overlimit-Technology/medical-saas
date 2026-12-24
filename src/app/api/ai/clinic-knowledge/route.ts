import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { assertClinicWritable, requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { clinicKnowledge, WebsiteKnowledgeError, WebsiteKnowledgeService } from "@/server/ai/clinicKnowledge";
import { aiConnected } from "@/server/ai";
import { isAiRateLimited } from "@/server/ai/rateLimit";

export const dynamic = "force-dynamic";

/** GET → lo que la IA sabe de la sede (lo mismo que recibe al sugerir respuestas) y el estado del sitio web leído. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const [context, website] = await Promise.all([clinicKnowledge(session.clinicId), WebsiteKnowledgeService.status(session.clinicId)]);
    return NextResponse.json({ ok: true, context, website, ready: aiConnected() });
  } catch (error) {
    return apiError(error, "No se pudo cargar lo que sabe la IA.");
  }
}

/** POST → lee de nuevo el sitio web de la sede (portada y hasta 4 páginas útiles). Solo Administración. */
export async function POST() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    await assertClinicWritable(session.clinicId);
    if (await isAiRateLimited(session.userId)) return NextResponse.json({ ok: false, error: "Demasiadas solicitudes. Espera un minuto." }, { status: 429 });
    const result = await WebsiteKnowledgeService.refresh(session.clinicId, session.userId);
    return NextResponse.json({ ok: true, ...result, website: await WebsiteKnowledgeService.status(session.clinicId) });
  } catch (error) {
    if (error instanceof WebsiteKnowledgeError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return apiError(error, "No se pudo leer el sitio web.");
  }
}

/** DELETE → la IA deja de usar el texto del sitio web. */
export async function DELETE() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    await assertClinicWritable(session.clinicId);
    await WebsiteKnowledgeService.clear(session.clinicId, session.userId);
    return NextResponse.json({ ok: true, website: await WebsiteKnowledgeService.status(session.clinicId) });
  } catch (error) {
    return apiError(error, "No se pudo quitar el texto del sitio.");
  }
}
