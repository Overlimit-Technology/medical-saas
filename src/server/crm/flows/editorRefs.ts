import { prisma } from "@/lib/prisma";
import { EMAIL_LIBRARY } from "@/lib/crm/emailLibrary";
import type { SessionContext } from "@/server/auth/requireSession";

/** Etapas, formularios, personas y si hay envío de correo: lo que eligen los nodos del editor de flujos. */
export async function flowEditorRefs(session: SessionContext) {
  const [columns, forms, members, settings, flows, campaigns, templates, metaForms] = await Promise.all([
    prisma.leadColumn.findMany({
      where: { clinicId: session.clinicId },
      orderBy: [{ pipeline: { isDefault: "desc" } }, { pipeline: { createdAt: "asc" } }, { position: "asc" }],
      select: { id: true, name: true, pipeline: { select: { name: true } } },
    }),
    prisma.crmForm.findMany({ where: { clinicId: session.clinicId }, orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
    prisma.clinicMembership.findMany({
      where: { clinicId: session.clinicId, status: "ACTIVE", user: { status: "ACTIVE" } },
      select: { user: { select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } } },
    }),
    prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { massMessagingEnabled: true } }),
    prisma.crmFlow.findMany({ where: { clinicId: session.clinicId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.crmEmailCampaign.findMany({ where: { clinicId: session.clinicId }, orderBy: { updatedAt: "desc" }, take: 100, select: { id: true, name: true } }),
    prisma.crmEmailTemplate.findMany({ where: { clinicId: session.clinicId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    // 2.7: formularios de Lead Ads ya vistos en Ajustes del CRM (el id es el de Meta).
    prisma.metaLeadForm.findMany({ where: { clinicId: session.clinicId }, orderBy: { name: "asc" }, select: { formId: true, name: true } }),
  ]);
  return {
    refs: {
      columns: columns.map((c) => ({ id: c.id, label: `${c.pipeline?.name ?? "Proceso"} · ${c.name}` })),
      forms: forms.map((f) => ({ id: f.id, label: f.name })),
      members: members
        .map((m) => ({ id: m.user.id, label: m.user.profile ? `${m.user.profile.firstName} ${m.user.profile.lastName}`.trim() : m.user.email }))
        .sort((a, b) => a.label.localeCompare(b.label, "es")),
      flows: flows.map((f) => ({ id: f.id, label: f.name })),
      campaigns: campaigns.map((c) => ({ id: c.id, label: c.name })),
      metaForms: metaForms.map((f) => ({ id: f.formId, label: f.name || `Formulario ${f.formId}` })),
      designs: [...templates.map((t) => ({ id: `tpl:${t.id}`, label: `Plantilla · ${t.name}` })), ...EMAIL_LIBRARY.map((l) => ({ id: `lib:${l.key}`, label: `Biblioteca · ${l.name}` }))],
    },
    emailEnabled: Boolean(settings?.massMessagingEnabled),
  };
}
