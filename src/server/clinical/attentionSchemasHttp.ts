import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { AttentionSchemaHttpError } from "@/server/clinical/AttentionSchemasService";

/** XC13: los esquemas de campos de la sede los ajusta solo administración. */
export async function schemaAdminSession() {
  const session = await requireClinicSession();
  requireRole(session.role, ["ADMIN"]);
  return session;
}

export function schemaFail(error: unknown, fallback: string) {
  if (error instanceof AttentionSchemaHttpError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return apiError(error, fallback);
}
