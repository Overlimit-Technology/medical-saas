/**
 * PS04 · Reglas puras del almacenamiento por plan (sin base de datos): tope de la sede, nivel de aviso y textos.
 * Las usan el servidor (StorageService) y las pantallas (Plan, Ficha › Documentos).
 */

export const STORAGE_CATEGORIES = ["IMAGING", "DICOM", "DOCUMENT", "ATTACHMENT", "SIGNATURE", "MEDIA", "OTHER"] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<StorageCategory, string> = {
  IMAGING: "Imágenes y fotos",
  DICOM: "Estudios DICOM",
  DOCUMENT: "Documentos",
  ATTACHMENT: "Adjuntos de la ficha",
  SIGNATURE: "Firmas",
  MEDIA: "Logos y portadas",
  OTHER: "Otros",
};

const GB = 1024 ** 3;
/** Planes 2027 y sus nombres antiguos (basic = Consulta, pro = Plus, enterprise = Total). */
export const PLAN_LIMITS: Record<string, number> = {
  esencial: 5 * GB,
  consulta: 10 * GB,
  plus: 100 * GB,
  total: 1024 * GB,
  basic: 10 * GB,
  pro: 100 * GB,
  enterprise: 1024 * GB,
};
/** Sin plan reconocido ni tope propio: el del plan Consulta. */
export const DEFAULT_LIMIT_BYTES = PLAN_LIMITS.consulta;

/** Tope de la sede: su ajuste propio (super-admin) o el de su plan por nombre («Pro», «Plan Enterprise»…). */
export function limitForClinic(input: { storageLimitBytes?: bigint | number | null; planName?: string | null }): number {
  if (input.storageLimitBytes !== null && input.storageLimitBytes !== undefined) {
    const n = Number(input.storageLimitBytes);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const plan = (input.planName ?? "").toLowerCase();
  for (const key of ["total", "plus", "consulta", "esencial", "enterprise", "pro", "basic"]) if (new RegExp(`\\b${key}\\b`).test(plan)) return PLAN_LIMITS[key];
  return DEFAULT_LIMIT_BYTES;
}

/** 0 = normal; 80 y 95 = avisos; 100 = lleno (las subidas se bloquean). */
export function alertLevelFor(usedBytes: number, limitBytes: number): 0 | 80 | 95 | 100 {
  if (limitBytes <= 0) return 100;
  const pct = (usedBytes / limitBytes) * 100;
  if (pct >= 100) return 100;
  if (pct >= 95) return 95;
  if (pct >= 80) return 80;
  return 0;
}

/** ¿Cabe un archivo de `sizeBytes` con lo usado y lo reservado? */
export function fits(usedBytes: number, sizeBytes: number, limitBytes: number) {
  return sizeBytes >= 0 && usedBytes + sizeBytes <= limitBytes;
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const digits = v >= 100 || i <= 1 ? 0 : 1;
  return `${new Intl.NumberFormat("es-CL", { maximumFractionDigits: digits }).format(v)} ${units[i]}`;
}

export const STORAGE_FULL_MESSAGE = "Tu sede usó todo el espacio de su plan. Libera espacio o revisa tu plan para seguir subiendo archivos.";
export const STORAGE_FULL_CODE = "STORAGE_FULL";

export type StorageUsage = {
  usedBytes: number;
  reservedBytes: number;
  limitBytes: number;
  percent: number;
  level: 0 | 80 | 95 | 100;
  byCategory: Array<{ category: StorageCategory; label: string; bytes: number; count: number }>;
};
