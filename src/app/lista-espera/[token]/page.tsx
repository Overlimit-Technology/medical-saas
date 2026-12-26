import type { Metadata } from "next";
import { WaitlistError, WaitlistService } from "@/server/waitlist/WaitlistService";
import WaitlistOfferPanel from "./WaitlistOfferPanel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hora disponible", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** PA16 · Página del enlace de la oferta: la persona en lista de espera toma o rechaza la hora que se liberó. */
export default async function WaitlistOfferPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = decodeURIComponent(params.token);
  let data: Awaited<ReturnType<typeof WaitlistService.publicOffer>> | null = null;
  let error: string | null = null;
  try {
    data = await WaitlistService.publicOffer(token);
  } catch (e) {
    error = e instanceof WaitlistError ? e.message : "Este enlace no es válido.";
  }

  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4 py-10">
        <div className="w-full rounded-3xl border border-line bg-surface p-7 shadow-sm">
          {!data ? <p className="text-center text-[15px] text-ink">{error}</p> : <WaitlistOfferPanel token={token} offer={data} />}
        </div>
      </main>
    </div>
  );
}
