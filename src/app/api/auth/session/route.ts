import { NextResponse } from "next/server";
import { currentSession, renewSession, type SessionState } from "@/server/auth/renewSession";

export const dynamic = "force-dynamic";

async function answer(state: Promise<SessionState | null>) {
  try {
    const item = await state;
    return item ? NextResponse.json({ ok: true, item }) : NextResponse.json({ ok: false, error: "Tu sesión se cerró." }, { status: 401 });
  } catch (error) {
    // No saber no es lo mismo que estar cerrada: la pantalla no echa a nadie por esto.
    console.error("[/api/auth/session]", error);
    return NextResponse.json({ ok: false, error: "No pudimos comprobar tu sesión." }, { status: 500 });
  }
}

/** ¿Sigue abierta la sesión? No la alarga: lo puede preguntar una pestaña que nadie está mirando. */
export const GET = () => answer(currentSession());

/** Alguien está usando la app: la alarga. */
export const POST = () => answer(renewSession());
