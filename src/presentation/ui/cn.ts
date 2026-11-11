/** Une clases condicionales: cn("a", cond && "b", undefined) → "a b". */
export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/** Normaliza para buscar sin importar tildes ni mayúsculas ("Pérez" = "perez"). */
export function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** true si el usuario pidió reducir el movimiento en su sistema. */
export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}
