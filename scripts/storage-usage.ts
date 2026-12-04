/**
 * PS04 · Calcula el uso de espacio de cada sede y registra en `StoredFile` los archivos que ya existían.
 *
 *   npx tsx scripts/storage-usage.ts                 # simulación: muestra qué registraría y el uso resultante
 *   npx tsx scripts/storage-usage.ts --apply         # registra los archivos que faltan
 *   npx tsx scripts/storage-usage.ts --clinic=<id>   # solo una sede
 *   npx tsx scripts/storage-usage.ts --head          # pide el tamaño de las imágenes públicas antiguas (HEAD)
 *
 * Idempotente: un archivo ya registrado (misma sede y clave, o mismo estudio) no se vuelve a registrar.
 */
import { prisma } from "../src/lib/prisma";
import { formatBytes, limitForClinic } from "../src/lib/storage/storageLimits";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"] as const;
  }),
);
const APPLY = args.get("apply") === "true";
const HEAD = args.get("head") === "true";
const ONLY = args.get("clinic");

async function headSize(url: string) {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    const n = Number(res.headers.get("content-length") ?? 0);
    return res.ok && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function main() {
  const clinics = await prisma.clinic.findMany({ where: ONLY ? { id: ONLY } : {}, select: { id: true, name: true, planName: true, storageLimitBytes: true } });
  let created = 0;
  let unknown = 0;
  for (const clinic of clinics) {
    const known = await prisma.storedFile.findMany({ where: { clinicId: clinic.id, ownerType: "PatientImaging" }, select: { ownerId: true } });
    const done = new Set(known.map((k) => k.ownerId));
    const keys = new Set((await prisma.storedFile.findMany({ where: { clinicId: clinic.id, storageKey: { not: null } }, select: { storageKey: true } })).map((k) => k.storageKey));
    const studies = await prisma.patientImaging.findMany({
      where: { clinicId: clinic.id, OR: [{ storageKey: { not: null } }, { imageUrl: { not: null } }] },
      select: { id: true, patientId: true, storageKey: true, storageProvider: true, mimeType: true, sizeBytes: true, imageUrl: true, createdAt: true },
    });
    const rows = [];
    for (const s of studies) {
      if (done.has(s.id) || (s.storageKey && keys.has(s.storageKey))) continue;
      let size = s.sizeBytes ?? null;
      if (!size && !s.storageKey && s.imageUrl && HEAD) size = await headSize(s.imageUrl);
      if (!size) {
        unknown += 1;
        continue;
      }
      rows.push({
        clinicId: clinic.id,
        patientId: s.patientId,
        category: "IMAGING",
        status: "COMMITTED",
        sizeBytes: BigInt(size),
        storageKey: s.storageKey,
        storageProvider: s.storageProvider ?? (s.imageUrl ? "cloudinary-public" : null),
        mimeType: s.mimeType,
        ownerType: "PatientImaging",
        ownerId: s.id,
        committedAt: s.createdAt,
      });
    }
    if (APPLY && rows.length) await prisma.storedFile.createMany({ data: rows });
    created += rows.length;
    const agg = await prisma.storedFile.aggregate({ where: { clinicId: clinic.id, status: "COMMITTED" }, _sum: { sizeBytes: true } });
    const used = Number(agg._sum.sizeBytes ?? 0) + (APPLY ? 0 : rows.reduce((a, r) => a + Number(r.sizeBytes), 0));
    const limit = limitForClinic(clinic);
    console.log(`${clinic.name} (${clinic.id}): ${rows.length} por registrar · uso ${formatBytes(used)} de ${formatBytes(limit)} (${limit ? Math.round((used / limit) * 1000) / 10 : 0} %)`);
  }
  console.log(`${APPLY ? "Registrados" : "Se registrarían"} ${created} archivos.${unknown ? ` ${unknown} sin tamaño conocido (imágenes públicas antiguas: usa --head o migra con migrate-imaging-private).` : ""}`);
  if (!APPLY) console.log("Simulación: no se escribió nada. Usa --apply para registrar.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
