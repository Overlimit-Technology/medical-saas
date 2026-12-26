import type { Metadata } from "next";
import { brandCss } from "@/lib/brandColor";
import { LandingPagesService } from "@/server/landing/LandingPagesService";
import LandingView from "@/presentation/landing/LandingView";
import { LandingCta, LandingVisit } from "./LandingTracking";

export const dynamic = "force-dynamic";

type Data = Awaited<ReturnType<typeof LandingPagesService.getPublic>>;

async function load(slug: string): Promise<Data> {
  try {
    return await LandingPagesService.getPublic(slug);
  } catch {
    return null;
  }
}

/** Título, descripción e imagen para la vista previa del enlace en WhatsApp, Instagram o un correo. */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) return { title: "Página no disponible", robots: { index: false, follow: false } };
  const hero = data.blocks.find((b) => b.kind === "hero");
  const title = `${data.title} · ${data.clinic.name}`;
  const description = (hero?.kind === "hero" && hero.subtitle ? hero.subtitle : `Información de ${data.clinic.name}.`).replace(/\s+/g, " ").slice(0, 180);
  const image = hero?.kind === "hero" ? hero.imageUrl : null;
  return { title, description, robots: { index: false, follow: false }, openGraph: { title, description, type: "website", ...(image ? { images: [{ url: image }] } : {}) } };
}

/** F-048 · Landing armada con el editor de bloques. Solo existe mientras está publicada. */
export default async function PublicLandingPage(
  props: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) {
    return (
      <div className="min-h-screen bg-surface-2">
        <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
          <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">Esta página no está disponible. Revisa el enlace o pregúntale a la clínica.</p>
        </main>
      </div>
    );
  }
  const css = brandCss(data.clinic.brandColor);
  const ref = typeof searchParams.ref === "string" ? searchParams.ref.slice(0, 40) : null;
  return (
    <div className="min-h-screen bg-surface-2">
      {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <LandingVisit slug={params.slug} source={ref} />
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-8">
        <LandingView
          blocks={data.blocks}
          clinic={data.clinic}
          renderCta={({ href, className, children, external }) => {
            // La reserva online recibe el canal de origen, igual que desde una promoción.
            const target = ref && href.startsWith("/reservar/") ? `${href}?ref=${encodeURIComponent(ref)}` : href;
            return (
              <LandingCta slug={params.slug} source={ref} href={target} className={className} external={external}>
                {children}
              </LandingCta>
            );
          }}
        />
      </main>
    </div>
  );
}
