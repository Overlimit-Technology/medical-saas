import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().max(60).nullish(), name: z.string().trim().min(1, "Escribe el nombre del examen.").max(120), code: z.string().trim().max(30).nullish(), category: z.string().trim().max(60).nullish(), active: z.boolean().optional() });

/** GC04 · Agrega o edita un examen del catálogo de la sede (personal clínico). */
export async function POST(req: Request) {
  try {
    const session = await examSession("catalog");
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Revisa el examen." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await ExamOrdersService.saveCatalogItem(session, body.data) });
  } catch (error) {
    return examFail(error, "No se pudo guardar el examen.");
  }
}
