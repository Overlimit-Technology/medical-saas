import { NextResponse } from "next/server";
import { z } from "zod";
import { EventsService } from "@/server/events/EventsService";
import { eventErrorResponse, originOf } from "@/server/events/http";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  occurrenceAt: z.string().min(10).max(40),
  firstName: z.string().trim().min(2, "Escribe tu nombre.").max(60),
  lastName: z.string().trim().min(2, "Escribe tu apellido.").max(60),
  run: z.string().trim().min(7, "Escribe tu RUT.").max(14),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s-]{7,15}$/, "Ingresa un teléfono válido."),
  email: z.string().trim().email("Ingresa un correo válido.").max(120).optional().or(z.literal("")),
  consent: z.boolean().refine((value) => value === true, { message: "Debes aceptar el uso de tus datos para inscribirte." }),
  communications: z.boolean().optional(),
  waitlist: z.boolean().optional(),
  source: z.string().max(40).optional().nullable(),
  // Campo trampa para bots: las personas no lo ven ni lo llenan.
  website: z.string().max(0).optional(),
});

/** POST /api/public/events/:slug/register -> inscripción (o lista de espera si no quedan cupos y lo pide). */
export async function POST(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "book")) {
      return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
    }
    const body = await req.json().catch(() => null);
    if (body && typeof body === "object" && "website" in body && body.website) {
      return NextResponse.json({ ok: false, error: "No pudimos completar la inscripción." }, { status: 400 });
    }
    const input = bodySchema.parse(body);
    const result = await EventsService.register(params.slug, input, originOf(req));
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo completar la inscripción.");
  }
}
