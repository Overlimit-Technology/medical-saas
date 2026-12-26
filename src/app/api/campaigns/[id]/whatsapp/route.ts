import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { errorResponse, requireMetaCampaigns } from "@/server/chat-meta/metaApi";
import { getTransport, InboxError } from "@/server/chat-meta/transport";
import { sendTemplateSchema } from "@/server/chat-meta/metaTemplates";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
type AdminSession = Awaited<ReturnType<typeof requireMetaCampaigns>>;

const sendSchema = sendTemplateSchema.pick({ templateName: true, language: true, params: true }).extend({
  recipients: z.array(z.string().min(1).max(64)).min(1).max(10),
});

const digits = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "");

async function checkCampaign(session: AdminSession, id: string) {
  const [campaign, settings] = await Promise.all([
    prisma.clinicCampaign.findFirst({ where: { id, clinicId: session.clinicId, archived: false }, select: { id: true } }),
    prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { massMessagingEnabled: true } }),
  ]);
  if (!campaign) throw new InboxError("No encontramos una campaña activa.", 404, "NOT_FOUND");
  if (!settings?.massMessagingEnabled || isCrmDemoMode()) {
    throw new InboxError("Se requiere WhatsApp conectado y los envíos masivos habilitados.", 409, "UNAVAILABLE");
  }
}

async function eligibleRecipients({ clinicId, userId }: AdminSession) {
  const { items } = await MetaChatService.listConversations(clinicId, userId);
  const conversations = items.filter((item) => item.channel === "WHATSAPP" && item.patientId);
  const patients = await prisma.patient.findMany({
    where: { clinicId, id: { in: conversations.flatMap((item) => item.patientId ? [item.patientId] : []) }, communicationsConsent: true, isActive: true },
    select: { id: true, phone: true, firstName: true, lastName: true },
  });
  const byId = new Map(patients.map((patient) => [patient.id, patient]));
  const seen = new Set<string>();
  return conversations.flatMap((item) => {
    const patient = item.patientId ? byId.get(item.patientId) : undefined;
    const phone = digits(patient?.phone);
    if (!patient || !phone || phone !== digits(item.contact.externalUserId) || seen.has(phone)) return [];
    seen.add(phone);
    return [{ id: item.id, patientId: patient.id, phone, name: `${patient.firstName} ${patient.lastName}`.trim() }];
  });
}

export async function GET(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaCampaigns(req, { mutating: false });
    await checkCampaign(session, params.id);
    const transport = await getTransport();
    const [audience, list] = await Promise.all([eligibleRecipients(session), transport.listTemplates(session.clinicId)]);
    const templates = list.filter((item) => item.status === "APPROVED" && item.category === "MARKETING");
    return NextResponse.json({ ok: true, recipients: audience.map(({ id, name }) => ({ id, name })), templates });
  } catch (error) {
    return errorResponse(error, "No se pudo preparar WhatsApp.");
  }
}

export async function POST(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaCampaigns(req, { mutating: true });
    await checkCampaign(session, params.id);
    const parsed = sendSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Selecciona una plantilla y hasta 10 destinatarios." }, { status: 400 });
    const { recipients, ...template } = parsed.data;
    const audience = await eligibleRecipients(session);
    const byId = new Map(audience.map((item) => [item.id, item]));
    const results: { id: string; sent: boolean }[] = [];
    for (const id of Array.from(new Set(recipients))) {
      const target = byId.get(id);
      let sent = false;
      try {
        if (target) {
          const patient = await prisma.patient.findFirst({
            where: { id: target.patientId, clinicId: session.clinicId, isActive: true, communicationsConsent: true },
            select: { phone: true },
          });
          if (patient && digits(patient.phone) === target.phone) {
            const clientMessageId = createHash("sha256").update(`campaign:${session.clinicId}:${params.id}:${target.id}`).digest("hex");
            const message = await MetaChatService.sendTemplate({
              ...template, clinicId: session.clinicId, userId: session.userId, conversationId: target.id, clientMessageId, marketingOnly: true,
            });
            sent = message.status === "SENT" || message.status === "DELIVERED" || message.status === "READ";
          }
        }
      } catch {
        // El resultado es por destinatario. No se devuelve el teléfono ni el error del proveedor.
      }
      results.push({ id, sent });
    }
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    return errorResponse(error, "No se pudo completar la difusión de WhatsApp.");
  }
}
