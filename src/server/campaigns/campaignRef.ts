import { prisma } from "@/lib/prisma";

/** La campaña elegida en un evento o promoción, si es de la sede (null = sin campaña). */
export async function campaignIdFor(clinicId: string, campaignId: string | null | undefined): Promise<string | null> {
  if (!campaignId) return null;
  const campaign = await prisma.clinicCampaign.findFirst({ where: { id: campaignId, clinicId }, select: { id: true } });
  if (!campaign) throw new Error("La campaña elegida no es de esta sede.");
  return campaign.id;
}

/** Campañas activas para elegir en los formularios. */
export function activeCampaigns(clinicId: string) {
  return prisma.clinicCampaign.findMany({
    where: { clinicId, archived: false },
    select: { id: true, name: true },
    orderBy: { createdAt: "desc" },
  });
}
