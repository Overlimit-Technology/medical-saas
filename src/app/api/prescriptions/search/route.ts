import { NextResponse } from "next/server";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { rxFail, rxSession } from "@/server/prescriptions/http";

export const dynamic = "force-dynamic";

/** F-006 · GET ?q=: buscador de medicamentos (vademécum y los ya recetados en la sede, con posologías anteriores). */
export async function GET(req: Request) {
  try {
    const session = await rxSession("catalog");
    const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 60);
    return NextResponse.json({ ok: true, items: await PrescriptionsService.search(session, q) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return rxFail(error, "No se pudo buscar.");
  }
}
