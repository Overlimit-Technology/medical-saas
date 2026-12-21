import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, requireMetaAdmin, requireMetaChat } from "@/server/chat-meta/metaApi";
import { WebChatError, WebChatService } from "@/server/webchat/WebChatService";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  enabled: z.boolean().optional(),
  title: z.string().max(200).optional(),
  greeting: z.string().max(1000).optional(),
  color: z.string().max(20).optional(),
  allowedOrigins: z.array(z.string().max(200)).max(30).optional(),
  aiAssistant: z.boolean().optional(),
});

function fail(error: unknown, fallback: string) {
  if (error instanceof WebChatError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return errorResponse(error, fallback);
}

/** GET -> configuración del chat del sitio de la sede (quien atiende la bandeja la puede ver). */
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    return NextResponse.json({ ok: true, settings: await WebChatService.getSettings(session.clinicId) });
  } catch (error) {
    return fail(error, "No se pudo cargar el chat del sitio.");
  }
}

/** PUT -> cambia la configuración (solo Administrador). */
export async function PUT(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const parsed = updateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los datos del chat." }, { status: 400 });
    const settings = await WebChatService.updateSettings(session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, settings });
  } catch (error) {
    return fail(error, "No se pudo guardar el chat del sitio.");
  }
}

/** POST { action: "rotate" } -> nueva clave; el código anterior del sitio deja de funcionar (solo Administrador). */
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const body = (await req.json().catch(() => ({}))) as { action?: unknown };
    if (body.action !== "rotate") return NextResponse.json({ ok: false, error: "Acción no válida." }, { status: 400 });
    return NextResponse.json({ ok: true, settings: await WebChatService.regenerateKey(session.clinicId, session.userId) });
  } catch (error) {
    return fail(error, "No se pudo cambiar la clave.");
  }
}
