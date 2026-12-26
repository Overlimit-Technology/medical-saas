import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession, logExamAccess } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ note: z.string().max(2000).nullish() });

/** GC04 · El profesional marca el resultado como revisado (con una nota opcional, cifrada). */
export async function POST(req: Request, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ orderId: params.orderId });
    const body = schema.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa la nota." }, { status: 400 });
    const order = await ExamOrdersService.review(session, { id: params.orderId, note: body.data.note });
    await logExamAccess(session, order.patientId, "EDIT", order.id, req);
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return examFail(error, "No se pudo marcar como revisada.");
  }
}
