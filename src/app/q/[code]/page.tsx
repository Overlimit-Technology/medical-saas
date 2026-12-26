import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CaptureService } from "@/server/crm/CaptureService";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Enlace", robots: { index: false, follow: false } };

/** Enlace corto y QR (D-174): cuenta el escaneo y lleva al destino; si no se puede, lo explica. */
export default async function ShortLinkPage(props: { params: Promise<{ code: string }> }) {
  const params = await props.params;
  const code = params.code.toLowerCase().slice(0, 20);
  const result = await CaptureService.open(code).catch(() => ({ closed: "No pudimos abrir este enlace. Inténtalo de nuevo." }));
  if ("to" in result) redirect(result.to);
  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
        <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-[15px] text-ink">{result.closed}</p>
      </main>
    </div>
  );
}
