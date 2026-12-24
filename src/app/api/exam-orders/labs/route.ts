import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ id: z.string().max(60).nullish(), name: z.string().trim().min(1, "Escribe el nombre del laboratorio.").max(120), email: z.string().trim().max(200).nullish(), phone: z.string().trim().max(40).nullish(), active: z.boolean().optional() });

/** GC04 · Agrega o edita un laboratorio de la sede (a su correo se envían las órdenes). */
export async function POST(req: Request) {
  try {
    const session = await examSession("catalog");
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Revisa el laboratorio." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await ExamOrdersService.saveLab(session, body.data) });
  } catch (error) {
    return examFail(error, "No se pudo guardar el laboratorio.");
  }
}
