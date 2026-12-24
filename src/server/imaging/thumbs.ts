import { thumbUrl } from "@/lib/imaging/thumbnail";
import { decryptField } from "@/server/security/fieldCrypto";

/** Miniatura guardada (cifrada) → imagen lista para mostrar, o null si no hay o no se puede leer. */
export function openThumb(stored: string | null | undefined): string | null {
  if (!stored) return null;
  try {
    return thumbUrl(decryptField(stored));
  } catch {
    return null;
  }
}
