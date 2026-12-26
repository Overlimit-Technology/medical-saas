import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canRunCampaigns, hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";
import EmailEditor from "@/presentation/crm/campanas/email/EmailEditor";

export const metadata = { title: "Editor de correo · CRM · Zensya" };

/** Editor de una campaña de correo a pantalla completa (D-178). */
export default async function EmailEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const campaign = await EmailCampaignsService.get(session, params.id).catch(() => null);
  if (!campaign) notFound();
  const clinic = await prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true, logo: true, settings: { select: { googleReviewUrl: true } } } });
  // Solo administración edita; el resto ve la campaña sin cambios.
  const admin = canRunCampaigns(session);
  return (
    <EmailEditor
      campaign={campaign}
      readOnly={!admin}
      ctx={{ clinicName: clinic?.name ?? "La clínica", logoUrl: clinic?.logo ?? null, reviewUrl: clinic?.settings?.googleReviewUrl ?? null }}
    />
  );
}
