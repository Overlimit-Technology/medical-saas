import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { ResourceError } from "@/server/resources/ResourceService";

/** PA11 · Respuesta de error de las rutas de recursos. */
export const resourceFail = (error: unknown, fallback: string) =>
  error instanceof ResourceError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);
