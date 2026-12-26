import { prisma } from "@/lib/prisma";
import type { PublicDoctor } from "@/server/booking/BookingService";
import { depositOptions } from "@/server/payments/DepositService";

/** Un motivo que la persona puede elegir al reservar por internet. */
export type BookingReason = { id: string; name: string; /** Quién lo hace. null = cualquiera. */ area: string | null; /** Cuánto se paga al reservar. */ deposit: number | null };
export type BookingReasons = { holdMinutes: number; items: BookingReason[] };

/**
 * «¿A qué vienes?» de la reserva por internet: los tratamientos que la clínica asignó a una atención y los que piden
 * abono. Los demás no se publican: son nombres internos que la clínica no eligió mostrar.
 */
export async function bookingReasons(clinicId: string, doctors: PublicDoctor[]): Promise<BookingReasons> {
  const areas = new Set(doctors.map((d) => d.area.key));
  const [rows, deposits] = await Promise.all([
    prisma.treatment.findMany({ where: { clinicId, isActive: true }, select: { id: true, name: true, area: true }, orderBy: { name: "asc" }, take: 300 }),
    depositOptions(clinicId).catch(() => null),
  ]);
  const deposit = new Map((deposits?.treatments ?? []).map((t) => [t.id, t.deposit]));
  return {
    holdMinutes: deposits?.holdMinutes ?? 0,
    items: rows
      .map((t) => ({ id: t.id, name: t.name, area: t.area && areas.has(t.area) ? t.area : null, deposit: deposit.get(t.id) ?? null }))
      .filter((t) => t.area || t.deposit),
  };
}
