import Link from "next/link";
import WhatsAppCampaign from "@/presentation/crm/WhatsAppCampaign";
import CampaignShare from "@/presentation/crm/CampaignShare";
import { MassSendService } from "@/server/mass/MassSendService";
import { prisma } from "@/lib/prisma";
import CampaignEditor from "@/presentation/crm/CampaignEditor";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { CampaignsService } from "@/server/campaigns/CampaignsService";

export const metadata = { title: "Campañas · CRM · Zensya" };

export default async function CampanasPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) {
    redirect("/sin-acceso");
  }

  const canManage = session.role === "ADMIN" || session.isSuperAdmin;
  const [campaigns, massStatus, clinic] = await Promise.all([
    CampaignsService.list(session),
    canManage ? MassSendService.status(session) : null,
    prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true } }),
  ]);
  return (
    <section className="space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Campañas</h1>
          <p className="text-sm opacity-80">Revisa los resultados de tus eventos y promociones.</p>
        </div>
        <Link className="rounded-full border px-4 py-2 text-sm" href="/eventos">
          Eventos y promociones
        </Link>
      </header>
      {canManage && <CampaignEditor />}
      {campaigns.length === 0 && <p>No hay campañas en esta sede.</p>}
      <ul className="grid gap-4 lg:grid-cols-2">
        {campaigns.map((campaign) => (
          <li key={campaign.id} className="space-y-3 rounded-2xl border border-current/10 p-4">
            <div>
              <h2 className="font-semibold">{campaign.name}</h2>
              {campaign.archived && <p className="text-sm">Archivada</p>}
              {campaign.goal && <p className="text-sm">{campaign.goal}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt>Visitas</dt><dd>{campaign.stats.views}</dd></div>
              <div><dt>Inscripciones</dt><dd>{campaign.stats.registrations}</dd></div>
              <div><dt>Asistentes</dt><dd>{campaign.stats.attended}</dd></div>
              <div><dt>Correos enviados</dt><dd>{campaign.stats.emailsSent}</dd></div>
            </dl>
            {campaign.bySource.length > 0 && (
              <ul className="space-y-1 text-sm" aria-label="Resultados por canal">
                {campaign.bySource.map((source) => (
                  <li key={source.key}>{source.label} · {source.views} visitas · {source.registrations} inscripciones</li>
                ))}
              </ul>
            )}
            {campaign.can.manage && <CampaignEditor campaign={campaign} />}
            {!campaign.archived && massStatus?.canSend && <WhatsAppCampaign campaignId={campaign.id} />}
            {campaign.items.length > 0 && (
              <ul className="space-y-1 text-sm" aria-label="Eventos y promociones de la campaña">
                {campaign.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{item.title}</span>
                    {!campaign.archived && (item.kind === "event"
                      ? campaign.events.some((event) => event.id === item.id && event.status === "SCHEDULED")
                      : campaign.promotions.some((promotion) => promotion.id === item.id && !promotion.archived)) && (
                      <CampaignShare item={{ id: item.id, title: item.title, kind: item.kind, slug: item.slug }}
                        massStatus={massStatus} clinicName={clinic?.name ?? "La clínica"} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
