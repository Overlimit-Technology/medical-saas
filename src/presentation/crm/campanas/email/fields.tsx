"use client";

/** Campos de cada bloque del editor de correo y de los estilos generales (D-178). */
import { useEffect, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, MousePointerClick } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { FONTS, isCloudinaryUrl, safeUrl, type EmailBlock, type EmailStyles } from "@/lib/crm/emailDesign";
import { crmInput, Field, Section } from "../../ui";
import { ImageLibrary } from "./ImageLibrary";
import { ImageZonesEditor } from "./ImageZonesEditor";
import { RichTextField } from "./RichTextField";
import { ChipField, QuickLinks } from "./vars";

type Align = "left" | "center" | "right";

function AlignPicker({ value, onChange }: { value: Align; onChange: (v: Align) => void }) {
  const items: Array<[Align, typeof AlignLeft, string]> = [
    ["left", AlignLeft, "Izquierda"],
    ["center", AlignCenter, "Centro"],
    ["right", AlignRight, "Derecha"],
  ];
  return (
    <Field label="Alineación">
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {items.map(([v, Icon, label]) => (
          <button key={v} type="button" aria-label={label} aria-pressed={value === v} onClick={() => onChange(v)} className={cn("grid h-7 flex-1 place-items-center rounded-lg transition", value === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
    </Field>
  );
}

const textHint = <p className="text-[11.5px] leading-relaxed text-slate-400">Las etiquetas con fondo (como «Nombre del paciente») se cambian por los datos de cada persona al enviar.</p>;

type ImageBlock = Extract<EmailBlock, { type: "image" }>;

/** Imagen: subir o elegir, medir su tamaño real (para cortarla al enviar) y abrir el editor de zonas y botón. */
function ImageFields({ block: b, styles, onChange }: { block: ImageBlock; styles: EmailStyles; onChange: (b: EmailBlock) => void }) {
  const [zonesOpen, setZonesOpen] = useState(false);
  const latest = useRef(b);
  latest.current = b;
  const src = safeUrl(b.url);
  const sliceable = src ? isCloudinaryUrl(src) : false;

  useEffect(() => {
    if (!src) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      const cur = latest.current;
      if (alive && cur.url === b.url && (cur.natW !== img.naturalWidth || cur.natH !== img.naturalHeight)) onChange({ ...cur, natW: img.naturalWidth, natH: img.naturalHeight });
    };
    img.src = src;
    return () => {
      alive = false;
    };
    // Solo al cambiar la imagen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  const zonesOk = b.zones.filter((z) => safeUrl(z.url)).length;
  const summary = [zonesOk ? `${zonesOk} ${zonesOk === 1 ? "zona" : "zonas"} con enlace` : null, b.overlay?.label.trim() ? `botón «${b.overlay.label.trim()}» encima` : null].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-col gap-3">
      <ImageLibrary value={b.url} onPick={(url) => onChange({ ...b, url, natW: 0, natH: 0 })} />
      <Field label="Dirección de la imagen" hint="O pega el enlace público de la imagen (https://…)">
        <input className={crmInput} maxLength={1000} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value, natW: 0, natH: 0 })} />
      </Field>
      <Field label="Texto alternativo" hint="Se lee si el correo no muestra imágenes">
        <input className={crmInput} maxLength={200} value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
      </Field>

      <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3">
        <p className="text-[13px] font-bold text-slate-900">Botón y enlaces sobre la imagen</p>
        <p className="text-[12px] leading-relaxed text-slate-500">Para piezas ya diseñadas: pon un botón encima o marca partes de la imagen que lleven a distintos enlaces.</p>
        {summary ? <p className="text-[12px] font-semibold text-accent-strong">{summary}</p> : null}
        <button type="button" className={btnClass("quiet", "sm")} disabled={!src || !sliceable} onClick={() => setZonesOpen(true)}>
          <MousePointerClick className="h-4 w-4" /> {summary ? "Editar zonas y botón" : "Agregar zonas o botón"}
        </button>
        {src && !sliceable ? <p className="text-[11.5px] leading-relaxed text-amber-600">Sube la imagen con «Subir» o elígela de la Biblioteca para usar zonas y botón encima. Con un enlace externo, la imagen completa lleva a un solo enlace.</p> : null}
        {!src ? <p className="text-[11.5px] text-slate-400">Primero elige una imagen.</p> : null}
      </div>

      <Field label={b.zones.length ? "El resto de la imagen lleva a (opcional)" : "Al hacer clic, lleva a (opcional)"} hint="Por ejemplo tu reserva online (https://…)">
        <div>
          <input className={crmInput} maxLength={1000} value={b.link} placeholder="https://" onChange={(e) => onChange({ ...b, link: e.target.value })} />
          <QuickLinks onPick={(link) => onChange({ ...b, link })} />
        </div>
      </Field>
      <Field label="Botón bajo la imagen (opcional)" hint={b.link.trim() ? "Lleva al mismo enlace de la imagen" : "Escribe primero a dónde lleva la imagen"}>
        <ChipField ariaLabel="Botón bajo la imagen" maxLength={60} value={b.cta} placeholder="Ej.: Agendar hora" onChange={(cta) => onChange({ ...b, cta })} />
      </Field>
      <Field label={`Ancho: ${b.width}%`}>
        <input type="range" min={20} max={100} value={b.width} onChange={(e) => onChange({ ...b, width: Number(e.target.value) })} className="accent-[rgb(var(--rd-accent-strong))]" />
      </Field>
      <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
      {zonesOpen && src ? <ImageZonesEditor block={b} styles={styles} onChange={(nb) => onChange(nb)} onClose={() => setZonesOpen(false)} /> : null}
    </div>
  );
}

export function BlockFields({ block: b, styles, onChange }: { block: EmailBlock; styles: EmailStyles; onChange: (b: EmailBlock) => void }) {
  switch (b.type) {
    case "heading":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Título">
            <ChipField ariaLabel="Título" maxLength={200} value={b.text} onChange={(text) => onChange({ ...b, text })} />
          </Field>
          <Field label="Tamaño">
            <select className={crmInput} value={b.level} onChange={(e) => onChange({ ...b, level: Number(e.target.value) === 2 ? 2 : 1 })}>
              <option value={1}>Grande</option>
              <option value={2}>Mediano</option>
            </select>
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "text":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Texto">
            <RichTextField value={b.text} maxLength={5000} className="min-h-[180px]" onChange={(text) => onChange({ ...b, text })} />
          </Field>
          {textHint}
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "button":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Texto del botón">
            <ChipField ariaLabel="Texto del botón" maxLength={60} value={b.label} onChange={(label) => onChange({ ...b, label })} />
          </Field>
          <Field label="Lleva a" hint="Una dirección https://, por ejemplo tu reserva online o un formulario de Captación">
            <div>
              <input className={crmInput} maxLength={1000} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
              <QuickLinks onPick={(url) => onChange({ ...b, url })} />
            </div>
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "image":
      return <ImageFields block={b} styles={styles} onChange={onChange} />;
    case "divider":
      return <p className="text-[13px] text-slate-500">Una línea suave para separar secciones.</p>;
    case "spacer":
      return (
        <Field label={`Alto: ${b.height} px`}>
          <input type="range" min={4} max={120} value={b.height} onChange={(e) => onChange({ ...b, height: Number(e.target.value) })} className="accent-[rgb(var(--rd-accent-strong))]" />
        </Field>
      );
    case "columns":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Columna izquierda">
            <RichTextField value={b.left} maxLength={2000} className="min-h-[110px]" onChange={(left) => onChange({ ...b, left })} />
          </Field>
          <Field label="Columna derecha">
            <RichTextField value={b.right} maxLength={2000} className="min-h-[110px]" onChange={(right) => onChange({ ...b, right })} />
          </Field>
          {textHint}
        </div>
      );
    case "social":
      return (
        <div className="flex flex-col gap-3">
          {(
            [
              ["instagram", "Instagram (https://instagram.com/…)"],
              ["facebook", "Facebook (https://facebook.com/…)"],
              ["whatsapp", "WhatsApp (número con código de país)"],
              ["tiktok", "TikTok (https://tiktok.com/@…)"],
              ["web", "Sitio web"],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <input className={crmInput} maxLength={300} value={b[k]} onChange={(e) => onChange({ ...b, [k]: e.target.value })} />
            </Field>
          ))}
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "logo":
      return (
        <div className="flex flex-col gap-3">
          <p className="text-[12.5px] text-slate-500">Usa el logo de la sede (Configuración). Si no hay logo, muestra el nombre.</p>
          <Field label={`Ancho: ${b.width} px`}>
            <input type="range" min={40} max={240} value={b.width} onChange={(e) => onChange({ ...b, width: Number(e.target.value) })} className="accent-[rgb(var(--rd-accent-strong))]" />
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "review":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Texto del botón" hint="Lleva al enlace de reseñas de Google configurado en Reputación">
            <ChipField ariaLabel="Texto del botón" maxLength={60} value={b.label} onChange={(label) => onChange({ ...b, label })} />
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "video":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Enlace del video" hint="YouTube, Instagram u otro (https://…)">
            <input className={crmInput} maxLength={1000} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
          </Field>
          <Field label="Texto">
            <ChipField ariaLabel="Texto" maxLength={80} value={b.label} onChange={(label) => onChange({ ...b, label })} />
          </Field>
        </div>
      );
  }
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <span className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0" aria-label={label} />
        <input value={value} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && e.target.value.length === 7 && onChange(e.target.value)} className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] uppercase outline-none" aria-label={`${label} en hexadecimal`} />
      </span>
    </Field>
  );
}

export function StyleFields({ styles: s, onChange }: { styles: EmailStyles; onChange: (s: EmailStyles) => void }) {
  const set = <K extends keyof EmailStyles>(k: K, v: EmailStyles[K]) => onChange({ ...s, [k]: v });
  return (
    <>
      <Section title="Lienzo">
        <div className="grid grid-cols-2 gap-2.5">
          <ColorField label="Fondo de página" value={s.pageBg} onChange={(v) => set("pageBg", v)} />
          <ColorField label="Fondo del correo" value={s.bodyBg} onChange={(v) => set("bodyBg", v)} />
        </div>
        <Field label={`Ancho del contenido: ${s.width} px`} className="mt-2.5">
          <input type="range" min={400} max={760} step={10} value={s.width} onChange={(e) => set("width", Number(e.target.value))} className="accent-[rgb(var(--rd-accent-strong))]" />
        </Field>
      </Section>
      <Section title="Texto">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Fuente">
            <select className={crmInput} value={s.font} onChange={(e) => set("font", e.target.value as EmailStyles["font"])}>
              {FONTS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tamaño (px)">
            <input className={crmInput} type="number" min={12} max={20} value={s.fontSize} onChange={(e) => set("fontSize", Math.max(12, Math.min(20, Number(e.target.value) || 15)))} />
          </Field>
          <ColorField label="Títulos" value={s.headingColor} onChange={(v) => set("headingColor", v)} />
          <ColorField label="Texto" value={s.textColor} onChange={(v) => set("textColor", v)} />
          <ColorField label="Enlaces" value={s.linkColor} onChange={(v) => set("linkColor", v)} />
        </div>
      </Section>
      <Section title="Botones">
        <div className="grid grid-cols-2 gap-2.5">
          <ColorField label="Fondo" value={s.buttonBg} onChange={(v) => set("buttonBg", v)} />
          <ColorField label="Texto" value={s.buttonText} onChange={(v) => set("buttonText", v)} />
        </div>
        <Field label={`Esquinas: ${s.buttonRadius >= 40 ? "píldora" : `${s.buttonRadius} px`}`} className="mt-2.5">
          <input type="range" min={0} max={40} value={Math.min(40, s.buttonRadius)} onChange={(e) => set("buttonRadius", Number(e.target.value))} className="accent-[rgb(var(--rd-accent-strong))]" />
        </Field>
      </Section>
    </>
  );
}
