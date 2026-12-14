import type { ReactNode } from "react";
import { CalendarCheck, Check, MessageCircle, Phone, Quote, ExternalLink } from "lucide-react";
import { ctaHref, type LandingBlock } from "@/lib/landing/landingBlocks";

/**
 * F-048 · Dibuja los bloques de una landing. Lo usan la página pública (/l/<slug>) y la vista previa del editor, así
 * se ven igual. Todo el texto va como texto (React lo escapa): nunca se interpreta HTML.
 */

export type LandingClinic = { name: string; city: string | null; phone: string | null; whatsapp: string | null; logoUrl: string | null; bookingUrl: string | null };

type CtaRender = (input: { href: string; className: string; children: ReactNode; external: boolean }) => ReactNode;

function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https:\/\/[^\s]+)/g).map((part, i) =>
        /^https:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-accent-strong underline underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

const CTA_ICON = { booking: CalendarCheck, whatsapp: MessageCircle, phone: Phone, url: ExternalLink } as const;
const CTA_MISSING = {
  booking: "la reserva online no está activada",
  whatsapp: "la clínica no tiene teléfono registrado",
  phone: "la clínica no tiene teléfono registrado",
  url: "falta el enlace",
} as const;

export default function LandingView({ blocks, clinic, preview = false, renderCta }: { blocks: LandingBlock[]; clinic: LandingClinic; preview?: boolean; renderCta?: CtaRender }) {
  const cta: CtaRender =
    renderCta ??
    (({ href, className, children, external }) => (
      <a href={href} className={className} {...(external || preview ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {children}
      </a>
    ));

  return (
    <div className="flex flex-col gap-4">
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

      {blocks.map((b, i) => {
        const key = `${b.kind}-${i}`;
        switch (b.kind) {
          case "hero":
            return (
              <section key={key} className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
                {b.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.imageUrl} alt="" className="aspect-[5/2] w-full object-cover" />
                ) : null}
                <div className="p-6 max-sm:p-5">
                  {i === 0 ? (
                    <h1 className="text-[28px] font-bold leading-tight tracking-tight text-ink">{b.title}</h1>
                  ) : (
                    <h2 className="text-[24px] font-bold leading-tight tracking-tight text-ink">{b.title}</h2>
                  )}
                  {b.subtitle ? <p className="mt-2 whitespace-pre-line text-[16px] leading-relaxed text-ink-2">{b.subtitle}</p> : null}
                </div>
              </section>
            );
          case "text":
            return (
              <section key={key} className="rounded-3xl border border-line bg-surface p-6 shadow-sm max-sm:p-5">
                {b.title ? <h2 className="mb-2 text-[19px] font-semibold text-ink">{b.title}</h2> : null}
                <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">
                  <Linkified text={b.body} />
                </p>
              </section>
            );
          case "benefits":
            return (
              <section key={key} className="rounded-3xl border border-line bg-surface p-6 shadow-sm max-sm:p-5">
                {b.title ? <h2 className="mb-3 text-[19px] font-semibold text-ink">{b.title}</h2> : null}
                <ul className="flex flex-col gap-2.5">
                  {b.items.map((item, j) => (
                    <li key={j} className="flex items-start gap-2.5 text-[15px] text-ink">
                      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-on-accent">
                        <Check className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </section>
            );
          case "image":
            if (!b.url) {
              return preview ? (
                <p key={key} className="rounded-2xl border border-dashed border-line bg-surface px-4 py-6 text-center text-[13px] text-ink-3">
                  Sube una imagen para este bloque.
                </p>
              ) : null;
            }
            return (
              <figure key={key} className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.url} alt={b.caption} className="w-full object-cover" />
                {b.caption ? <figcaption className="px-5 py-3 text-[13px] text-ink-2">{b.caption}</figcaption> : null}
              </figure>
            );
          case "faq":
            return (
              <section key={key} className="rounded-3xl border border-line bg-surface p-6 shadow-sm max-sm:p-5">
                {b.title ? <h2 className="mb-3 text-[19px] font-semibold text-ink">{b.title}</h2> : null}
                <div className="flex flex-col divide-y divide-line">
                  {b.items.map((item, j) => (
                    <details key={j} className="group py-3" open={preview && j === 0}>
                      <summary className="cursor-pointer list-none text-[15px] font-medium text-ink marker:hidden">
                        <span className="mr-2 inline-block text-accent-strong transition group-open:rotate-90">›</span>
                        {item.q}
                      </summary>
                      <p className="mt-2 whitespace-pre-line pl-5 text-[14px] leading-relaxed text-ink-2">{item.a}</p>
                    </details>
                  ))}
                </div>
              </section>
            );
          case "testimonial":
            return (
              <figure key={key} className="rounded-3xl border border-line bg-surface-2 p-6 max-sm:p-5">
                <Quote className="h-6 w-6 text-accent-strong" aria-hidden />
                <blockquote className="mt-2 whitespace-pre-line text-[16px] italic leading-relaxed text-ink">{b.quote}</blockquote>
                {b.author ? <figcaption className="mt-2 text-[13px] font-medium text-ink-2">— {b.author}</figcaption> : null}
              </figure>
            );
          case "cta": {
            const href = ctaHref(b, clinic);
            const Icon = CTA_ICON[b.target];
            if (!href) {
              return preview ? (
                <p key={key} className="rounded-2xl border border-dashed border-warning/50 bg-warning-soft px-4 py-3 text-[13px] text-warning">
                  El botón «{b.label}» no se mostrará: {CTA_MISSING[b.target]}.
                </p>
              ) : null;
            }
            return (
              <section key={key} className="flex flex-col items-center gap-2">
                {cta({
                  href,
                  external: b.target === "url" || b.target === "whatsapp",
                  className: "inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95",
                  children: (
                    <>
                      <Icon className="h-5 w-5" aria-hidden /> {b.label}
                    </>
                  ),
                })}
                {b.note ? <p className="text-center text-[13px] text-ink-2">{b.note}</p> : null}
              </section>
            );
          }
        }
      })}
    </div>
  );
}
