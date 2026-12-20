import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import PaymentsSettings from "@/presentation/payments/PaymentsSettings";

export const metadata = { title: "Pagos en línea · Configuración · Zensya" };

/** 3.1 · Configuración › Pagos: conectar Mercado Pago (y luego Klap). Solo administración. */
export default async function PagosPage({ searchParams }: { searchParams: { ok?: string; error?: string } }) {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <PaymentsSettings ok={searchParams.ok ?? null} error={searchParams.error ?? null} />;
}
