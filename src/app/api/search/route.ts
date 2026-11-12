import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { globalSearch } from "@/server/search/SearchService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/search?q= -> pacientes, citas e interesados de la sede activa que la persona puede ver. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
    const data = await globalSearch(session, q);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudo buscar.");
  }
}
