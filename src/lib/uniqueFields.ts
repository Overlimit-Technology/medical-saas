/**
 * Qué campos chocaron en un dato repetido (P2002). Con el adaptador de Postgres, Prisma ya no llena `meta.target`:
 * hasta la 7.9 los campos vienen dentro de `driverAdapterError`, a veces con comillas; desde la 7.10 viene el nombre
 * del índice («User_email_key») y los campos se leen de ahí.
 */
type UniqueCause = { table?: unknown; constraint?: { fields?: unknown; index?: unknown } };

export function uniqueFields(error: unknown): string[] {
  const e = error as { code?: string; meta?: { target?: unknown; driverAdapterError?: { cause?: UniqueCause } } } | null;
  if (e?.code !== "P2002") return [];
  const cause = e.meta?.driverAdapterError?.cause;
  const fields = e.meta?.target ?? cause?.constraint?.fields ?? fieldsFromIndex(cause?.constraint?.index, cause?.table);
  return (Array.isArray(fields) ? fields : fields ? [fields] : []).map((f) => String(f).replace(/"/g, ""));
}

/** «Treatment_clinicId_name_key» son los campos clinicId y name; la clave primaria («Treatment_pkey») es `id`. */
function fieldsFromIndex(index: unknown, table: unknown): string[] {
  if (typeof index !== "string") return [];
  const prefix = typeof table === "string" && index.startsWith(`${table}_`) ? table.length : index.indexOf("_");
  const columns = index.slice(prefix + 1);
  return columns === "pkey" ? ["id"] : columns.replace(/_key$/, "").split("_").filter(Boolean);
}
