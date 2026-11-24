"use client";

import { useEffect } from "react";
import type { ChargeRowDto, PaymentRowDto } from "@/server/super-admin/gestion/dto";
import { EmptyState } from "../../SuperAdminPrimitives";
import { clp } from "../../dashboard/format";
import { btnPrimary } from "../../dashboard/ui";
import ChargeStatusBadge from "../ChargeStatusBadge";
import { ErrorBox, LoadingRows, Panel, tableHead, td, th, useApiData } from "../GestionUi";
import { PAYMENT_METHOD_LABEL, chileDate, periodLabel } from "../labels";

type Row =
  | { kind: "payment"; key: string; sortAt: string; payment: PaymentRowDto; charge: ChargeRowDto | null }
  | { kind: "charge"; key: string; sortAt: string; charge: ChargeRowDto };

const RECEIPT_TEXT: Record<string, string> = {
  ENVIADO: "Comprobante enviado",
  SIMULADO: "Comprobante simulado",
  FALLIDO: "Comprobante no enviado",
};

// Pestana Pagos: un solo historial con los pagos registrados y los cobros que siguen abiertos o fueron anulados.
export default function ClientPaymentsTab({
  clinicId,
  refreshKey,
  onRecordPayment,
}: {
  clinicId: string;
  refreshKey: number;
  onRecordPayment: () => void;
}) {
  const { data, error, loading, reload } = useApiData<{ charges: ChargeRowDto[]; payments: PaymentRowDto[] }>(
    `/api/super-admin/clinics/${encodeURIComponent(clinicId)}/charges`
  );

  useEffect(() => {
    if (refreshKey > 0) reload();
  }, [refreshKey, reload]);

  const rows: Row[] = [];
  if (data) {
    const byId = new Map(data.charges.map((c) => [c.id, c]));
    for (const p of data.payments) {
      rows.push({ kind: "payment", key: `p_${p.id}`, sortAt: p.paidAt, payment: p, charge: p.chargeId ? byId.get(p.chargeId) ?? null : null });
    }
    // Cobros abiertos (con su saldo si tienen pago parcial) y anulados; los pagados ya aparecen por sus pagos.
    const withPayments = new Set(data.payments.map((p) => p.chargeId));
    for (const c of data.charges) {
      if (c.status === "PAID" && withPayments.has(c.id)) continue;
      if (c.status !== "VOID" && c.paidAmount >= c.amount) continue;
      rows.push({ kind: "charge", key: `c_${c.id}`, sortAt: c.dueDate, charge: c });
    }
    rows.sort((a, b) => (a.sortAt < b.sortAt ? 1 : a.sortAt > b.sortAt ? -1 : 0));
  }

  return (
    <Panel
      title="Historial de pagos"
      description="Cuándo pagó, cuánto y cómo. Si pagó fuera del sistema, regístralo a mano."
      actions={
        <button type="button" className={btnPrimary} onClick={onRecordPayment}>
          Registrar pago manual
        </button>
      }
    >
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingRows label="Cargando pagos" />
      ) : rows.length === 0 ? (
        <EmptyState title="Sin cobros ni pagos todavía">
          Los cobros se generan solos cada mes para los clientes activos con precio. Los clientes en prueba no tienen cobros.
        </EmptyState>
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">Historial de pagos y cobros del cliente</caption>
            <thead className={tableHead}>
              <tr>
                <th scope="col" className={th}>Fecha de pago</th>
                <th scope="col" className={th}>Período</th>
                <th scope="col" className={`${th} text-right`}>Monto</th>
                <th scope="col" className={th}>Método</th>
                <th scope="col" className={th}>Estado</th>
                <th scope="col" className={th}>Registrado por</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) =>
                r.kind === "payment" ? (
                  <tr key={r.key}>
                    <td className={td}>{chileDate(r.payment.paidAt)}</td>
                    <td className={td}>{periodLabel(r.payment.period)}</td>
                    <td className={`${td} text-right tabular-nums`}>{clp(r.payment.amount)}</td>
                    <td className={td}>
                      {PAYMENT_METHOD_LABEL[r.payment.method]}
                      {r.payment.reference && <span className="block text-xs text-ink-2">Ref. {r.payment.reference}</span>}
                    </td>
                    <td className={td}>
                      {r.charge ? (
                        <ChargeStatusBadge status={r.charge.status} partial={r.charge.paidAmount < r.charge.amount} />
                      ) : (
                        <ChargeStatusBadge status="PAID" />
                      )}
                      {r.payment.receiptEmailStatus && (
                        <span className="mt-1 block text-xs text-ink-2">{RECEIPT_TEXT[r.payment.receiptEmailStatus] ?? r.payment.receiptEmailStatus}</span>
                      )}
                    </td>
                    <td className={td}>
                      <span className="block">{r.payment.recordedByEmail}</span>
                      <span className="block text-xs text-ink-2">{r.payment.source === "MANUAL" ? "Manual" : r.payment.source}</span>
                      {r.payment.note && <span className="block text-xs text-ink-2">{r.payment.note}</span>}
                    </td>
                  </tr>
                ) : (
                  <tr key={r.key} className={r.charge.status === "VOID" ? "text-ink-3" : ""}>
                    <td className={td}>{r.charge.paidAt ? chileDate(r.charge.paidAt) : "—"}</td>
                    <td className={td}>{periodLabel(r.charge.period)}</td>
                    <td className={`${td} text-right tabular-nums`}>
                      {clp(r.charge.amount - r.charge.paidAmount)}
                      {r.charge.paidAmount > 0 && <span className="block text-xs text-ink-2">saldo de {clp(r.charge.amount)}</span>}
                    </td>
                    <td className={td}>—</td>
                    <td className={td}>
                      <ChargeStatusBadge
                        status={r.charge.status}
                        suffix={
                          r.charge.status === "PENDING"
                            ? `(${chileDate(r.charge.dueDate, false)})`
                            : r.charge.status === "OVERDUE" && r.charge.daysOverdue
                              ? `(${r.charge.daysOverdue} d)`
                              : undefined
                        }
                      />
                    </td>
                    <td className={td}>—</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
