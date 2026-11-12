/** Últimos 12 meses (el actual primero) como opciones "AAAA-MM" → "Noviembre de 2026". */
export function monthOptions(now = new Date()) {
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < 12; i++) {
    const x = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(x);
    out.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
  }
  return out;
}
