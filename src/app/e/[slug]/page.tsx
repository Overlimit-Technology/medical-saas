import type { Metadata } from "next";
import { brandCss } from "@/lib/brandColor";
import { EventsService } from "@/server/events/EventsService";
import PublicEvent, { type PublicEventData } from "@/presentation/events/PublicEvent";

export const dynamic = "force-dynamic";

async function load(slug: string): Promise<PublicEventData | null> {
  try {
    return (await EventsService.getPublic(slug)) as PublicEventData;
  } catch {
    return null;
  }
}

/** Título, descripción y portada para la vista previa del link en WhatsApp, Instagram o un correo. */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) return { title: "Evento", robots: { index: false, follow: false } };
  const title = `${data.event.title} · ${data.clinic.name}`;
  const description = (data.event.description || `Inscríbete en ${data.event.title}, en ${data.clinic.name}.`).replace(/\s+/g, " ").slice(0, 180);
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      type: "website",
      ...(data.event.coverUrl ? { images: [{ url: data.event.coverUrl, width: 1600, height: 640 }] } : {}),
    },
  };
}

export default async function PublicEventPage(
  props: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) {
    return (
      <div className="min-h-screen bg-surface-2">
        <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
          <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">No encontramos este evento. Revisa el enlace o pregúntale a la clínica.</p>
        </main>
      </div>
    );
  }
  const css = brandCss(data.clinic.brandColor);
  const source = typeof searchParams.ref === "string" ? searchParams.ref.slice(0, 40) : null;
  return (
    <div className="min-h-screen bg-surface-2">
      {/* El color de la clínica también en su página de inscripción. */}
      {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <PublicEvent slug={params.slug} data={data} source={source} />
    </div>
  );
}
