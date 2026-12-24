import { prisma } from "@/lib/prisma";
import { describeWeek, weekOf } from "@/lib/clinic/hours";

/** El horario de la sede en palabras: «lunes a viernes de 09:00 a 19:00 y sábado de 09:00 a 13:00». */
export async function clinicHoursText(clinicId: string): Promise<string> {
  return describeWeek(weekOf(await prisma.clinic.findUnique({ where: { id: clinicId }, select: { openingTime: true, closingTime: true, weeklyHours: true } })));
}
