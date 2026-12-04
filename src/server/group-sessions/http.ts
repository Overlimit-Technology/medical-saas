import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { GroupSessionError } from "@/server/group-sessions/GroupSessionService";

/** PA17 · Respuesta de error de las rutas de sesiones grupales. */
export const groupFail = (error: unknown, fallback: string) =>
  error instanceof GroupSessionError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);
