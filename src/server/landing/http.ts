import { NextResponse } from "next/server";
import { z } from "zod";
import { LandingError } from "@/lib/landing/landingBlocks";
import { apiError } from "@/server/http/apiError";

/** LandingError → 400 (o 404) con su mensaje (para mostrar en el editor); el resto como cualquier error de la API. */
export function landingFail(error: unknown, fallback: string) {
  if (error instanceof LandingError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? "Datos no válidos." }, { status: 400 });
  return apiError(error, fallback);
}
