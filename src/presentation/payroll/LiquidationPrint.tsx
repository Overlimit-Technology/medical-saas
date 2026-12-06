import Link from "next/link";
import { ADJUSTMENT_KIND_LABEL } from "@/lib/professional-payouts/liquidation";
import type { liquidationDocument } from "@/server/professional-payouts/PayrollService";
import PrintButton from "./PrintButton";

type Doc = Awaited<ReturnType<typeof liquidationDocument>>;

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dateText = (iso: string) => new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" }).format(new Date(iso));
const INVOICE_STATUS: Record<string, string> = { PENDING: "por emitir", ISSUED: "emitida", PAID: "pagada", CANCELLED: "anulada" };

function Row({ label, value, strong, minus }: { label: string; value: number; strong?: boolean; minus?: boolean }) {
  return (
    <tr className={strong ? "font-semibold" : undefined}>
      <td className="py-1.5 pr-4">{label}</td>
      <td className="py-1.5 text-right tabular-nums">
        {minus && value ? "−" : ""}
        {clp(value)}
      </td>
    </tr>
  );
}

/** GC03 · Liquidación aprobada de un profesional, lista para imprimir o guardar en PDF. */
export default function LiquidationPrint({ doc, back }: { doc: Doc; back: { href: string; label: string } }) {
  const l = doc.liquidation;
  return (
    <article className="print-target mx-auto flex w-full max-w-[760px] flex-col gap-6 rounded-2xl bg-white p-8 text-[14px] text-ink shadow-card print:max-w-none print:p-0 print:shadow-none">
      <div className="no-print flex items-center justify-between gap-3 print:hidden">
        <Link href={back.href} className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
          ← {back.label}
        </Link>
        <PrintButton />
      </div>
      <header className="flex flex-col gap-1 border-b border-line pb-4">
        <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-3">Liquidación de honorarios</p>
        <h1 className="font-display text-2xl font-bold capitalize">{monthText(doc.month)}</h1>
        <p>
          {doc.clinic.name}
          {doc.clinic.taxId ? ` · RUT ${doc.clinic.taxId}` : ""}
        </p>
        <p>
          Profesional: <b>{doc.doctor.name}</b>
          {doc.doctor.rut ? ` · RUT ${doc.doctor.rut}` : ""}
        </p>
      </header>

      <table className="w-full">
        <tbody>
          <Row label={`Cobrado por ${doc.sessionCount} atenciones`} value={l.grossAmount} />
          {l.payMode === "SPLIT" ? (
            <Row label={`Retención de la clínica (${doc.clinicPercentage} %)`} value={l.clinicRetentionAmount} minus />
          ) : (
            <Row label="Parte de la clínica (según tus reglas de comisión)" value={l.clinicRetentionAmount} minus />
          )}
          <Row label={l.payMode === "SPLIT" ? "Honorarios base" : "Comisiones del mes"} value={l.commissionAmount} strong />
          {doc.adjustments
            .filter((a) => a.kind !== "ADVANCE")
            .map((a, i) => (
              <Row
                key={`a${i}`}
                label={`${ADJUSTMENT_KIND_LABEL[a.kind]}${a.mode === "PERCENT" ? ` (${a.value / 100} %)` : ""}: ${a.reason}`}
                value={a.amount}
                minus={a.kind === "DEDUCTION"}
              />
            ))}
          <Row label="Monto de la boleta de honorarios" value={l.invoiceAmount} strong />
          <Row label={`Retención SII (${doc.siiPercentage} %)`} value={l.siiRetentionAmount} minus />
          <Row label="Líquido de la boleta" value={l.liquidAmount} strong />
          {doc.adjustments
            .filter((a) => a.kind === "ADVANCE")
            .map((a, i) => (
              <Row key={`v${i}`} label={`Anticipo: ${a.reason}`} value={a.amount} minus />
            ))}
          <tr className="border-t border-line text-[16px] font-bold">
            <td className="pt-3">Total a pagar</td>
            <td className="pt-3 text-right tabular-nums">{clp(l.payableAmount)}</td>
          </tr>
        </tbody>
      </table>

      <footer className="flex flex-col gap-1 border-t border-line pt-4 text-[12.5px] text-ink-2">
        <p>Aprobada el {dateText(doc.approvedAt)}.</p>
        <p>
          Boleta de honorarios {INVOICE_STATUS[doc.invoice.status] ?? doc.invoice.status}
          {doc.invoice.number ? ` · N.º ${doc.invoice.number}` : ""}
          {doc.invoice.paidAt ? ` · pagada el ${dateText(doc.invoice.paidAt)}` : ""}.
        </p>
        <p>La boleta se emite por el monto de la boleta de honorarios; los anticipos ya pagados se descuentan del total a pagar.</p>
      </footer>
    </article>
  );
}
