import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingError, BookingService } from "@/server/booking/BookingService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  doctorId: z.string().min(1).max(60).optional(),
  // Con «cualquier profesional»: qué atención necesita.
  area: z.string().min(1).max(80).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  days: z.coerce.number().int().min(1).max(14).optional(),
});

/** Horas disponibles. Se calculan en el servidor con la agenda real. */
export async function GET(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) {
      return NextResponse.json({ ok: false, error: "Demasiadas solicitudes." }, { status: 429 });
    }

    const url = new URL(req.url);
    const parsed = querySchema.safeParse({
      doctorId: url.searchParams.get("doctorId") ?? undefined,
      area: url.searchParams.get("area") || undefined,
      from: url.searchParams.get("from") ?? undefined,
      days: url.searchParams.get("days") ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "No entendimos la búsqueda. Vuelve a cargar la página." }, { status: 400 });
    }

    const clinic = await BookingService.resolveClinic(params.key);
    const slots = await BookingService.getSlots(clinic, {
      doctorId: parsed.data.doctorId,
      area: parsed.data.area,
      fromDate: parsed.data.from,
      days: parsed.data.days,
    });

    return NextResponse.json({ ok: true, slots });
  } catch (error) {
    if (error instanceof BookingError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    }
    await reportError(error, { source: "api", route: "/api/public/booking/[key]/slots", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudieron cargar las horas." }, { status: 500 });
  }
}
