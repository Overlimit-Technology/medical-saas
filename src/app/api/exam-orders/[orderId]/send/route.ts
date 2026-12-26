import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession, logExamAccess } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ via: z.array(z.enum(["lab", "patient_email", "hand", "portal"])).min(1, "Elige cómo entregarla.").max(4) });

/** GC04 · Entrega la orden al paciente (en mano, correo o portal) o la envía al laboratorio por correo. */
export async function POST(req: Request, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ orderId: params.orderId });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Elige cómo entregarla." }, { status: 400 });
    const order = await ExamOrdersService.send(session, { id: params.orderId, via: body.data.via });
    await logExamAccess(session, order.patientId, "EDIT", order.id, req);
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return examFail(error, "No se pudo entregar la orden.");
  }
}
