/**
 * PA14 · Pasa las imágenes de imagenología que quedaron PÚBLICAS (antes de PA14) a almacenamiento privado.
 *
 * Por cada estudio con `imageUrl` y sin `storageKey`:
 *   1. descarga el archivo público (solo URLs de la cuenta de Cloudinary configurada),
 *   2. valida su firma de bytes (JPG/PNG/WebP/PDF),
 *   3. lo sube privado a `clinics/{sede}/patients/{paciente}/…`,
 *   4. VERIFICA que la copia privada se lee y es idéntica (SHA-256),
 *   5. guarda los datos privados en el registro (con condición: si alguien lo cambió, no lo pisa),
 *   6. y recién entonces borra la copia pública (`--delete-public`; si no, queda para borrarla después).
 *
 * - Por defecto es una SIMULACIÓN: no sube ni escribe nada; informa qué haría. Para hacerlo: `--apply`.
 * - Idempotente: lo ya migrado (con storageKey) no se toca; se puede volver a correr si se corta.
 * - Nunca imprime URLs firmadas ni contenido: solo ids, tamaños y el resultado.
 *
 * Uso:
 *   npx tsx scripts/migrate-imaging-private.ts                       # simulación
 *   npx tsx scripts/migrate-imaging-private.ts --apply               # migra, deja la copia pública
 *   npx tsx scripts/migrate-imaging-private.ts --apply --delete-public
 *   npx tsx scripts/migrate-imaging-private.ts --report=informe.json # guarda el detalle por estudio
 */
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { destroyImagingAsset, parseLegacyCloudinaryUrl } from "@/lib/cloudinary";
import { validateImagingFile } from "@/server/imaging/fileSignature";
import { deleteImagingFile, getImagingFile, putImagingFile } from "@/server/imaging/imagingStorage";

export type MigrationOutcome = "would_migrate" | "migrated" | "migrated_public_deleted" | "skipped_foreign_url" | "invalid_file" | "download_failed" | "verify_failed" | "changed_meanwhile" | "error";
export type MigrationRow = { id: string; clinicId: string; patientId: string; outcome: MigrationOutcome; sizeBytes?: number; note?: string };

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

type Deps = {
  download: (url: string) => Promise<Buffer>;
  deletePublic: (url: string) => Promise<void>;
};

const defaultDeps: Deps = {
  download: async (url) => {
    const res = await fetch(url, { cache: "no-store", redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
  deletePublic: async (url) => {
    const parsed = parseLegacyCloudinaryUrl(url);
    if (!parsed) throw new Error("URL fuera de la cuenta");
    // Las imágenes y PDF se subían como recurso "image" de tipo "upload".
    await destroyImagingAsset(parsed.publicId, { type: "upload" });
  },
};

export async function migrateImagingToPrivate(options: {
  apply: boolean;
  deletePublic?: boolean;
  batch?: number;
  deps?: Partial<Deps>;
  /** Solo pruebas: limita a estos ids. */
  onlyIds?: string[];
  log?: (line: string) => void;
}): Promise<{ rows: MigrationRow[]; counts: Record<MigrationOutcome, number> }> {
  const deps = { ...defaultDeps, ...options.deps };
  const log = options.log ?? (() => undefined);
  const take = Math.max(1, Math.min(options.batch ?? 50, 500));
  const rows: MigrationRow[] = [];
  let cursor: string | null = null;

  for (;;) {
    const page: Array<{ id: string; clinicId: string; patientId: string; imageUrl: string | null }> = await prisma.patientImaging.findMany({
      where: {
        imageUrl: { not: null },
        storageKey: null,
        ...(options.onlyIds ? { id: { in: options.onlyIds } } : {}),
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, clinicId: true, patientId: true, imageUrl: true },
      orderBy: { id: "asc" },
      take,
    });
    if (page.length === 0) break;
    for (const item of page) {
      const url = item.imageUrl ?? "";
      const base = { id: item.id, clinicId: item.clinicId, patientId: item.patientId };
      if (!url || !parseLegacyCloudinaryUrl(url)) {
        rows.push({ ...base, outcome: "skipped_foreign_url", note: "La URL no es de la cuenta de Cloudinary configurada: revisar a mano." });
        continue;
      }
      let buffer: Buffer;
      try {
        buffer = await deps.download(url);
      } catch (e) {
        rows.push({ ...base, outcome: "download_failed", note: e instanceof Error ? e.message : "error" });
        continue;
      }
      const check = validateImagingFile(buffer);
      if (!check.ok) {
        rows.push({ ...base, outcome: "invalid_file", sizeBytes: buffer.length, note: check.error });
        continue;
      }
      if (!options.apply) {
        rows.push({ ...base, outcome: "would_migrate", sizeBytes: buffer.length });
        continue;
      }
      try {
        const stored = await putImagingFile({ buffer, type: check.type, clinicId: item.clinicId, patientId: item.patientId });
        const copy = await getImagingFile(stored).catch(() => null);
        if (!copy || sha(copy) !== sha(buffer)) {
          await deleteImagingFile(stored).catch(() => undefined);
          rows.push({ ...base, outcome: "verify_failed", sizeBytes: buffer.length, note: "La copia privada no coincide: no se cambió el registro." });
          continue;
        }
        const written = await prisma.patientImaging.updateMany({
          where: { id: item.id, imageUrl: url, storageKey: null },
          data: { storageKey: stored.storageKey, storageProvider: stored.storageProvider, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, imageUrl: null },
        });
        if (!written.count) {
          await deleteImagingFile(stored).catch(() => undefined);
          rows.push({ ...base, outcome: "changed_meanwhile", note: "El estudio cambió mientras tanto: se volverá a revisar en la próxima corrida." });
          continue;
        }
        if (options.deletePublic) {
          try {
            await deps.deletePublic(url);
            rows.push({ ...base, outcome: "migrated_public_deleted", sizeBytes: buffer.length });
          } catch (e) {
            rows.push({ ...base, outcome: "migrated", sizeBytes: buffer.length, note: `Migrado; la copia pública NO se pudo borrar (${e instanceof Error ? e.message : "error"}).` });
          }
        } else {
          rows.push({ ...base, outcome: "migrated", sizeBytes: buffer.length, note: "Migrado; la copia pública sigue existiendo." });
        }
      } catch (e) {
        rows.push({ ...base, outcome: "error", note: e instanceof Error ? e.message : "error" });
      }
    }
    cursor = page[page.length - 1].id;
    log(`  ${rows.length} estudios revisados`);
  }

  const counts = Object.fromEntries(
    (["would_migrate", "migrated", "migrated_public_deleted", "skipped_foreign_url", "invalid_file", "download_failed", "verify_failed", "changed_meanwhile", "error"] as MigrationOutcome[]).map((k) => [k, rows.filter((r) => r.outcome === k).length]),
  ) as Record<MigrationOutcome, number>;
  return { rows, counts };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const deletePublic = args.includes("--delete-public");
  const reportArg = args.find((a) => a.startsWith("--report="));
  if (deletePublic && !apply) {
    console.error("--delete-public solo tiene sentido junto con --apply.");
    process.exit(1);
  }
  console.log(apply ? `MIGRACIÓN${deletePublic ? " + borrado de copias públicas verificadas" : ""}` : "SIMULACIÓN (usa --apply para migrar)");
  const { rows, counts } = await migrateImagingToPrivate({ apply, deletePublic, log: (l) => console.log(l) });
  console.log("\nResumen:");
  for (const [k, v] of Object.entries(counts)) if (v) console.log(`- ${k}: ${v}`);
  const problems = rows.filter((r) => !["would_migrate", "migrated", "migrated_public_deleted"].includes(r.outcome));
  if (problems.length) {
    console.log(`\n${problems.length} estudios necesitan revisión (ids):`);
    for (const r of problems.slice(0, 50)) console.log(`  ${r.id} · ${r.outcome}${r.note ? ` · ${r.note}` : ""}`);
  }
  if (reportArg) {
    await writeFile(reportArg.split("=")[1], JSON.stringify({ at: new Date().toISOString(), apply, deletePublic, counts, rows }, null, 2));
    console.log(`\nInforme guardado en ${reportArg.split("=")[1]}`);
  }
  await prisma.$disconnect();
}

if (process.argv[1] && /migrate-imaging-private\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch(async (error) => {
    console.error("La migración falló:", error instanceof Error ? error.message : "error desconocido");
    await prisma.$disconnect();
    process.exit(1);
  });
}
