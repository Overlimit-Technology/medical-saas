import { NextResponse } from "next/server";
import { ConsentError, ConsentRequestService } from "@/server/consents/ConsentRequestService";

export const dynamic = "force-dynamic";

/** PA04 · Página de firma (pública): sede, título y qué dato se pide para verificar. Sin datos del paciente. */
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  try {
    return NextResponse.json({ ok: true, ...(await ConsentRequestService.publicInfo(params.token)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof ConsentError ? error.status : 500;
    return NextResponse.json({ ok: false, error: error instanceof ConsentError ? error.message : "No se pudo abrir el enlace." }, { status });
  }
}
