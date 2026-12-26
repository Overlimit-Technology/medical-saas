/** Hasta cuándo puede el paciente cancelar o cambiar su hora sin llamar, con el plazo que puso la clínica. */
export function deadlineText(rules: { cancelHours: number; rescheduleHours: number }) {
  const until = (h: number) => (h <= 0 ? "hasta que empiece" : `hasta ${h} ${h === 1 ? "hora" : "horas"} antes`);
  if (rules.cancelHours === rules.rescheduleHours) return `Puedes cancelarla o cambiarla en «Mis citas» ${until(rules.cancelHours)}.`;
  return `Puedes cancelarla en «Mis citas» ${until(rules.cancelHours)}, y cambiarla ${until(rules.rescheduleHours)}.`;
}
