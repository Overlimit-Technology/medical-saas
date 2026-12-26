import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canRunCampaigns, hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { CaptureService } from "@/server/crm/CaptureService";
import Captacion from "@/presentation/crm/captacion/Captacion";

export const metadata = { title: "Formularios y enlaces · CRM · Zensya" };

/** Captación (fase 3, D-173 a D-175): formularios, enlaces con QR y botón para el sitio. */
export default async function CaptacionPage(props: { searchParams?: Promise<{ nuevo?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const canManage = canRunCampaigns(session);
  const [forms, links, columns, events, promotions, settings] = await Promise.all([
    CaptureService.listForms(session),
    CaptureService.listLinks(session),
    prisma.leadColumn.findMany({
      where: { clinicId: session.clinicId },
      orderBy: [{ pipeline: { isDefault: "desc" } }, { pipeline: { createdAt: "asc" } }, { position: "asc" }],
      select: { id: true, name: true, pipeline: { select: { name: true } } },
    }),
    prisma.clinicEvent.findMany({ where: { clinicId: session.clinicId, status: "SCHEDULED" }, orderBy: { startAt: "desc" }, take: 50, select: { id: true, title: true } }),
    prisma.clinicPromotion.findMany({ where: { clinicId: session.clinicId, archived: false }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, title: true } }),
    prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { bookingEnabled: true, bookingKey: true } }),
  ]);
  return (
    <Captacion
      forms={forms}
      links={links}
      columns={columns.map((c) => ({ id: c.id, label: `${c.pipeline?.name ?? "Embudo"} · ${c.name}` }))}
      events={events.map((e) => ({ id: e.id, label: e.title }))}
      promotions={promotions.map((p) => ({ id: p.id, label: p.title }))}
      bookingReady={Boolean(settings?.bookingEnabled && settings.bookingKey)}
      canManage={canManage}
      startOnceBooking={searchParams?.nuevo === "reserva-uso" && Boolean(settings?.bookingEnabled && settings.bookingKey)}
    />
  );
}
