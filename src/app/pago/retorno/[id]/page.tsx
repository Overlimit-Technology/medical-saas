import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatCLP } from "@/lib/format/clp";
import { PAYMENT_STATUS_LABEL, type PaymentStatus } from "@/lib/payments/rules";
import { syncPayment } from "@/server/payments/PaymentService";

export const dynamic = "force-dynamic";

const safePath = (p: string | undefined) => (p && p.startsWith("/") && !p.startsWith("//") ? p : "/");

/** 3.1 · Vuelta del paciente desde el checkout: consulta el estado (por si el webhook aún no llega) y lo muestra. */
export default async function PagoRetorno(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ volver?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const exists = await prisma.payment.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!exists) notFound();
  const payment = (await syncPayment(params.id).catch(() => null)) ?? (await prisma.payment.findUnique({ where: { id: params.id } }));
  if (!payment) notFound();
  const status = payment.status as PaymentStatus;
  const ok = status === "APPROVED";
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <p className={`text-[12px] font-semibold uppercase tracking-wide ${ok ? "text-emerald-700" : status === "PENDING" ? "text-amber-700" : "text-rose-700"}`}>{PAYMENT_STATUS_LABEL[status]}</p>
      <h1 className="font-display text-[26px] font-bold text-slate-900">{ok ? "¡Pago recibido!" : status === "PENDING" ? "Tu pago está en proceso" : "El pago no se completó"}</h1>
      <p className="text-slate-700">
        {payment.title || "Pago"} · <b className="tabular-nums">{formatCLP(payment.amount)}</b>
      </p>
      <p className="text-sm text-slate-600">
        {ok ? "Te enviamos el comprobante por correo." : status === "PENDING" ? "Te avisaremos por correo cuando se confirme." : "No se hizo ningún cargo. Puedes intentarlo de nuevo o pagar en recepción."}
      </p>
      <Link href={safePath(searchParams.volver ?? payment.returnUrl ?? undefined)} className="mt-2 inline-flex w-fit rounded-full bg-[#50C9D5] px-5 py-2.5 font-semibold text-slate-900">
        Volver
      </Link>
    </main>
  );
}
