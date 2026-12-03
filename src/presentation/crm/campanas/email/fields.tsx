"use client";

/** Campos de cada bloque del editor de correo y de los estilos generales (D-178). */
import { useState } from "react";
import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { FONTS, type EmailBlock, type EmailStyles } from "@/lib/crm/emailDesign";
import { crmArea, crmInput, Field, Section } from "../../ui";
import { RichTextField } from "./RichTextField";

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

const textHint = <p className="text-[11.5px] leading-relaxed text-slate-400">Las variables se cambian por cada persona al enviar el correo.</p>;

/** Sube una imagen desde el equipo; devuelve la URL pública que usa el bloque. */
function ImageUpload({ onUploaded }: { onUploaded: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/crm/email/imagen", { method: "POST", body: form });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null;
      if (!res.ok || !j?.ok || !j.url) throw new Error(j?.error || "No se pudo subir la imagen.");
      onUploaded(j.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la imagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 transition hover:border-accent hover:text-accent-strong">
        {busy ? "Subiendo…" : "Subir imagen desde mi equipo"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }}
        />
      </label>
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
    </div>
  );
}

export function BlockFields({ block: b, onChange }: { block: EmailBlock; onChange: (b: EmailBlock) => void }) {
  switch (b.type) {
    case "heading":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Título">
            <input className={crmInput} maxLength={200} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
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
            <input className={crmInput} maxLength={60} value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} />
          </Field>
          <Field label="Lleva a" hint="Una dirección https://, por ejemplo tu reserva online o un formulario de Captación">
            <input className={crmInput} maxLength={1000} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
    case "image":
      return (
        <div className="flex flex-col gap-3">
          <ImageUpload onUploaded={(url) => onChange({ ...b, url })} />
          <Field label="Dirección de la imagen" hint="O pega el enlace público de la imagen (https://…)">
            <input className={crmInput} maxLength={1000} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
          </Field>
          <Field label="Texto alternativo">
            <input className={crmInput} maxLength={200} value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
          </Field>
          <Field label="Al hacer clic, lleva a (opcional)">
            <input className={crmInput} maxLength={1000} value={b.link} onChange={(e) => onChange({ ...b, link: e.target.value })} />
          </Field>
          <Field label={`Ancho: ${b.width}%`}>
            <input type="range" min={20} max={100} value={b.width} onChange={(e) => onChange({ ...b, width: Number(e.target.value) })} className="accent-[rgb(var(--rd-accent-strong))]" />
          </Field>
          <AlignPicker value={b.align} onChange={(align) => onChange({ ...b, align })} />
        </div>
      );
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
            <textarea className={cn(crmArea, "min-h-[110px]")} maxLength={2000} value={b.left} onChange={(e) => onChange({ ...b, left: e.target.value })} />
          </Field>
          <Field label="Columna derecha">
            <textarea className={cn(crmArea, "min-h-[110px]")} maxLength={2000} value={b.right} onChange={(e) => onChange({ ...b, right: e.target.value })} />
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
            <input className={crmInput} maxLength={60} value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} />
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
            <input className={crmInput} maxLength={80} value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} />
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
