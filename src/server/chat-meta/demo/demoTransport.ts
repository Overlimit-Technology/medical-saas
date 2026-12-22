import { randomBytes } from "node:crypto";
import { InboxError, type MessagingTransport } from "../transport";
import { CHANNEL_LABELS } from "@/domain/messaging/inboxRules";
import { countVariables, toPublicTemplate, type PublicTemplate } from "../metaTemplates";
import { createDemoTemplate, getDemoConnections, listDemoTemplates, type DemoTemplateDoc } from "./demoData";

// Meta simulado del modo prototipo: acepta los envios si el canal esta "conectado" en el almacen de
// ejemplo, devuelve ids falsos y los estados avanzan solos (ver demoStatusAt). Nunca llama a Meta.

function fakeId(prefix: string) {
  return `demo.${prefix}.${randomBytes(6).toString("hex")}`;
}

function toPublic(doc: DemoTemplateDoc): PublicTemplate {
  return toPublicTemplate({
    id: `demo_${doc.name}_${doc.language}`,
    name: doc.name,
    status: doc.status,
    category: doc.category,
    language: doc.language,
    rejected_reason: doc.rejectedReason ?? undefined,
    components: [{ type: "BODY", text: doc.body }],
  });
}

export const demoTransport: MessagingTransport = {
  kind: "demo",

  async resolveSender(clinicId, channel) {
    const connections = await getDemoConnections(clinicId);
    const row = connections.find((item) => item.channel === channel);
    if (!row || row.state !== "CONNECTED") {
      throw new InboxError(
        `${CHANNEL_LABELS[channel]} no está conectado en el prototipo. Cámbialo en Configuración › Conectar WhatsApp e Instagram.`,
        409,
        "NOT_CONNECTED"
      );
    }
    return { channel, phoneNumberId: channel === "WHATSAPP" ? "demo-phone" : null, token: "demo", connection: null };
  },

  async sendText() {
    return fakeId("msg");
  },

  async sendTemplate() {
    return fakeId("tpl");
  },

  async sendMedia(_ctx, _to, file) {
    return { externalMessageId: fakeId(file.kind), mediaId: null };
  },

  async listTemplates(clinicId) {
    const rows = await listDemoTemplates(clinicId);
    return rows.map(toPublic);
  },

  async resolveApprovedTemplate(clinicId, _ctx, name, language) {
    const rows = await listDemoTemplates(clinicId);
    const found = rows.find((row) => row.name === name && row.language === language);
    if (!found) throw new InboxError("La plantilla no existe en la cuenta de ejemplo.", 404, "TEMPLATE_NOT_FOUND");
    const template = toPublic(found);
    if (template.status !== "APPROVED") {
      throw new InboxError(`La plantilla está "${template.statusLabel.toLowerCase()}": solo se pueden enviar plantillas aprobadas.`, 409, "TEMPLATE_NOT_APPROVED");
    }
    return template;
  },

  async createTemplate(clinicId, _userId, input) {
    countVariables(input.body);
    const result = await createDemoTemplate(clinicId, {
      name: input.name,
      category: input.category,
      language: input.language,
      body: input.body,
      examples: input.examples,
    });
    if (result.duplicate) throw new InboxError("Ya existe una plantilla con ese nombre en ese idioma. Cambia el nombre.", 400, "DUPLICATE");
    return { id: `demo_${input.name}_${input.language}`, status: "PENDING", category: input.category };
  },
};
