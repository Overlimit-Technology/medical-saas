import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatCLP } from "@/lib/format/clp";
import { simulatedAllowed } from "@/server/payments/connections";
import SimulatedCheckout from "@/presentation/payments/SimulatedCheckout";

export const dynamic = "force-dynamic";

/** 3.1 · Página de pago del modo de prueba (reemplaza al checkout real en desarrollo). */
export default async function PagoSimulado(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!simulatedAllowed()) notFound();
  const payment = await prisma.payment.findUnique({ where: { id: params.id }, select: { id: true, amount: true, title: true, status: true } });
  if (!payment) notFound();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-amber-700">Modo de prueba · no se cobra dinero</p>
      <h1 className="font-display text-[26px] font-bold text-slate-900">{payment.title || "Pago"}</h1>
      <p className="text-[32px] font-bold tabular-nums text-slate-900">{formatCLP(payment.amount)}</p>
      <SimulatedCheckout id={payment.id} disabled={payment.status !== "PENDING"} />
    </main>
  );
}
