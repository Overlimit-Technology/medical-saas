import type { ImagingStudy } from "../types";

/** PA14 · Zonas con dos o más fotos visibles: las que se pueden comparar «antes y después». */
export function comparableZones(items: Array<Pick<ImagingStudy, "kind" | "zone" | "imageUrl">>) {
  const counts = new Map<string, number>();
  for (const s of items) if (s.kind === "PHOTO" && s.zone && s.imageUrl) counts.set(s.zone, (counts.get(s.zone) ?? 0) + 1);
  return Array.from(counts.entries())
    .filter(([, n]) => n >= 2)
    .map(([z]) => z);
}
