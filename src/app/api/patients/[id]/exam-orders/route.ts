import { NextResponse } from "next/server";
import { z } from "zod";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { examFail, examSession, logExamAccess } from "@/server/exams/examsHttp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GC04 · GET: órdenes de examen del paciente con sus resultados (con ?setup=1, además el catálogo y los laboratorios). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ patientId: params.id });
    const items = await ExamOrdersService.list(session.clinicId, params.id);
    const setup = new URL(req.url).searchParams.get("setup") ? await ExamOrdersService.setup(session.clinicId) : null;
    await logExamAccess(session, params.id, "VIEW", null, req);
    return NextResponse.json({ ok: true, items, setup }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return examFail(error, "No se pudieron cargar las órdenes de examen.");
  }
}

const schema = z.object({
  appointmentId: z.string().max(60).nullish(),
  labId: z.string().max(60).nullish(),
  indications: z.string().max(2000).nullish(),
  items: z
    .array(z.object({ catalogItemId: z.string().max(60).nullish(), name: z.string().trim().max(160).nullish(), code: z.string().trim().max(30).nullish() }))
    .min(1, "Elige al menos un examen.")
    .max(60),
});

/** GC04 · POST: crea la orden de examen y su PDF. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await examSession({ patientId: params.id });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: body.error.issues[0]?.message ?? "Revisa la orden." }, { status: 400 });
    const order = await ExamOrdersService.create(session, { ...body.data, patientId: params.id });
    await logExamAccess(session, params.id, "EDIT", order.id, req);
    return NextResponse.json({ ok: true, order }, { status: 201 });
  } catch (error) {
    return examFail(error, "No se pudo crear la orden.");
  }
}
