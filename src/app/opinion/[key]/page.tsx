import type { Metadata } from "next";
import { ReviewGateService } from "@/server/crm/ReviewGateService";
import OpinionGate from "@/presentation/crm/opinion/OpinionGate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tu opinión", robots: { index: false, follow: false } };

/** Puerta de reseñas (D-186): califica primero; de 4 a 5 va a Google, de 1 a 3 queda en privado. */
export default async function OpinionPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const info = await ReviewGateService.publicInfo(params.key).catch(() => null);
  return <OpinionGate clave={params.key} clinicName={info?.clinicName ?? null} googleUrl={info?.googleUrl ?? null} />;
}
