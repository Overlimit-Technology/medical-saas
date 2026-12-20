/**
 * Pesos chilenos con punto de miles, sin decimales: 59000 → «$59.000», -2000 → «-$2.000».
 * Se arma a mano para que el resultado no dependa de los datos de idioma del servidor o del navegador.
 */
export function formatCLP(amount: number): string {
  const n = Math.round(Number.isFinite(amount) ? amount : 0);
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${n < 0 ? "-" : ""}$${digits}`;
}

/** «$59.000 + IVA». */
export const formatCLPNet = (amount: number) => `${formatCLP(amount)} + IVA`;
