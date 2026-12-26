import { notFound, redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { paymentReceipt } from "@/server/billing/SubscriptionBillingService";
import Link from "next/link";
import PrintButton from "@/presentation/billing/PrintButton";

export const metadata = { title: "Comprobante de pago · Zensya" };
export const dynamic = "force-dynamic";

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const date = (d: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(d);
const METHOD: Record<string, string> = { CARD: "Tarjeta (Flow)", TRANSFER: "Transferencia", CASH: "Efectivo", OTHER: "Otro" };

/** 3.5 · Comprobante de un pago de la suscripción (imprimible). Solo administración de la propia sede. */
export default async function ReceiptPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  const p = await paymentReceipt(session.clinicId, params.id);
  if (!p) notFound();
  const lines = (Array.isArray(p.charge?.lines) ? p.charge?.lines : []) as Array<{ label: string; netClp: number }>;
  return (
    <main className="mx-auto my-8 w-full max-w-2xl rounded-3xl bg-white p-8 text-slate-900 shadow-sm print:my-0 print:shadow-none">
      <Link href="/configuracion/plan" className="mb-4 inline-flex text-[13px] font-semibold text-accent-strong hover:underline print:hidden">
        ← Volver al plan
      </Link>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-display text-[22px] font-bold">Comprobante de pago</p>
          <p className="text-sm text-slate-500">Suscripción a Zensya</p>
        </div>
        <PrintButton />
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        <dt className="text-slate-500">Clínica</dt>
        <dd>{p.clinic.name}{p.clinic.taxId ? ` · RUT ${p.clinic.taxId}` : ""}</dd>
        <dt className="text-slate-500">Fecha de pago</dt>
        <dd>{date(p.paidAt)}</dd>
        <dt className="text-slate-500">Forma de pago</dt>
        <dd>{METHOD[p.method] ?? p.method}{p.reference ? ` · ref. ${p.reference}` : ""}</dd>
        {p.charge ? (
          <>
            <dt className="text-slate-500">Período</dt>
            <dd>{p.charge.period.slice(0, 7)}{p.charge.planName ? ` · Plan ${p.charge.planName}` : ""}</dd>
          </>
        ) : null}
        <dt className="text-slate-500">N.º de comprobante</dt>
        <dd className="font-mono text-xs">{p.id}</dd>
        {p.charge?.invoiceRef ? (
          <>
            <dt className="text-slate-500">Factura</dt>
            <dd>{p.charge.invoiceRef}</dd>
          </>
        ) : null}
      </dl>
      {lines.length ? (
        <table className="mt-6 w-full text-sm">
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1.5">{l.label}</td>
                <td className="py-1.5 text-right tabular-nums">{clp(l.netClp)}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-100 text-slate-600">
              <td className="py-1.5">IVA (19 %)</td>
              <td className="py-1.5 text-right tabular-nums">{clp(p.charge?.ivaClp ?? 0)}</td>
            </tr>
          </tbody>
        </table>
      ) : null}
      <p className="mt-4 flex justify-between border-t border-slate-200 pt-3 text-base font-semibold">
        <span>Monto pagado</span>
        <span className="tabular-nums">{clp(Number(p.amount))}</span>
      </p>
      <p className="mt-6 text-xs text-slate-500">Este comprobante no reemplaza la factura. La factura la emite Flow o el equipo de Zensya según la forma de pago.</p>
    </main>
  );
}
