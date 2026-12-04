import { newBlock, stylesSchema, type EmailBlock, type EmailDesign } from "./emailDesign";

/**
 * Biblioteca de diseños para empezar (D-180): bienvenida, recordatorio de control, promoción, evento,
 * reactivación, pedir reseña, novedades y seguimiento. Textos para clínicas en Chile; se editan libres.
 * Nunca piden ni muestran datos de salud.
 */

const b = <T extends EmailBlock["type"]>(type: T, patch: Partial<Extract<EmailBlock, { type: T }>>) => ({ ...newBlock(type), ...patch }) as EmailBlock;
const design = (blocks: EmailBlock[], styles: Partial<EmailDesign["styles"]> = {}): EmailDesign => ({ styles: stylesSchema.parse(styles), blocks });

export type LibraryItem = { key: string; name: string; category: string; subject: string; design: () => EmailDesign };

export const EMAIL_LIBRARY: LibraryItem[] = [
  {
    key: "bienvenida",
    name: "Bienvenida",
    category: "Bienvenida",
    subject: "{{nombre}}, te damos la bienvenida a {{clinica}}",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "¡Qué bueno tenerte aquí!", align: "center" }),
        b("text", { text: "Hola {{nombre}},\n\ngracias por escribirnos. En {{clinica}} te acompañamos en cada paso: agenda tu hora cuando quieras y resolvemos tus dudas por WhatsApp.", align: "center" }),
        b("button", { label: "Agendar mi hora", url: "https://" }),
        b("divider", {}),
        b("social", {}),
      ]),
  },
  {
    key: "control",
    name: "Recordatorio de control",
    category: "Seguimiento",
    subject: "{{nombre}}, ya es momento de tu control",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "Es hora de tu control" }),
        b("text", { text: "Hola {{nombre}},\n\nhan pasado unos meses desde tu última visita. Un control a tiempo ayuda a mantener los buenos resultados.\n\nReserva en un minuto:" }),
        b("button", { label: "Reservar control", url: "https://" }),
        b("text", { text: "¿Prefieres que te llamemos? Responde este correo y te contactamos.", align: "center" }),
      ]),
  },
  {
    key: "promocion",
    name: "Promoción",
    category: "Promociones",
    subject: "{{nombre}}, una promoción pensada para ti",
    design: () =>
      design(
        [
          b("logo", {}),
          b("image", { url: "", alt: "Promoción" }),
          b("heading", { text: "20% en tu primera evaluación", align: "center" }),
          b("text", { text: "Solo hasta fin de mes. Cupos limitados por día.", align: "center" }),
          b("button", { label: "Quiero mi hora", url: "https://" }),
          b("text", { text: "*Válido para nuevas reservas. No acumulable con otras promociones.*", align: "center" }),
        ],
        { buttonBg: "#0d1b2a", buttonText: "#ffffff" },
      ),
  },
  {
    key: "evento",
    name: "Invitación a evento",
    category: "Eventos",
    subject: "Te invitamos: charla abierta en {{clinica}}",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "Charla abierta y gratuita" }),
        b("columns", { left: "**Cuándo**\nJueves 12, 19:00 h", right: "**Dónde**\nSala principal de {{clinica}}" }),
        b("text", { text: "Hola {{nombre}}, queremos invitarte a una conversación cercana con nuestro equipo. Los cupos son limitados." }),
        b("button", { label: "Inscribirme", url: "https://" }),
      ]),
  },
  {
    key: "reactivacion",
    name: "Reactivación",
    category: "Reactivación",
    subject: "{{nombre}}, te echamos de menos",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "Hace tiempo que no te vemos", align: "center" }),
        b("text", { text: "Hola {{nombre}},\n\nnos encantaría saber cómo estás. Si quieres retomar, tenemos horas disponibles esta semana.", align: "center" }),
        b("button", { label: "Ver horas disponibles", url: "https://" }),
      ]),
  },
  {
    key: "resena",
    name: "Pedir reseña",
    category: "Reseñas",
    subject: "{{nombre}}, ¿nos cuentas cómo te fue?",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "Gracias por visitarnos", align: "center" }),
        b("text", { text: "Hola {{nombre}},\n\ntu opinión ayuda a otras personas a encontrarnos. Si tienes un minuto, cuéntanos cómo fue tu experiencia.", align: "center" }),
        b("review", { label: "Dejar mi reseña en Google" }),
      ]),
  },
  {
    key: "novedades",
    name: "Novedades del mes",
    category: "Novedades",
    subject: "Novedades de {{clinica}} este mes",
    design: () =>
      design([
        b("logo", {}),
        b("heading", { text: "Lo nuevo este mes" }),
        b("text", { text: "Hola {{nombre}}, te contamos en qué estamos:" }),
        b("columns", { left: "**Nuevo horario**\nAhora atendemos los sábados en la mañana.", right: "**Nuevo profesional**\nSe suma una kinesióloga a nuestro equipo." }),
        b("divider", {}),
        b("text", { text: "**Consejo del mes**\nPequeñas pausas activas durante el día hacen una gran diferencia." }),
        b("button", { label: "Agendar", url: "https://" }),
        b("social", {}),
      ]),
  },
  {
    key: "seguimiento",
    name: "Seguimiento después de la consulta",
    category: "Seguimiento",
    subject: "{{nombre}}, ¿cómo sigues?",
    design: () =>
      design([
        b("logo", {}),
        b("text", { text: "Hola {{nombre}},\n\nqueríamos saber cómo sigues después de tu visita. Si tienes cualquier duda, responde este correo o escríbenos por WhatsApp.\n\nUn abrazo,\nEl equipo de {{clinica}}" }),
        b("button", { label: "Escribir por WhatsApp", url: "https://wa.me/" }),
      ]),
  },
  {
    // Para piezas que ya vienen diseñadas (agencia o diseñador): la imagen es el correo; se le pone
    // un botón encima o zonas con enlace desde el bloque de imagen.
    key: "pieza-agencia",
    name: "Pieza de agencia (solo imagen)",
    category: "Imagen",
    subject: "{{nombre}}, tenemos algo para ti",
    design: () =>
      design(
        [
          b("image", { alt: "Promoción de la clínica", width: 100 }),
          b("text", { text: "¿No ves la imagen? [Agenda aquí](https://)", align: "center" }),
        ],
        { width: 640 },
      ),
  },
];

export const libraryItem = (key: string) => EMAIL_LIBRARY.find((t) => t.key === key) ?? null;
