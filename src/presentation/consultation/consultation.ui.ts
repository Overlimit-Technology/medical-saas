/**
 * Clases del diseño de la ficha clínica (sistema Zensya: Syne + Lexend, turquesa #50c9d5, texto #0d1b2a).
 *
 * Las tarjetas son blancas y sólidas a propósito: la regla global de globals.css convierte en vidrio
 * todo `bg-white rounded-* border`, y en un formulario largo el vidrio translúcido baja el contraste y
 * obliga al navegador a desenfocar cada tarjeta. Por eso aquí se usa `bg-[#ffffff]`.
 */
export const ui = {
  /** Tarjeta de contenido. */
  card: "min-w-0 rounded-[22px] border border-[#dce3e8] bg-[#ffffff] p-5 shadow-[0_1px_2px_rgba(13,27,42,0.05)] sm:p-6",
  cardTitle: "font-display text-[16px] font-bold tracking-[-0.2px] text-[#0d1b2a]",
  cardHint: "mt-0.5 text-[13px] leading-snug text-[#4a5c6d]",

  /** Etiqueta de un campo: normal (sin mayúsculas), oscura y legible. */
  label: "text-[13.5px] font-medium leading-snug text-[#0d1b2a]",
  help: "text-[12.5px] leading-snug text-[#4a5c6d]",

  input:
    "h-11 w-full rounded-xl border border-[#c3ced6] bg-white px-3.5 text-[14.5px] text-[#0d1b2a] placeholder:text-[#8c9aa8] transition-[border-color,box-shadow] duration-150 hover:border-[#8c9aa8] focus:border-[#50c9d5] focus:outline-none focus:ring-[3px] focus:ring-[#50c9d5]/20 disabled:bg-[#f4f7f9] disabled:text-[#4a5c6d]",
  textarea:
    "w-full resize-none rounded-xl border border-[#c3ced6] bg-white px-3.5 py-2.5 text-[14.5px] leading-relaxed text-[#0d1b2a] placeholder:text-[#8c9aa8] transition-[border-color,box-shadow] duration-150 hover:border-[#8c9aa8] focus:border-[#50c9d5] focus:outline-none focus:ring-[3px] focus:ring-[#50c9d5]/20 disabled:bg-[#f4f7f9] disabled:text-[#4a5c6d]",

  /** Opción en píldora (listas, casillas, atajos). */
  option: (on: boolean) =>
    `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 py-1 text-left text-[13.5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed ${
      on
        ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]"
        : "border-[#c3ced6] bg-white text-[#1f3142] hover:border-[#50c9d5] hover:bg-[#eef9fa]"
    }`,
  /** Atajo de texto ("+ Sin alergias conocidas"). */
  quick:
    "inline-flex items-center gap-1 rounded-full border border-dashed border-[#8c9aa8] bg-white px-3 py-1 text-[12.5px] font-medium text-[#1f3142] transition-colors hover:border-[#50c9d5] hover:bg-[#eef9fa] hover:text-[#17656c]",
  /** Botón secundario chico, con acento. */
  soft:
    "inline-flex items-center gap-1.5 rounded-full border border-[#50c9d5]/50 bg-[#eef9fa] px-3.5 py-1.5 text-[13px] font-semibold text-[#17656c] transition-colors hover:border-[#50c9d5] hover:bg-[#d9f4f6] disabled:opacity-50",
};
