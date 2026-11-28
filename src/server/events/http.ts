import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { EventError } from "./EventsService";
import { EVENT_FREQUENCIES } from "@/lib/events/recurrence";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.");
const clock = z.string().regex(/^\d{2}:\d{2}$/, "Hora no válida.");

/** Lo que manda el formulario de evento (los mismos campos que el de Discord, más sala, cupos y responsable). */
export const eventInputSchema = z.object({
  location: z.enum(["CLINIC", "OTHER"]),
  boxId: z.string().max(60).nullable().optional(),
  locationText: z.string().trim().max(200).nullable().optional(),
  title: z.string().trim().min(1, "Escribe el tema del evento.").max(100),
  description: z.string().max(1000).optional().default(""),
  coverUrl: z.string().max(500).nullable().optional(),
  startDate: day,
  startTime: clock,
  endDate: day,
  endTime: clock,
  frequency: z.enum(EVENT_FREQUENCIES as [string, ...string[]]).transform((v) => v as (typeof EVENT_FREQUENCIES)[number]),
  hostId: z.string().max(60).nullable().optional(),
  capacity: z.number().int().min(1).max(10000).nullable().optional(),
  campaignId: z.string().max(60).nullable().optional(),
});

/** EventError -> 404/409 con su código; el resto, como cualquier error de la API. */
export function eventErrorResponse(error: unknown, fallback: string) {
  if (error instanceof EventError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code ? 409 : 400;
    return NextResponse.json({ ok: false, error: error.message, code: error.code ?? null }, { status });
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? "Datos no válidos." }, { status: 400 });
  }
  return apiError(error, fallback);
}

export function originOf(req: Request) {
  return new URL(req.url).origin;
}
