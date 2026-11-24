"use client";

import { Receipt } from "lucide-react";
import type { ChargeRowDto, PaymentRowDto } from "@/server/super-admin/gestion/dto";
import { clp } from "../../dashboard/format";
import { Modal, btnGhost } from "../../dashboard/ui";
import ChargeStatusBadge from "../ChargeStatusBadge";
import { ErrorBox, InfoList, LoadingRows, useApiData } from "../GestionUi";
import { PAYMENT_METHOD_LABEL, chileDate, chileDateTime, periodLabel } from "../labels";
import { DialogIntro } from "./DialogParts";

const RECEIPT_TEXT: Record<string, string> = {
  ENVIADO: "Enviado por correo",
  SIMULADO: "Simulado (en este entorno no se envían correos)",
  FALLIDO: "No se pudo enviar",
};

// "Ver comprobante": detalle de los pagos registrados para un cobro (quien lo registro, metodo, referencia y correo).
export default function PaymentReceiptDialog({ charge, onClose }: { charge: ChargeRowDto; onClose: () => void }) {
  const { data, error, loading, reload } = useApiData<{ charges: ChargeRowDto[]; payments: PaymentRowDto[] }>(
    `/api/super-admin/clinics/${encodeURIComponent(charge.clinicId)}/charges`
  );
  const payments = data?.payments.filter((p) => p.chargeId === charge.id) ?? [];

  return (
    <Modal title={`Comprobante · ${charge.clinicName}`} onClose={onClose} wide>
      <div className="space-y-4">
        <DialogIntro icon={Receipt}>
          Cobro de <b className="text-ink">{periodLabel(charge.period)}</b>
          {charge.planName ? ` (plan ${charge.planName})` : ""} por <b className="text-ink">{clp(charge.amount)}</b>, con vencimiento el{" "}
          {chileDate(charge.dueDate)}. <ChargeStatusBadge status={charge.status} partial={charge.paidAmount > 0 && charge.paidAmount < charge.amount} />
        </DialogIntro>
        {error ? (
          <ErrorBox message={error} onRetry={reload} />
        ) : loading && !data ? (
          <LoadingRows rows={3} label="Cargando pagos" />
        ) : payments.length === 0 ? (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink-2">Este cobro no tiene pagos registrados.</p>
        ) : (
          <ul className="space-y-3">
            {payments.map((p) => (
              <li key={p.id} className="rounded-xl border border-line bg-white/70 px-4 py-2">
                <InfoList
                  items={[
                    { label: "Monto", value: clp(p.amount) },
                    { label: "Fecha del pago", value: chileDate(p.paidAt) },
                    { label: "Método", value: PAYMENT_METHOD_LABEL[p.method] },
                    ...(p.reference ? [{ label: "Referencia", value: p.reference }] : []),
                    { label: "Registrado por", value: `${p.recordedByEmail}${p.source === "MANUAL" ? " (manual)" : ""}` },
                    { label: "Comprobante", value: p.receiptEmailStatus ? RECEIPT_TEXT[p.receiptEmailStatus] ?? p.receiptEmailStatus : "No se pidió" },
                    ...(p.note ? [{ label: "Nota", value: p.note }] : []),
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
        {charge.paidAt && <p className="text-xs text-ink-2">Cobro pagado completo el {chileDateTime(charge.paidAt)}.</p>}
        <div className="flex justify-end">
          <button type="button" className={btnGhost} onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
