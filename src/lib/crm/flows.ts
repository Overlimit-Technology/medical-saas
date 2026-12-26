import { z } from "zod";

/**
 * Flujos del CRM. Fase 3 (D-172) los creó en línea; D-177 los pasa a un lienzo tipo n8n: nodos con
 * posición, unidos por conexiones, con ramas («Condición» sí/no y «División A/B»). Lo usan el editor
 * (para dibujar y validar) y el motor del servidor (src/server/crm/flows/).
 * Los flujos solo tocan Interesados: nunca datos clínicos (Ley 20.584).
 */

export const TRIGGER_TYPES = ["lead_created", "form_submitted", "meta_lead", "stage_changed", "lead_idle", "tag_added", "message_received", "email_engaged"] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export const STEP_TYPES = ["wait", "task", "move", "tag", "untag", "assign", "priority", "note", "notify", "email", "enroll_flow", "exit_flow", "webhook"] as const;
export type StepType = (typeof STEP_TYPES)[number];

const id = z.string().trim().max(60);
const text = (max: number) => z.string().trim().max(max);

export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("lead_created"), channel: id.nullable().optional() }),
  z.object({ type: z.literal("form_submitted"), formId: id.nullable().optional() }),
  // 2.7: llega un lead de un formulario de Meta (Lead Ads). formId = el formulario de Meta; vacío = cualquiera.
  z.object({ type: z.literal("meta_lead"), formId: id.nullable().optional() }),
  z.object({ type: z.literal("stage_changed"), columnId: id.min(1, "Elige la etapa con la que empieza.") }),
  z.object({ type: z.literal("lead_idle"), days: z.number().int().min(1).max(90) }),
  z.object({ type: z.literal("tag_added"), tag: text(40).min(1, "Escribe la etiqueta con la que empieza.") }),
  z.object({ type: z.literal("message_received"), channel: id.nullable().optional() }),
  z.object({ type: z.literal("email_engaged"), event: z.enum(["opened", "clicked"]), campaignId: id.nullable().optional() }),
]);
export type FlowTrigger = z.infer<typeof triggerSchema>;

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const PRIORITY_LABEL: Record<(typeof PRIORITIES)[number], string> = { low: "Baja", medium: "Media", high: "Alta", urgent: "Urgente" };

export const stepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("wait"), amount: z.number().int().min(1).max(365), unit: z.enum(["hours", "days"]) }),
  z.object({
    type: z.literal("task"),
    title: text(160).min(1, "Escribe el título de la tarea."),
    taskType: z.enum(["CALL", "MESSAGE", "FOLLOW_UP", "OTHER"]),
    dueInDays: z.number().int().min(0).max(60),
    assignTo: id.nullable().optional(),
  }),
  z.object({ type: z.literal("move"), columnId: id.min(1, "Elige la etapa.") }),
  z.object({ type: z.literal("tag"), tag: text(40).min(1, "Escribe la etiqueta.") }),
  z.object({ type: z.literal("untag"), tag: text(40).min(1, "Escribe la etiqueta que se quita.") }),
  z.object({ type: z.literal("assign"), userId: id.min(1, "Elige a quién asignar.") }),
  z.object({ type: z.literal("priority"), priority: z.enum(PRIORITIES) }),
  z.object({ type: z.literal("note"), text: text(1000).min(1, "Escribe la nota.") }),
  z.object({ type: z.literal("notify"), message: text(300).min(1, "Escribe el aviso.") }),
  // `design`: «tpl:<id>» (plantilla guardada) o «lib:<clave>» (biblioteca); sin diseño se usa el texto (D-180).
  z.object({ type: z.literal("email"), subject: text(140).min(1, "Escribe el asunto."), body: text(4000).default(""), design: text(80).optional() }),
  z.object({ type: z.literal("enroll_flow"), flowId: id.min(1, "Elige la automatización.") }),
  z.object({ type: z.literal("exit_flow"), flowId: id.nullable().optional() }),
  z.object({ type: z.literal("webhook"), url: text(500).regex(/^https:\/\/[^\s]+$/, "Escribe una dirección https://.") }),
]);
export type FlowStep = z.infer<typeof stepSchema>;

// ─── Lógica: condición y división ────────────────────────────────────────────
export const CONDITION_FIELDS = ["tag", "channel", "stage", "email", "consent", "priority", "assigned", "replied"] as const;
export type ConditionField = (typeof CONDITION_FIELDS)[number];
export const conditionSchema = z.object({
  field: z.enum(CONDITION_FIELDS),
  op: z.enum(["is", "is_not"]),
  value: text(60).optional().default(""),
});
export type FlowCondition = z.infer<typeof conditionSchema>;
/** Campos que se comparan con un valor (los demás solo preguntan sí o no). */
export const CONDITION_NEEDS_VALUE: Record<ConditionField, boolean> = { tag: true, channel: true, stage: true, email: false, consent: false, priority: true, assigned: false, replied: false };
export const CONDITION_LABEL: Record<ConditionField, string> = {
  tag: "Tiene la etiqueta",
  channel: "Llegó por",
  stage: "Está en la etapa",
  email: "Tiene correo",
  consent: "Aceptó recibir mensajes",
  priority: "Tiene prioridad",
  assigned: "Tiene responsable",
  replied: "Respondió después de empezar",
};

// ─── Lienzo ──────────────────────────────────────────────────────────────────
export const PORTS = ["next", "yes", "no", "a", "b"] as const;
export type Port = (typeof PORTS)[number];
export const PORT_LABEL: Record<Port, string> = { next: "", yes: "Sí", no: "No", a: "A", b: "B" };

const nodeId = z.string().regex(/^[a-z0-9_-]{1,40}$/i, "Hay un paso con un dato que no sirve.");
const base = { id: nodeId, x: z.number().finite(), y: z.number().finite(), label: text(60).optional() };
/** Para guardar un borrador basta la forma del paso; al activar se exige completo (checkGraph). */
const looseStep = z.object({ type: z.enum(STEP_TYPES) }).passthrough();

export const graphNodeSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("trigger") }),
  z.object({ ...base, kind: z.literal("step"), step: looseStep }),
  z.object({ ...base, kind: z.literal("condition"), cond: conditionSchema }),
  z.object({ ...base, kind: z.literal("split"), percentA: z.number().int().min(1).max(99) }),
  // «Esperar hasta» (D-179): sigue por Sí cuando se cumple la condición o por No si pasa el plazo.
  z.object({ ...base, kind: z.literal("wait_until"), cond: conditionSchema, days: z.number().int().min(1).max(60) }),
  // Nota en el lienzo: no se ejecuta ni se conecta.
  z.object({ ...base, kind: z.literal("sticky"), text: text(500), color: z.enum(["amber", "sky", "rose", "slate"]).default("amber") }),
]);
export type GraphNode = z.infer<typeof graphNodeSchema>;
export type NodeKind = GraphNode["kind"];

export const graphEdgeSchema = z.object({ id: nodeId, source: nodeId, target: nodeId, port: z.enum(PORTS) });
export type GraphEdge = z.infer<typeof graphEdgeSchema>;

export const PORTS_OF: Record<NodeKind, Port[]> = { trigger: ["next"], step: ["next"], condition: ["yes", "no"], split: ["a", "b"], wait_until: ["yes", "no"], sticky: [] };

export const graphSchema = z
  .object({ nodes: z.array(graphNodeSchema).min(1).max(80), edges: z.array(graphEdgeSchema).max(160) })
  .superRefine((g, ctx) => {
    const problem = structureProblem(g as FlowGraph);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
  });
export type FlowGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

/** Forma: un solo disparador, ids únicos, conexiones válidas y sin ciclos. */
export function structureProblem(g: FlowGraph): string | null {
  const byId = new Map<string, GraphNode>();
  for (const n of g.nodes) {
    if (byId.has(n.id)) return "Hay un paso repetido. Elimina uno.";
    byId.set(n.id, n);
  }
  if (g.nodes.filter((n) => n.kind === "trigger").length !== 1) return "Falta el paso inicial, o hay más de uno.";
  const used = new Set<string>();
  for (const e of g.edges) {
    const from = byId.get(e.source);
    const to = byId.get(e.target);
    if (!from || !to) return "Una línea lleva a un paso que ya no existe.";
    if (to.kind === "trigger") return "Ningún paso puede volver al inicio.";
    if (to.kind === "sticky" || from.kind === "sticky") return "Las notas no se conectan.";
    if (e.source === e.target) return "Un paso no puede conectarse consigo mismo.";
    if (!PORTS_OF[from.kind].includes(e.port)) return "Hay una línea que ese paso no puede usar. Bórrala y vuelve a unirlos.";
    const key = `${e.source}:${e.port}`;
    if (used.has(key)) return "Cada salida se une a un solo paso.";
    used.add(key);
  }
  // Sin ciclos: un flujo siempre avanza (evita bucles infinitos).
  const out = new Map<string, string[]>();
  for (const e of g.edges) out.set(e.source, [...(out.get(e.source) ?? []), e.target]);
  const state = new Map<string, 1 | 2>();
  const visit = (n: string): boolean => {
    if (state.get(n) === 1) return false;
    if (state.get(n) === 2) return true;
    state.set(n, 1);
    for (const m of out.get(n) ?? []) if (!visit(m)) return false;
    state.set(n, 2);
    return true;
  };
  for (const n of g.nodes) if (!visit(n.id)) return "Una línea vuelve a un paso anterior y se repetiría sin fin. Bórrala.";
  return null;
}

/** Listo para activar: forma válida, todos los pasos completos y conectados desde el disparador. */
export function checkGraph(g: FlowGraph): string | null {
  const s = structureProblem(g);
  if (s) return s;
  const trigger = g.nodes.find((n) => n.kind === "trigger")!;
  if (!g.edges.some((e) => e.source === trigger.id)) return "Une el inicio con el primer paso.";
  const reach = new Set([trigger.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of g.edges) {
      if (reach.has(e.source) && !reach.has(e.target)) {
        reach.add(e.target);
        grew = true;
      }
    }
  }
  for (const n of g.nodes) {
    if (n.kind === "sticky") continue;
    if (!reach.has(n.id)) return `«${nodeTitle(n)}» no está unido a ningún paso.`;
    if (n.kind === "step") {
      const r = stepSchema.safeParse(n.step);
      if (!r.success) return `${nodeTitle(n)}: ${r.error.issues[0]?.message ?? "revisa sus datos."}`;
    }
    if ((n.kind === "condition" || n.kind === "wait_until") && CONDITION_NEEDS_VALUE[n.cond.field] && !n.cond.value) return `${nodeTitle(n)}: elige el valor a comparar.`;
  }
  return null;
}

export const flowInputSchema = z.object({
  name: text(80).min(1, "Escribe un nombre."),
  // En borrador el disparador puede quedar a medias (por ejemplo, sin etapa elegida).
  trigger: z.union([triggerSchema, z.object({ type: z.enum(TRIGGER_TYPES) }).passthrough()]),
  graph: graphSchema,
  allowReentry: z.boolean().optional().default(false),
});
export type FlowInput = { name: string; trigger: FlowTrigger; graph: FlowGraph; allowReentry: boolean };

export type FlowStatus = "draft" | "active" | "paused";

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  lead_created: "Llega un interesado nuevo",
  form_submitted: "Alguien envía un formulario",
  meta_lead: "Alguien deja sus datos en un anuncio",
  stage_changed: "Un interesado entra a una etapa",
  lead_idle: "Un interesado lleva días sin movimiento",
  tag_added: "Se agrega una etiqueta",
  message_received: "El interesado escribe",
  email_engaged: "Abre o hace clic en un correo",
};

export const STEP_LABEL: Record<StepType, string> = {
  wait: "Esperar",
  task: "Crear tarea",
  move: "Mover a etapa",
  tag: "Agregar etiqueta",
  untag: "Quitar etiqueta",
  assign: "Asignar responsable",
  priority: "Cambiar prioridad",
  note: "Agregar nota",
  notify: "Avisar al equipo",
  email: "Enviar correo",
  enroll_flow: "Sumar a otra automatización",
  exit_flow: "Sacar de otras automatizaciones",
  webhook: "Avisar a otro programa",
};

/** Catálogo del editor, por categoría (como el panel de acciones de un editor de flujos). */
export const CATALOG: Array<{ group: string; items: Array<{ kind: "step"; type: StepType } | { kind: "condition" } | { kind: "split" } | { kind: "wait_until" } | { kind: "sticky" }> }> = [
  { group: "Comunicación", items: [{ kind: "step", type: "email" }, { kind: "step", type: "notify" }] },
  {
    group: "Interesado",
    items: [
      { kind: "step", type: "task" },
      { kind: "step", type: "move" },
      { kind: "step", type: "tag" },
      { kind: "step", type: "untag" },
      { kind: "step", type: "assign" },
      { kind: "step", type: "priority" },
      { kind: "step", type: "note" },
    ],
  },
  { group: "Decidir y esperar", items: [{ kind: "condition" }, { kind: "split" }, { kind: "step", type: "wait" }, { kind: "wait_until" }] },
  { group: "Otras automatizaciones y programas", items: [{ kind: "step", type: "enroll_flow" }, { kind: "step", type: "exit_flow" }, { kind: "step", type: "webhook" }] },
  { group: "Notas", items: [{ kind: "sticky" }] },
];

export const TASK_TYPE_LABEL: Record<"CALL" | "MESSAGE" | "FOLLOW_UP" | "OTHER", string> = {
  CALL: "Llamar",
  MESSAGE: "Escribir",
  FOLLOW_UP: "Seguimiento",
  OTHER: "Otra",
};

export function defaultStep(type: StepType): FlowStep {
  switch (type) {
    case "wait":
      return { type, amount: 1, unit: "days" };
    case "task":
      return { type, title: "Llamar a {{nombre}}", taskType: "CALL", dueInDays: 0, assignTo: null };
    case "move":
      return { type, columnId: "" };
    case "tag":
      return { type, tag: "" };
    case "untag":
      return { type, tag: "" };
    case "assign":
      return { type, userId: "" };
    case "priority":
      return { type, priority: "high" };
    case "note":
      return { type, text: "" };
    case "notify":
      return { type, message: "{{nombre}} necesita atención." };
    case "email":
      return { type, subject: "Gracias por escribirnos", body: "Hola {{nombre}},\n\ngracias por tu interés. Te contactaremos pronto." };
    case "enroll_flow":
      return { type, flowId: "" };
    case "exit_flow":
      return { type, flowId: null };
    case "webhook":
      return { type, url: "https://" };
  }
}

export function defaultTrigger(type: TriggerType): FlowTrigger {
  switch (type) {
    case "lead_created":
      return { type, channel: null };
    case "form_submitted":
      return { type, formId: null };
    case "meta_lead":
      return { type, formId: null };
    case "stage_changed":
      return { type, columnId: "" };
    case "lead_idle":
      return { type, days: 7 };
    case "tag_added":
      return { type, tag: "" };
    case "message_received":
      return { type, channel: null };
    case "email_engaged":
      return { type, event: "opened", campaignId: null };
  }
}

export function nodeTitle(n: GraphNode): string {
  if (n.label) return n.label;
  if (n.kind === "trigger") return "Empieza cuando…";
  if (n.kind === "condition") return "¿Se cumple?";
  if (n.kind === "split") return "Repartir en dos grupos";
  if (n.kind === "wait_until") return "Esperar hasta";
  if (n.kind === "sticky") return "Nota";
  return STEP_LABEL[n.step.type as StepType] ?? "Paso";
}

/** Un flujo lineal antiguo (fase 3) como lienzo: disparador arriba y pasos hacia abajo. */
export function graphFromSteps(steps: FlowStep[]): FlowGraph {
  const nodes: GraphNode[] = [{ id: "trigger", kind: "trigger", x: 0, y: 0 }];
  const edges: GraphEdge[] = [];
  steps.forEach((s, i) => {
    const nid = `n${i + 1}`;
    nodes.push({ id: nid, kind: "step", x: 0, y: 150 * (i + 1), step: s });
    edges.push({ id: `e${i + 1}`, source: i === 0 ? "trigger" : `n${i}`, target: nid, port: "next" });
  });
  return { nodes, edges };
}

/**
 * Reemplaza {{nombre}}: en correos va el primer nombre (más cercano); en tareas y avisos internos,
 * el nombre completo para que el equipo lo encuentre.
 */
export const fillName = (template: string, fullName: string, full = false) =>
  template.replace(/\{\{\s*nombre\s*\}\}/gi, (full ? fullName.trim() : fullName.trim().split(/\s+/)[0]) || (full ? "Interesado sin nombre" : ""));

/** Plantillas para empezar rápido. */
export const FLOW_TEMPLATES: Array<{ key: string; name: string; description: string; input: FlowInput }> = [
  {
    key: "bienvenida",
    name: "Dar la bienvenida",
    description: "Si aceptó recibir mensajes, le llega un correo; si no, el equipo lo llama.",
    input: {
      name: "Dar la bienvenida",
      allowReentry: false,
      trigger: { type: "lead_created", channel: null },
      graph: {
        nodes: [
          { id: "trigger", kind: "trigger", x: 0, y: 0 },
          { id: "c1", kind: "condition", x: 0, y: 150, cond: { field: "consent", op: "is", value: "" } },
          { id: "n1", kind: "step", x: -190, y: 320, step: { type: "email", subject: "Gracias por escribirnos", body: "Hola {{nombre}},\n\ngracias por tu interés. Te contactaremos pronto para ayudarte a agendar." } },
          { id: "n2", kind: "step", x: 190, y: 320, step: { type: "task", title: "Llamar a {{nombre}}", taskType: "CALL", dueInDays: 0, assignTo: null } },
        ],
        edges: [
          { id: "e1", source: "trigger", target: "c1", port: "next" },
          { id: "e2", source: "c1", target: "n1", port: "yes" },
          { id: "e3", source: "c1", target: "n2", port: "no" },
        ],
      },
    },
  },
  {
    key: "formulario",
    name: "Respuesta rápida a formularios",
    description: "Avisa al equipo y deja una tarea para responder hoy.",
    input: {
      name: "Respuesta rápida a formularios",
      allowReentry: true,
      trigger: { type: "form_submitted", formId: null },
      graph: graphFromSteps([
        { type: "notify", message: "{{nombre}} envió un formulario." },
        { type: "task", title: "Responder a {{nombre}}", taskType: "MESSAGE", dueInDays: 0, assignTo: null },
      ]),
    },
  },
  {
    key: "reactivar",
    name: "Volver a contactar a quien no avanza",
    description: "A los 7 días sin novedades, le pone una etiqueta y crea una tarea para llamarle.",
    input: {
      name: "Volver a contactar a quien no avanza",
      allowReentry: true,
      trigger: { type: "lead_idle", days: 7 },
      graph: graphFromSteps([
        { type: "tag", tag: "Reactivar" },
        { type: "task", title: "Retomar contacto con {{nombre}}", taskType: "FOLLOW_UP", dueInDays: 1, assignTo: null },
      ]),
    },
  },
];

/** Historial de una inscripción: `node` es el id del nodo del lienzo (los antiguos solo traen `step`). */
export type FlowRunLogEntry = { at: string; step: number; node?: string; ok: boolean; note: string };
