import { NextResponse } from "next/server";
import { EventsService } from "@/server/events/EventsService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

const icsDate = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** GET /api/public/events/:slug/ics?at=<inicio ISO> -> archivo .ics para agregar esa fecha al calendario. */
export async function GET(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "read")) return new NextResponse("Demasiadas consultas.", { status: 429 });
  try {
    const at = new URL(req.url).searchParams.get("at") ?? "";
    const data = await EventsService.getPublic(params.slug);
    const date = data.occurrences.find((o) => o.startAt === at) ?? data.occurrences[0];
    if (!date) return new NextResponse("Este evento ya no tiene fechas disponibles.", { status: 404 });

    const link = `${new URL(req.url).origin}/e/${params.slug}`;
    const body = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Zensya//Eventos//ES",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${params.slug}-${icsDate(date.startAt)}@zensya`,
      `DTSTAMP:${icsDate(new Date().toISOString())}`,
      `DTSTART:${icsDate(date.startAt)}`,
      `DTEND:${icsDate(date.endAt)}`,
      `SUMMARY:${icsText(data.event.title)}`,
      `LOCATION:${icsText(data.event.locationLabel)}`,
      `DESCRIPTION:${icsText(`${data.event.description}\n\n${link}`.trim())}`,
      `URL:${link}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${params.slug}.ics"`,
      },
    });
  } catch {
    return new NextResponse("No encontramos este evento.", { status: 404 });
  }
}
