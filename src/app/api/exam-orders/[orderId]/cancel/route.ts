import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession, logExamAccess } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ reason: z.string().trim().min(3, "Escribe el motivo.").max(300) });

/** GC04 · Anula una orden sin resultados (queda con el motivo). */
export async function POST(req: Request, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ orderId: params.orderId });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Escribe el motivo." }, { status: 400 });
    const order = await ExamOrdersService.cancel(session, { id: params.orderId, reason: body.data.reason });
    await logExamAccess(session, order.patientId, "EDIT", order.id, req);
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return examFail(error, "No se pudo anular la orden.");
  }
}
