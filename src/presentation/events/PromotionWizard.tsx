"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useRef, useState } from "react";
import { CalendarCheck, ImagePlus, Link2, Loader2, Trash2 } from "lucide-react";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { cn } from "@/presentation/ui/cn";
import { btnClass, zs } from "@/presentation/ui/zs";
import Modal from "./Modal";
import { PromotionPreview } from "./PromotionCard";
import type { PromotionItem } from "./types";
import { useLeave } from "./useLeave";

type Draft = {
  title: string;
  highlight: string;
  description: string;
  coverUrl: string | null;
  hasEnd: boolean;
  validUntil: string;
  ctaMode: "BOOKING" | "LINK";
  ctaUrl: string;
};

const STEPS = ["Qué ofreces", "Vigencia y botón", "Revisión"];

const blank = (): Draft => ({ title: "", highlight: "", description: "", coverUrl: null, hasEnd: false, validUntil: "", ctaMode: "BOOKING", ctaUrl: "" });
const fromItem = (p: PromotionItem): Draft => ({
  title: p.title,
  highlight: p.highlight ?? "",
  description: p.description,
  coverUrl: p.coverUrl,
  hasEnd: Boolean(p.validUntilDate),
  validUntil: p.validUntilDate ?? "",
  ctaMode: p.ctaUrl ? "LINK" : "BOOKING",
  ctaUrl: p.ctaUrl ?? "",
});

function Label({ htmlFor, children, required }: { htmlFor?: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-600">
      {children}
      {required ? <span className="ml-0.5 text-rose-600">*</span> : null}
    </label>
  );
}

function Radio({ selected, onClick, icon: Icon, title, hint }: { selected: boolean; onClick: () => void; icon: typeof Link2; title: string; hint: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={cn("flex items-start gap-3 rounded-2xl border px-4 py-3 text-left transition", selected ? "border-accent bg-accent-mist ring-2 ring-accent/25" : "border-line bg-[#ffffff] hover:border-slate-400")}
    >
      <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2", selected ? "border-accent" : "border-slate-300")}>
        {selected ? <span className="h-2.5 w-2.5 rounded-full bg-accent" /> : null}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[14.5px] font-semibold text-slate-900"><Icon className="h-4 w-4 text-slate-600" /> {title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-slate-600">{hint}</span>
      </span>
    </button>
  );
}

/** Crear o editar una promoción en 3 pasos, con la misma forma que el asistente de eventos. */
export default function PromotionWizard({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: PromotionItem | null;
  onClose: () => void;
  onSaved: (item: PromotionItem, created: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const [draft, setDraft] = useState<Draft>(blank);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { touched, leave } = useLeave(onClose, "esta promoción");

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setDraft(initial ? fromItem(initial) : blank());
    setError(null);
    setSaving(false);
    touched.current = false;
  }, [open, initial, touched]);

  const set = (patch: Partial<Draft>) => {
    touched.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  };
  const go = (to: number) => {
    setDirection(to > step ? "next" : "back");
    setError(null);
    setStep(to);
  };

  const today = chileDateString(new Date());
  const step0Ready = draft.title.trim().length > 0;
  const step1Ready = (!draft.hasEnd || (draft.validUntil && draft.validUntil >= today)) && (draft.ctaMode === "BOOKING" || /^https?:\/\/\S+$/i.test(draft.ctaUrl.trim()));

  const uploadCover = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/events/cover", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo subir la imagen.");
      set({ coverUrl: json.url });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la imagen.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const payload = () => ({
    title: draft.title.trim(),
    highlight: draft.highlight.trim() || null,
    description: draft.description,
    coverUrl: draft.coverUrl,
    validUntil: draft.hasEnd ? draft.validUntil : null,
    ctaUrl: draft.ctaMode === "LINK" ? draft.ctaUrl.trim() : null,
  });

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(initial ? `/api/promotions/${initial.id}` : "/api/promotions", {
        method: initial ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(initial ? { action: "update", ...payload() } : payload()),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo guardar la promoción.");
      onSaved(json.item as PromotionItem, !initial);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la promoción.");
      setSaving(false);
    }
  };

  const validUntilIso = draft.hasEnd && draft.validUntil ? chileLocalToDate(draft.validUntil, "23:59").toISOString() : null;

  return (
    <Modal open={open} onClose={() => void leave()} label={initial ? "Editar promoción" : "Crear promoción"} width={560}>
      <div className="grid grid-cols-3 gap-2 px-6 pt-6 max-sm:px-5">
        {STEPS.map((label, i) => (
          <div key={label} className="min-w-0">
            <div className={cn("h-1 rounded-full transition-colors duration-300", i <= step ? "bg-accent" : "bg-slate-900/10")} />
            <p className={cn("mt-1.5 truncate text-[11.5px] font-medium", i === step ? "text-accent-strong" : "text-slate-500")}>{label}</p>
          </div>
        ))}
      </div>

      <div key={step} className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-4 max-sm:px-5", direction === "next" ? "zs-step-next" : "zs-step-back")}>
        {step === 0 ? (
          <>
            <h2 className="font-display text-[21px] font-bold tracking-[-0.4px] text-slate-900">¿Qué ofreces?</h2>
            <p className="mt-1 text-[14px] text-slate-600">Para que se entienda de un vistazo.</p>
            <div className="mt-4 flex flex-col gap-4">
              <div>
                <Label htmlFor="promo-title" required>Título</Label>
                <input id="promo-title" value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={100} placeholder="Por ejemplo: Limpieza facial de verano" className={zs.input} autoFocus />
              </div>
              <div>
                <Label htmlFor="promo-highlight">Lo que destacas</Label>
                <input id="promo-highlight" value={draft.highlight} onChange={(e) => set({ highlight: e.target.value })} maxLength={40} placeholder="20% de descuento, $15.000, 2x1…" className={zs.input} />
              </div>
              <div>
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="promo-description">Descripción</Label>
                  <span className="text-[11.5px] tabular-nums text-slate-400">{draft.description.length}/1000</span>
                </div>
                <textarea id="promo-description" value={draft.description} onChange={(e) => set({ description: e.target.value.slice(0, 1000) })} rows={4} placeholder="Qué incluye, para quién es y cualquier condición." className={`${zs.input} resize-y`} />
              </div>
              <div>
                <Label>Imagen</Label>
                <p className="-mt-0.5 mb-2.5 text-[13px] text-slate-600">Recomendamos una imagen de, al menos, 800 px de ancho y 320 px de alto.</p>
                {draft.coverUrl ? (
                  <div className="relative overflow-hidden rounded-2xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={draft.coverUrl} alt="Imagen de la promoción" className="aspect-[5/2] w-full object-cover" />
                    <div className="absolute right-2 top-2 flex gap-1.5">
                      <button type="button" onClick={() => fileRef.current?.click()} className={btnClass("quiet", "sm", "h-8 px-3 text-[12.5px]")}><ImagePlus className="h-3.5 w-3.5" /> Cambiar</button>
                      <button type="button" onClick={() => set({ coverUrl: null })} className={btnClass("danger", "sm", "h-8 px-3 text-[12.5px]")}><Trash2 className="h-3.5 w-3.5" /> Quitar</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className={btnClass("primary", "sm")}>
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                    {uploading ? "Subiendo…" : "Subir imagen"}
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadCover(f); }} />
              </div>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h2 className="font-display text-[21px] font-bold tracking-[-0.4px] text-slate-900">¿Hasta cuándo y adónde lleva?</h2>
            <p className="mt-1 text-[14px] text-slate-600">La vigencia se muestra en la página; el botón lleva a reservar.</p>
            <div className="mt-4 flex flex-col gap-2.5" role="radiogroup" aria-label="Vigencia">
              <Radio selected={!draft.hasEnd} onClick={() => set({ hasEnd: false })} icon={CalendarCheck} title="Sin fecha de término" hint="La archivas cuando termine." />
              <Radio selected={draft.hasEnd} onClick={() => set({ hasEnd: true, validUntil: draft.validUntil || today })} icon={CalendarCheck} title="Hasta una fecha" hint="Después de ese día la página dice que terminó." />
            </div>
            {draft.hasEnd ? (
              <div className="mt-3 max-w-[260px]">
                <Label htmlFor="promo-until" required>Válida hasta el</Label>
                <DateField id="promo-until" min={today} value={draft.validUntil} onChange={(v) => set({ validUntil: v })} />
              </div>
            ) : null}
            <div className="mt-5 flex flex-col gap-2.5" role="radiogroup" aria-label="Botón de la promoción">
              <Radio selected={draft.ctaMode === "BOOKING"} onClick={() => set({ ctaMode: "BOOKING" })} icon={CalendarCheck} title="Reserva online de la clínica" hint="El botón «Reservar hora» lleva a tu página de reservas (si está activa)." />
              <Radio selected={draft.ctaMode === "LINK"} onClick={() => set({ ctaMode: "LINK" })} icon={Link2} title="Otro enlace" hint="Un formulario, una tienda o tu WhatsApp (https://wa.me/…)." />
            </div>
            {draft.ctaMode === "LINK" ? (
              <div className="mt-3">
                <Label htmlFor="promo-link" required>Enlace</Label>
                <input id="promo-link" value={draft.ctaUrl} onChange={(e) => set({ ctaUrl: e.target.value })} maxLength={500} placeholder="https://" className={zs.input} />
              </div>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="overflow-hidden rounded-[22px] border border-white/80 bg-white/60">
              <PromotionPreview
                promotion={{
                  title: draft.title,
                  description: draft.description,
                  coverUrl: draft.coverUrl,
                  highlight: draft.highlight.trim() || null,
                  validUntil: validUntilIso,
                  archived: false,
                  expired: false,
                }}
              />
            </div>
            <h2 className="mt-5 text-center font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">Aquí tienes una vista previa de tu promoción.</h2>
            <p className="mt-1 text-center text-[13.5px] text-slate-600">
              {initial ? "Los cambios se ven al tiro en su página." : "Apenas la crees, su página y el mensaje quedan listos para compartir."}
            </p>
          </>
        ) : null}

        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700" role="alert">{error}</p> : null}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-900/[0.06] px-6 py-4 max-sm:px-5">
        {step > 0 ? <button type="button" onClick={() => go(step - 1)} className="rounded-full px-2 py-1 text-[14px] font-medium text-slate-600 hover:text-slate-900">Atrás</button> : null}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => void leave()} className={btnClass("quiet", "sm")}>Cancelar</button>
          {step < 2 ? (
            <button type="button" onClick={() => go(step + 1)} disabled={step === 0 ? !step0Ready || uploading : !step1Ready} className={btnClass("primary", "sm")}>Siguiente</button>
          ) : (
            <button type="button" onClick={() => void submit()} disabled={saving} className={btnClass("primary", "sm")}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {saving ? (initial ? "Guardando…" : "Creando…") : initial ? "Guardar cambios" : "Crear promoción"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
