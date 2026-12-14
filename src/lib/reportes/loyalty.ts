/**
 * F-044 · Indicadores de fidelización (reglas puras). Solo cuentan citas atendidas.
 * - Ticket promedio: lo cobrado en el período dividido por las atenciones realizadas.
 * - Recurrencia: de los pacientes atendidos en el período, qué % ya se había atendido antes.
 * - Retención: de los pacientes atendidos en el período anterior, qué % volvió en este.
 */

export function avgTicket(income: number, completed: number): number | null {
  return completed > 0 ? Math.round(income / completed) : null;
}

export function recurrenceRate(attended: number, returning: number): number | null {
  return attended > 0 ? Math.round((Math.min(returning, attended) / attended) * 100) : null;
}

export function retentionRate(previous: Iterable<string>, current: Iterable<string>): number | null {
  const prev = new Set(previous);
  if (!prev.size) return null;
  const cur = new Set(current);
  let back = 0;
  prev.forEach((id) => {
    if (cur.has(id)) back++;
  });
  return Math.round((back / prev.size) * 100);
}
