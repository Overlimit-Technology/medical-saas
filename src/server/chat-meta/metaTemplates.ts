// TODO(plantillas): estructura prevista para responder FUERA de la ventana de 24 h.
//
// Meta solo permite texto libre dentro de las 24 h siguientes al ultimo mensaje del contacto; despues
// hace falta una plantilla aprobada (WhatsApp Manager o POST /{WABA_ID}/message_templates, permiso
// whatsapp_business_management). Pendiente:
//  1. Listar plantillas aprobadas de la conexion: GET /{wabaId}/message_templates?status=APPROVED.
//  2. Enviar: POST /{phoneNumberId}/messages con type "template" (nombre, idioma, parametros).
//  3. Selector de plantilla en el compositor de la bandeja cuando la ventana esta cerrada.
//  4. Respetar el limite de destinatarios unicos por 24 h (250 al inicio; informe 05, seccion 5).
export type WhatsAppTemplateRef = {
  name: string;
  languageCode: string;
  bodyParameters?: string[];
};

export class TemplatesNotAvailableError extends Error {
  constructor() {
    super("Las plantillas de WhatsApp todavia no estan disponibles. Solo puedes responder dentro de las 24 horas.");
    this.name = "TemplatesNotAvailableError";
  }
}

export async function sendWhatsAppTemplate(input: {
  connectionId: string;
  to: string;
  template: WhatsAppTemplateRef;
}): Promise<never> {
  void input;
  throw new TemplatesNotAvailableError();
}
