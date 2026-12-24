/**
 * Qué campos chocaron en un dato repetido (P2002). Con el adaptador de Postgres, Prisma ya no llena `meta.target`:
 * los campos vienen dentro de `driverAdapterError`, a veces con comillas.
 */
export function uniqueFields(error: unknown): string[] {
  const e = error as { code?: string; meta?: { target?: unknown; driverAdapterError?: { cause?: { constraint?: { fields?: unknown } } } } } | null;
  if (e?.code !== "P2002") return [];
  const fields = e.meta?.target ?? e.meta?.driverAdapterError?.cause?.constraint?.fields;
  return (Array.isArray(fields) ? fields : fields ? [fields] : []).map((f) => String(f).replace(/"/g, ""));
}
