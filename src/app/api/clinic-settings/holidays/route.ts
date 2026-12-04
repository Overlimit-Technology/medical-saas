import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { HolidayError, HolidayService } from "@/server/holidays/HolidayService";
import { chileDateString } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fail = (error: unknown, fallback: string) =>
  error instanceof HolidayError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);

/** PA01 · GET ?year=AAAA → feriados del año (nacionales y de la región), cierres propios y citas en días cerrados. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const raw = new URL(req.url).searchParams.get("year");
    const year = raw ? Number(raw) : Number(chileDateString(new Date()).slice(0, 4));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ ok: false, error: "Año inválido." }, { status: 400 });
    const [view, conflicts] = await Promise.all([HolidayService.yearView(session.clinicId, year), HolidayService.upcomingConflicts(session.clinicId, chileDateString(new Date()))]);
    return NextResponse.json({ ok: true, year, ...view, conflicts, canEdit: session.role === "ADMIN" });
  } catch (error) {
    return fail(error, "No se pudieron cargar los feriados.");
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("region"), regionCode: z.string().max(8).nullable() }),
  z.object({ action: z.literal("close"), date: day, name: z.string().max(120).nullish() }),
  z.object({ action: z.literal("work"), date: day }),
  z.object({ action: z.literal("clear"), date: day }),
]);

/** PA01 · POST: región de la sede, cierre propio, trabajar un feriado o deshacer. Solo administración. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = postSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const d = parsed.data;
    if (d.action === "region") {
      await HolidayService.setRegion(session.clinicId, d.regionCode, session.userId);
      return NextResponse.json({ ok: true, affected: [] });
    }
    const affected =
      d.action === "clear"
        ? await HolidayService.clearDay(session.clinicId, d.date, session.userId)
        : await HolidayService.setDay(session.clinicId, { date: d.date, kind: d.action === "close" ? "CLOSED" : "OPEN", name: d.action === "close" ? d.name : null }, session.userId);
    return NextResponse.json({ ok: true, affected });
  } catch (error) {
    return fail(error, "No se pudo guardar.");
  }
}
