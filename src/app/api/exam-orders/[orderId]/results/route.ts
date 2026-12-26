import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_RESULT_PDF_BYTES } from "@/lib/exams/examOrders";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession, logExamAccess } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const dataSchema = z.object({
  patientId: z.string().min(1).max(60),
  confirmPatient: z.boolean(),
  itemIds: z.array(z.string().max(60)).max(60).nullish(),
  values: z.array(z.record(z.string(), z.unknown())).max(80).nullish(),
  notes: z.string().max(2000).nullish(),
  outOfRange: z.boolean().optional(),
});

/** GC04 · Adjunta un resultado: formulario con `data` (JSON) y, si hay, `file` (PDF, hasta 15 MB). */
export async function POST(req: Request, props: { params: Promise<{ orderId: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ orderId: params.orderId });
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ ok: false, error: "Revisa el resultado." }, { status: 400 });
    const data = dataSchema.safeParse(JSON.parse(String(form.get("data") ?? "null")));
    if (!data.success) return NextResponse.json({ ok: false, error: "Revisa el resultado." }, { status: 400 });
    const file = form.get("file");
    let pdf: Buffer | null = null;
    if (file && typeof file !== "string" && file.size > 0) {
      if (file.size > MAX_RESULT_PDF_BYTES) return NextResponse.json({ ok: false, error: "El PDF pesa más de 15 MB." }, { status: 413 });
      pdf = Buffer.from(await file.arrayBuffer());
    }
    const order = await ExamOrdersService.addResult(session, { id: params.orderId, ...data.data, pdf });
    await logExamAccess(session, order.patientId, "EDIT", order.id, req);
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    if (error instanceof SyntaxError) return NextResponse.json({ ok: false, error: "Revisa el resultado." }, { status: 400 });
    return examFail(error, "No se pudo guardar el resultado.");
  }
}
