"use client";

import { useEffect, useState } from "react";
import SalePanel, { type SalePrefill } from "./SalePanel";

/**
 * Cobrar una cita desde cualquier pantalla (Agenda, Inicio, ficha, panel de recepción).
 * Abre el panel de cobro de la Caja con la cita, el paciente y su tratamiento ya puestos.
 */
export default function ChargePanel({ appointmentId, onClose, onCharged }: { appointmentId: string | null; onClose: () => void; onCharged?: () => void }) {
  const [prefill, setPrefill] = useState<SalePrefill | null>(null);

  useEffect(() => {
    if (!appointmentId) return setPrefill(null);
    let alive = true;
    setPrefill({ appointmentId });
    fetch(`/api/caja/citas/${appointmentId}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive || !j?.ok) return;
        const a = j.item as { patient: { id?: string; firstName: string; lastName: string }; doctorId?: string | null; paymentEntry: { treatment: { id: string } } | null; treatment: { id: string } | null; treatmentPlan: { treatments: Array<{ id: string }> } | null };
        setPrefill({
          appointmentId,
          patientId: a.patient.id ?? null,
          patientName: `${a.patient.firstName} ${a.patient.lastName}`.trim(),
          doctorId: a.doctorId ?? null,
          treatmentId: a.paymentEntry?.treatment.id ?? a.treatment?.id ?? a.treatmentPlan?.treatments[0]?.id ?? null,
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [appointmentId]);

  return <SalePanel open={Boolean(appointmentId)} prefill={prefill} onClose={onClose} onDone={onCharged} />;
}
