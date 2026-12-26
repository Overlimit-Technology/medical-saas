import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { prisma } from "@/lib/prisma";
import { WaitlistError, WaitlistService } from "@/server/waitlist/WaitlistService";
import { BookingService } from "@/server/booking/BookingService";
import { chileDateString } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

const fail = (error: unknown, fallback: string) =>
  error instanceof WaitlistError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);

/** PA16 · DELETE /api/waitlist/[id] → sacar de la lista. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "edit");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    await WaitlistService.cancel(session.clinicId, params.id, session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo sacar de la lista de espera.");
  }
}

const offerSchema = z.object({ startAt: z.string().datetime(), doctorId: z.string().min(1).max(64), minutes: z.number().int().min(5).max(480).default(30) });

/** PA16 · POST /api/waitlist/[id] {startAt, doctorId} → recepción ofrece a mano una hora libre a esta persona. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "create");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const parsed = offerSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const entry = await prisma.waitlistEntry.findFirst({ where: { id: params.id, clinicId: session.clinicId, status: { in: ["ACTIVE", "OFFERED"] } }, select: { id: true } });
    if (!entry) return NextResponse.json({ ok: false, error: "No encontramos esa inscripción activa." }, { status: 404 });
    const startAt = new Date(parsed.data.startAt);
    const slot = { clinicId: session.clinicId, doctorId: parsed.data.doctorId, startAt, endAt: new Date(startAt.getTime() + parsed.data.minutes * 60_000) };
    if (!(await WaitlistService.slotStillFree(slot))) return NextResponse.json({ ok: false, error: "Esa hora no está libre." }, { status: 409 });
    const sent = await WaitlistService.offerSlot(slot, { manualEntryIds: [entry.id] });
    return NextResponse.json({ ok: true, sent });
  } catch (error) {
    return fail(error, "No se pudo enviar la oferta.");
  }
}

/** PA16 · GET /api/waitlist/[id]?date=YYYY-MM-DD → horas libres de ese día que calzan con la inscripción (para ofrecer a mano). */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const date = new URL(req.url).searchParams.get("date") ?? chileDateString(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ ok: false, error: "Fecha inválida." }, { status: 400 });
    const entry = await prisma.waitlistEntry.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { doctorId: true, area: true, timePreference: true } });
    if (!entry) return NextResponse.json({ ok: false, error: "No encontramos esa inscripción." }, { status: 404 });
    const clinic = await BookingService.clinicById(session.clinicId);
    const slots = await BookingService.computeSlots(prisma, clinic, { doctorId: entry.doctorId, area: entry.area, fromDate: date, days: 1 });
    // Respeta mañana/tarde de la inscripción (la tarde parte a las 13:00, igual que el calce automático).
    const fits = (time: string) => (entry.timePreference === "morning" ? time < "13:00" : entry.timePreference === "afternoon" ? time >= "13:00" : true);
    return NextResponse.json({ ok: true, slots: slots.filter((s) => fits(s.time)).slice(0, 80).map((s) => ({ doctorId: s.doctorId, time: s.time, startAt: s.startAt, minutes: Math.round((new Date(s.endAt).getTime() - new Date(s.startAt).getTime()) / 60_000) })) });
  } catch (error) {
    return fail(error, "No se pudieron cargar las horas.");
  }
}
