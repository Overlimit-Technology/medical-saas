import { prisma } from "@/lib/prisma";
import { addDaysToDateString, chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { sendEmail } from "@/server/notifications/email";

/**
 * Resumen diario por correo (D-185): una vez al día, después de las 8:00 de Chile, cada persona activa
 * de las sedes que lo activaron recibe cuántas tareas tiene vencidas y para hoy, con el enlace a Tareas.
 * Solo cifras: los títulos de las tareas pueden nombrar pacientes y no salen por correo (Ley 20.584).
 */
export async function runDailyDigest(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now));
  if (hour < 8) return { clinics: 0, sent: 0 };
  const today = chileDateString(now);
  const origin = (() => {
    const url = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
    try {
      return url ? new URL(url).origin : "";
    } catch {
      return "";
    }
  })();
  const clinics = await prisma.clinicSettings.findMany({
    where: { crmDailyDigest: true, OR: [{ crmDigestSentOn: null }, { crmDigestSentOn: { not: today } }], clinic: { isActive: true } },
    select: { clinicId: true, clinic: { select: { name: true } } },
    take: 20,
  });
  const start = chileLocalToDate(today, "00:00");
  const end = chileLocalToDate(addDaysToDateString(today, 1), "00:00");
  let sent = 0;
  for (const c of clinics) {
    // Se marca primero: si algo falla a medias, no se repite el resumen en el mismo día.
    const claim = await prisma.clinicSettings.updateMany({ where: { clinicId: c.clinicId, OR: [{ crmDigestSentOn: null }, { crmDigestSentOn: { not: today } }] }, data: { crmDigestSentOn: today } });
    if (!claim.count) continue;
    const members = await prisma.clinicMembership.findMany({
      where: { clinicId: c.clinicId, status: "ACTIVE", user: { status: "ACTIVE" } },
      select: { user: { select: { id: true, email: true, profile: { select: { firstName: true } } } } },
    });
    for (const m of members) {
      const [overdue, dueToday] = await Promise.all([
        prisma.task.count({ where: { clinicId: c.clinicId, assignedToUserId: m.user.id, status: "OPEN", dueAt: { lt: start } } }),
        prisma.task.count({ where: { clinicId: c.clinicId, assignedToUserId: m.user.id, status: "OPEN", dueAt: { gte: start, lt: end } } }),
      ]);
      if ((!overdue && !dueToday) || !m.user.email) continue;
      const name = m.user.profile?.firstName ?? "";
      const link = `${origin}/tareas`;
      const lines = [overdue ? `${overdue} ${overdue === 1 ? "tarea vencida" : "tareas vencidas"}` : null, dueToday ? `${dueToday} para hoy` : null].filter(Boolean).join(" y ");
      const r = await sendEmail({
        origin,
        to: m.user.email,
        subject: `Tu día en ${c.clinic.name}: ${lines}`,
        html: `<p>Hola${name ? ` ${name}` : ""},</p><p>Hoy tienes <strong>${lines}</strong> en ${c.clinic.name}.</p><p><a href="${link}">Abrir mis tareas</a></p><p style="color:#6b7a89;font-size:12px">Resumen diario del CRM. Se puede apagar en CRM › Ajustes.</p>`,
        text: `Hola${name ? ` ${name}` : ""}, hoy tienes ${lines} en ${c.clinic.name}. Abrir mis tareas: ${link}`,
      }).catch(() => null);
      if (r?.ok) sent++;
    }
  }
  return { clinics: clinics.length, sent };
}
