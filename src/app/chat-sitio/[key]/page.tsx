import type { Metadata } from "next";
import { headers } from "next/headers";
import { WebChatService } from "@/server/webchat/WebChatService";
import { originAllowed } from "@/lib/webchat/webChatRules";
import WebChatWindow from "@/presentation/webchat/WebChatWindow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Chat", robots: { index: false, follow: false } };

/** Ventana del chat del sitio de la clínica. Se abre dentro del botón que agrega el script del sitio. */
export default async function WebChatPage(props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const config = await WebChatService.publicConfig(params.key).catch(() => null);
  // Se abre dentro de un iframe: el Referer es la página de la clínica. Abierta directo, no hay Referer.
  const referer = (await headers()).get("referer");
  const fromOtherSite = referer && new URL(referer).host !== (await headers()).get("host");
  const allowed = config && (!fromOtherSite || originAllowed(config.allowedOrigins, referer));
  if (!config || !allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-6">
        <p className="max-w-xs text-center text-[15px] text-slate-600">El chat no está disponible en este momento. Puedes contactar a la clínica por teléfono o correo.</p>
      </main>
    );
  }
  return <WebChatWindow chatKey={params.key} clinicName={config.clinicName} title={config.title} greeting={config.greeting} color={config.color} />;
}
