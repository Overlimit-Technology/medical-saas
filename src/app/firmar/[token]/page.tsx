import type { Metadata } from "next";
import { ConsentError, ConsentRequestService } from "@/server/consents/ConsentRequestService";
import ConsentSigningFlow, { type ConsentPublicInfo } from "@/presentation/consents/ConsentSigningFlow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Firmar consentimiento", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** PA04 · Página del enlace para firmar un consentimiento desde el celular. */
export default async function SignConsentPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = decodeURIComponent(params.token);
  let info: ConsentPublicInfo | null = null;
  let error: string | null = null;
  try {
    info = await ConsentRequestService.publicInfo(token);
  } catch (e) {
    error = e instanceof ConsentError ? e.message : "Este enlace no es válido.";
  }
  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-xl items-start px-4 py-8 sm:items-center">
        <div className="w-full rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
          {info ? <ConsentSigningFlow token={token} info={info} /> : <p className="text-center text-[15px] text-ink">{error}</p>}
        </div>
      </main>
    </div>
  );
}
