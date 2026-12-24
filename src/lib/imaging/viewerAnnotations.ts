/**
 * PA18 · Reglas del visor DICOM que no dependen del navegador ni de la base: qué herramientas se guardan, cómo se
 * guarda una medición o anotación (sin URLs, con la imagen como instancia + cuadro), cuándo una serie sirve para
 * MPR y quién puede compartir un estudio con el paciente.
 */

/** Herramientas de medición y anotación que se guardan por estudio. Nombre de Cornerstone → nombre visible. */
export const ANNOTATION_TOOLS = {
  Length: "Distancia",
  Angle: "Ángulo",
  CobbAngle: "Ángulo de columna (Cobb)",
  EllipticalROI: "Área redonda",
  RectangleROI: "Área rectangular",
  PlanarFreehandROI: "Área a mano",
  Probe: "Densidad",
  ArrowAnnotate: "Flecha con nota",
  Label: "Nota",
} as const;
export type AnnotationToolName = keyof typeof ANNOTATION_TOOLS;
export const isAnnotationTool = (name: unknown): name is AnnotationToolName => typeof name === "string" && Object.prototype.hasOwnProperty.call(ANNOTATION_TOOLS, name);

/** Imagen de una anotación: instancia DICOM y cuadro (0 en las de un solo cuadro). */
export type ImageRef = { instanceId: string; frame: number };

const ID = /^[a-z0-9]{8,40}$/i;

/**
 * Saca la instancia y el cuadro de un imageId del visor, sea de la clínica
 * (`wadouri:<origen>/api/imaging/dicom/instances/<id>/file?frame=N`) o del portal
 * (`wadouri:<origen>/api/portal/<sede>/imagenes/instancias/<id>?frame=N`).
 */
export function imageRefOf(imageId: string | null | undefined): ImageRef | null {
  if (!imageId) return null;
  const m = /\/(?:api\/imaging\/dicom\/instances\/([^/?#]+)\/file|api\/portal\/[^/]+\/imagenes\/instancias\/([^/?#]+))(?:\?([^#]*))?/.exec(imageId);
  if (!m) return null;
  const instanceId = m[1] ?? m[2];
  if (!ID.test(instanceId)) return null;
  const frame = Number(new URLSearchParams(m[3] ?? "").get("frame") ?? 0);
  return { instanceId, frame: Number.isInteger(frame) && frame >= 0 && frame < 10000 ? frame : 0 };
}

/** imageId de la clínica o del portal para una imagen (lo inverso de imageRefOf). */
export function imageIdFor(base: string, ref: ImageRef, frames: number): string {
  const url = base.replace("{id}", ref.instanceId);
  return `wadouri:${url}${frames > 1 ? `${url.includes("?") ? "&" : "?"}frame=${ref.frame}` : ""}`;
}

/** Lo que se guarda de una anotación: sin la URL de la imagen ni las estadísticas (se recalculan al abrir). */
export type StoredAnnotation = {
  uid: string;
  toolName: AnnotationToolName;
  seriesId: string;
  ref: ImageRef;
  metadata: { viewPlaneNormal?: number[]; viewUp?: number[]; FrameOfReferenceUID?: string; sliceIndex?: number };
  data: { handles: Record<string, unknown>; label?: string; text?: string; contour?: { polyline: number[][]; closed: boolean } };
};

export const MAX_ANNOTATION_BYTES = 200_000;
const UID = /^[A-Za-z0-9._-]{6,80}$/;

const numArray = (v: unknown, len?: number): number[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === "number" && Number.isFinite(x)) && (len == null || v.length === len) ? (v as number[]) : undefined;
const points = (v: unknown): number[][] | null => (Array.isArray(v) && v.every((p) => numArray(p, 3)) ? (v as number[][]) : null);
const shortText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").slice(0, max) : undefined);

/**
 * Valida y limpia una anotación que llega del navegador (Cornerstone o ya guardada). Devuelve null si no es una
 * herramienta guardable, no tiene puntos válidos, no trae la imagen o pesa más de MAX_ANNOTATION_BYTES.
 */
export function sanitizeAnnotation(input: unknown, seriesId: string): StoredAnnotation | null {
  if (!input || typeof input !== "object") return null;
  const a = input as Record<string, unknown>;
  const meta = (a.metadata ?? {}) as Record<string, unknown>;
  const toolName = meta.toolName ?? a.toolName;
  if (!isAnnotationTool(toolName)) return null;
  const uid = String(a.annotationUID ?? a.uid ?? "");
  if (!UID.test(uid)) return null;
  const ref = (a.ref as ImageRef | undefined) && typeof (a.ref as ImageRef).instanceId === "string" ? (a.ref as ImageRef) : imageRefOf(meta.referencedImageId as string);
  if (!ref || !ID.test(ref.instanceId) || !Number.isInteger(ref.frame) || ref.frame < 0) return null;

  const data = (a.data ?? {}) as Record<string, unknown>;
  const rawHandles = (data.handles ?? {}) as Record<string, unknown>;
  const handlePoints = points(rawHandles.points);
  const contour = data.contour as { polyline?: unknown; closed?: unknown } | undefined;
  const polyline = contour ? points(contour.polyline) : null;
  if (!handlePoints && !polyline) return null;
  if (handlePoints && handlePoints.length === 0 && !polyline?.length) return null;

  const handles: Record<string, unknown> = { points: handlePoints ?? [] };
  const tb = rawHandles.textBox as Record<string, unknown> | undefined;
  if (tb && typeof tb === "object") {
    const wp = numArray(tb.worldPosition, 3);
    if (wp) handles.textBox = { hasMoved: Boolean(tb.hasMoved), worldPosition: wp, worldBoundingBox: tb.worldBoundingBox ?? undefined };
  }
  const stored: StoredAnnotation = {
    uid,
    toolName,
    seriesId,
    ref: { instanceId: ref.instanceId, frame: ref.frame },
    metadata: {
      viewPlaneNormal: numArray(meta.viewPlaneNormal, 3),
      viewUp: numArray(meta.viewUp, 3),
      FrameOfReferenceUID: shortText(meta.FrameOfReferenceUID, 80),
      sliceIndex: typeof meta.sliceIndex === "number" && Number.isInteger(meta.sliceIndex) ? meta.sliceIndex : undefined,
    },
    data: {
      handles,
      label: shortText(data.label, 300),
      text: shortText(data.text, 300),
      ...(polyline ? { contour: { polyline, closed: contour?.closed !== false } } : {}),
    },
  };
  return JSON.stringify(stored).length > MAX_ANNOTATION_BYTES ? null : stored;
}

/** Objeto que Cornerstone acepta en annotation.state.addAnnotation, a partir de lo guardado. */
export function toCornerstoneAnnotation(s: StoredAnnotation, imageId: string) {
  return {
    annotationUID: s.uid,
    highlighted: false,
    isLocked: false,
    isVisible: true,
    invalidated: true,
    metadata: { ...s.metadata, toolName: s.toolName, referencedImageId: imageId },
    data: {
      ...s.data,
      handles: { activeHandleIndex: null, ...s.data.handles } as { activeHandleIndex: number | null; points?: number[][]; [k: string]: unknown },
      cachedStats: {},
    },
  };
}

/** Solo quien la hizo o un administrador cambia o borra una medición. */
export const canEditAnnotation = (actor: { userId: string; role: string }, authorId: string) => actor.role === "ADMIN" || actor.userId === authorId;

/**
 * Compartir un estudio con el paciente: administradores y profesionales con acceso clínico. Recepción no,
 * aunque vea la ficha.
 */
export const canShareStudy = (actor: { role: string; canSeeClinical: boolean }) => actor.canSeeClinical && (actor.role === "ADMIN" || actor.role === "DOCTOR");

/** El portal muestra un estudio solo si es de ese paciente, está compartido, terminó de subirse y no se borró. */
export function portalCanSeeStudy(study: { patientId: string; portalSharedAt: Date | null; deletedAt: Date | null; status: string }, patientId: string) {
  return study.patientId === patientId && study.portalSharedAt != null && study.deletedAt == null && (study.status === "READY" || study.status === "PARTIAL");
}

// ── MPR ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type SliceGeometry = { rows: number | null; columns: number | null; orientation: number[] | null; position: number[] | null; modality?: string | null };

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * ¿Sirve la serie para reconstrucción MPR? TC o RM, al menos 10 cortes del mismo tamaño y orientación, con posición,
 * y separación pareja entre cortes (tolerancia 20 %). Si no, devuelve el motivo en palabras simples.
 */
export function volumeSuitability(slices: SliceGeometry[]): { ok: true; spacing: number } | { ok: false; reason: string } {
  const modality = slices.find((s) => s.modality)?.modality ?? null;
  if (modality && !["CT", "MR"].includes(modality)) return { ok: false, reason: "La reconstrucción en tres planos es para tomografía y resonancia." };
  if (slices.length < 10) return { ok: false, reason: "La serie tiene muy pocos cortes para reconstruir en tres planos (mínimo 10)." };
  const first = slices[0];
  if (!first.orientation || first.orientation.length !== 6 || !first.position) return { ok: false, reason: "Las imágenes no traen su posición en el espacio." };
  const row = first.orientation.slice(0, 3);
  const col = first.orientation.slice(3, 6);
  const normal = cross(row, col);
  const distances: number[] = [];
  for (const s of slices) {
    if (s.rows !== first.rows || s.columns !== first.columns) return { ok: false, reason: "Los cortes tienen tamaños distintos." };
    if (!s.orientation || !s.position || s.orientation.some((v, i) => Math.abs(v - first.orientation![i]) > 1e-3)) return { ok: false, reason: "Los cortes no tienen todos la misma orientación." };
    distances.push(dot(s.position, normal));
  }
  distances.sort((a, b) => a - b);
  const gaps = distances.slice(1).map((d, i) => d - distances[i]);
  if (gaps.some((g) => g < 1e-3)) return { ok: false, reason: "Hay cortes repetidos en la misma posición." };
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  if (gaps.some((g) => Math.abs(g - mean) > mean * 0.2)) return { ok: false, reason: "La separación entre cortes no es pareja (faltan cortes o hay más de un barrido)." };
  return { ok: true, spacing: Math.round(mean * 1000) / 1000 };
}
