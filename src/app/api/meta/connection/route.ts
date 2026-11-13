import { NextResponse } from "next/server";
import { checkEncryptionKey } from "@/lib/secretBox";
import { getMetaEnvStatus, getPublicEmbeddedSignupConfig, isSignupTestMode } from "@/server/chat-meta/metaEnv";
import { listClinicConnections, toPublicConnection } from "@/server/chat-meta/metaConnections";
import { errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Estado y diagnostico de la conexion de Meta de la sede actual. Solo ADMIN. Sin tokens.
export async function GET(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: false });
    const env = getMetaEnvStatus();
    const rows = await listClinicConnections(session.clinicId);
    const key = checkEncryptionKey();

    return NextResponse.json({
      ok: true,
      configured: env.configured,
      // Solo nombres de variables y su proposito; nunca valores.
      missing: env.missing,
      problems: env.problems,
      keyProblem: key.ok ? null : key.message,
      embeddedSignup: getPublicEmbeddedSignupConfig(),
      // Solo fuera de produccion y con el Graph falso: la interfaz ofrece simular el flujo de Meta.
      testMode: isSignupTestMode(),
      connections: rows.map(toPublicConnection),
    });
  } catch (error) {
    return errorResponse(error, "No se pudo cargar el estado de la conexion con Meta.");
  }
}
