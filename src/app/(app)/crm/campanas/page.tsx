import { Suspense } from "react";
import { redirect } from "next/navigation";
import { MassSendService } from "@/server/mass/MassSendService";
import { prisma } from "@/lib/prisma";
import { canRunCampaigns, hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { CampaignsService } from "@/server/campaigns/CampaignsService";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import CampanasHub from "@/presentation/crm/campanas/CampanasHub";

export const metadata = { title: "Campañas · CRM · Zensya" };

/** Campañas (D-154, D-178): correos con editor por bloques, publicaciones (eventos y promociones), plantillas y bajas. */
export default async function CampanasPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");

  const canManage = canRunCampaigns(session);
  const [campaigns, massStatus, clinic, emails, templates, flows] = await Promise.all([
    CampaignsService.list(session),
    canManage ? MassSendService.status(session) : null,
    prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true, logo: true, settings: { select: { googleReviewUrl: true, bookingEnabled: true, bookingKey: true } } } }),
    EmailCampaignsService.list(session),
    EmailCampaignsService.templates(session),
    canManage ? FlowsService.list(session) : [],
  ]);
  // Secuencias: flujos con al menos un correo (se arman en el lienzo de Automatizaciones).
  const sequences = flows
    .map((f) => ({ id: f.id, name: f.name, status: f.status, enrolled: f.enrolled, emails: f.graph.nodes.filter((n) => n.kind === "step" && n.step.type === "email").length }))
    .filter((f) => f.emails > 0);
  return (
    <Suspense>
      <CampanasHub
        emails={emails}
        templates={templates}
        campaigns={campaigns}
        massStatus={massStatus}
        canManage={canManage}
        sequences={sequences}
        ctx={{ clinicName: clinic?.name ?? "La clínica", logoUrl: clinic?.logo ?? null, reviewUrl: clinic?.settings?.googleReviewUrl ?? null, bookingUrl: clinic?.settings?.bookingEnabled && clinic.settings.bookingKey ? `/reservar/${clinic.settings.bookingKey}` : null }}
      />
    </Suspense>
  );
}
