// Lectura segura de parametros de consulta de las rutas de gestion.

export function intParam(value: string | null, def: number, min: number, max: number): number {
  const n = value === null || value === "" ? def : Number(value);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function enumParam<T extends string>(value: string | null, allowed: readonly T[], def: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : def;
}

export function textParam(value: string | null, max = 100): string {
  return (value ?? "").trim().slice(0, max);
}
