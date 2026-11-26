/**
 * Símbolo de Zensya pintado con el color de marca (token --rd-accent): con el turquesa por defecto
 * se ve igual que el logo original, y si la clínica elige otro color, lo sigue.
 */
export default function BrandSymbol({ size, className = "" }: { size: number; className?: string }) {
  const mask = "url(/portal/zensya-logo.svg) center / contain no-repeat";
  return (
    <span
      role="img"
      aria-label="Zensya"
      className={`block shrink-0 bg-accent ${className}`}
      style={{ width: size, height: Math.round((size * 89) / 90), WebkitMask: mask, mask }}
    />
  );
}
