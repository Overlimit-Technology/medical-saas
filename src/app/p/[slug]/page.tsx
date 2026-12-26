import type { Metadata } from "next";
import { CalendarCheck, Clock, Phone, Sparkles } from "lucide-react";
import { brandCss } from "@/lib/brandColor";
import { longDateLabel } from "@/lib/events/format";
import { PromotionsService } from "@/server/promotions/PromotionsService";
import { PromotionCta, PromotionView } from "./PromotionTracking";

export const dynamic = "force-dynamic";

type Data = Awaited<ReturnType<typeof PromotionsService.getPublic>>;

async function load(slug: string): Promise<Data | null> {
  try {
    return await PromotionsService.getPublic(slug);
  } catch {
    return null;
  }
}

/** Título, descripción e imagen para la vista previa del link en WhatsApp, Instagram o un correo. */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) return { title: "Promoción", robots: { index: false, follow: false } };
  const title = `${data.promotion.highlight ? `${data.promotion.highlight} · ` : ""}${data.promotion.title} · ${data.clinic.name}`;
  const description = (data.promotion.description || `Promoción de ${data.clinic.name}.`).replace(/\s+/g, " ").slice(0, 180);
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website", ...(data.promotion.coverUrl ? { images: [{ url: data.promotion.coverUrl }] } : {}) },
  };
}

function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-accent-strong underline underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/** Página pública de una promoción: imagen, lo que se destaca, vigencia y el botón a la reserva online. */
export default async function PublicPromotionPage(
  props: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await load(params.slug);
  if (!data) {
    return (
      <div className="min-h-screen bg-surface-2">
        <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
          <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">No encontramos esta promoción. Revisa el enlace o pregúntale a la clínica.</p>
        </main>
      </div>
    );
  }
  const { promotion, clinic } = data;
  const css = brandCss(clinic.brandColor);
  const ref = typeof searchParams.ref === "string" ? searchParams.ref.slice(0, 40) : null;
  const cta = promotion.ctaUrl ? (promotion.ctaIsBooking && ref ? `${promotion.ctaUrl}?ref=${encodeURIComponent(ref)}` : promotion.ctaUrl) : null;

  return (
    <div className="min-h-screen bg-surface-2">
      {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <PromotionView slug={params.slug} source={ref} />
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
        <div className="flex items-center gap-2.5">
          {clinic.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={clinic.logoUrl} alt="" className="h-9 w-9 rounded-full bg-surface object-contain p-1 shadow-sm" />
          ) : (
            <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-[13px] font-bold text-on-accent">{clinic.name.slice(0, 1)}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-ink">{clinic.name}</p>
            {clinic.city ? <p className="truncate text-[12px] text-ink-3">{clinic.city}</p> : null}
          </div>
        </div>

        <article className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
          {promotion.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={promotion.coverUrl} alt="" className="aspect-[5/2] w-full object-cover" />
          ) : null}
          <div className="p-6 max-sm:p-5">
            {promotion.highlight ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[15px] font-bold text-on-accent">
                <Sparkles className="h-4 w-4" /> {promotion.highlight}
              </span>
            ) : null}
            <h1 className="mt-3 text-[26px] font-bold leading-tight tracking-tight text-ink">{promotion.title}</h1>
            {promotion.validUntil ? (
              <p className="mt-2 flex items-center gap-1.5 text-[14px] font-medium text-ink-2">
                <Clock className="h-4 w-4 text-ink-3" />
                {promotion.over ? "Esta promoción ya terminó" : `Válida hasta el ${longDateLabel(new Date(promotion.validUntil))}`}
              </p>
            ) : promotion.over ? (
              <p className="mt-2 text-[14px] font-medium text-ink-2">Esta promoción ya terminó.</p>
            ) : null}
            {promotion.description ? (
              <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink">
                <Linkified text={promotion.description} />
              </p>
            ) : null}

            {!promotion.over ? (
              cta ? (
                <PromotionCta
                  slug={params.slug}
                  source={ref}
                  href={cta}
                  className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95"
                >
                  <CalendarCheck className="h-5 w-5" /> {promotion.ctaIsBooking ? "Reservar hora" : "Quiero esta promoción"}
                </PromotionCta>
              ) : clinic.phone ? (
                <a
                  href={`tel:${clinic.phone.replace(/\s/g, "")}`}
                  className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95"
                >
                  <Phone className="h-5 w-5" /> Llamar a {clinic.name}
                </a>
              ) : (
                <p className="mt-6 rounded-2xl bg-surface-2 px-4 py-3 text-center text-[14px] text-ink-2">
                  Para tomarla, escríbele o llama a {clinic.name}.
                </p>
              )
            ) : null}
          </div>
        </article>
      </main>
    </div>
  );
}
