import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { canSeeClinical } from "@/lib/navigation";
import { PrescriptionService } from "@/server/prescriptions/PrescriptionService";

export const dynamic = "force-dynamic";

/** 4.1 · Vademécum: búsqueda por nombre comercial o principio activo (?q=) y fecha de actualización del catálogo. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canSeeClinical(session)) throw new Error("Acceso denegado.");
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
    if (q.trim().length < 2) return NextResponse.json({ ok: true, items: [], catalog: await PrescriptionService.catalogInfo() });
    return NextResponse.json({ ok: true, items: await PrescriptionService.search(q) });
  } catch (error) {
    return apiError(error, "No se pudo buscar en el vademécum.");
  }
}
