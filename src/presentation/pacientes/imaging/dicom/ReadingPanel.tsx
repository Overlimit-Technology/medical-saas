"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, FileText, Loader2, MapPin, Plus, Ruler, Star, X } from "lucide-react";
import { cn } from "@/presentation/ui/cn";

type Reading = { id: string; text: string; authorName: string; createdAt: string };
export type MeasureItem = { uid: string; name: string; value: string; note: string; author: string };
export type KeyItem = { id: string; label: string; author: string };

/** Frases que se agregan con un toque. Las elige quien lee la imagen: nada se escribe solo. */
const PHRASES = ["Sin hallazgos de importancia.", "Sin lesiones óseas agudas.", "Cambios degenerativos leves.", "Sin cambios respecto del estudio anterior.", "Se sugiere control.", "Se sugiere complementar con otro examen."];

const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(new Date(iso));
const small = "inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]";

/**
 * Lectura del profesional junto a la imagen: el informe que venía en el CD, lo que escribe quien la lee y las medidas,
 * que se agregan al texto con un toque. Guardar no reemplaza: la versión anterior queda con su autor y su hora.
 */
export default function ReadingPanel({
  patientId,
  imagingId,
  reportUrl,
  about,
  measures,
  keys,
  note,
  phrases = PHRASES,
  draft,
  onDraft,
  onSaved,
  onJump,
  onJumpKey,
  reportOpen,
  onReport,
  onClose,
}: {
  patientId: string;
  imagingId: string | null;
  reportUrl: string | null;
  /** Qué se está leyendo: «Radiografía · 12 dic 2026». */
  about: string;
  /** null = en esta imagen no se mide (una foto o un PDF). */
  measures: MeasureItem[] | null;
  keys: KeyItem[];
  /** Nota que se escribió al subirla. */
  note?: string | null;
  phrases?: string[];
  /** null = no se está escribiendo. */
  draft: string | null;
  onDraft: (text: string | null) => void;
  onSaved: () => void;
  onJump: (uid: string) => void;
  onJumpKey: (id: string) => void;
  reportOpen: boolean;
  onReport: (open: boolean) => void;
  onClose: () => void;
}) {
  const url = imagingId ? `/api/patients/${patientId}/imaging/${imagingId}/readings` : null;
  const [items, setItems] = useState<Reading[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [older, setOlder] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    if (!url) return setItems([]);
    setError(null);
    try {
      const res = await fetch(url, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error);
      setItems(body.items);
      setCanWrite(Boolean(body.canWrite));
    } catch (e) {
      setError((e instanceof Error && e.message) || "No se pudo cargar la lectura.");
    }
  }, [url]);
  useEffect(() => void load(), [load]);

  const current = items?.[0] ?? null;
  const writing = canWrite && (draft !== null || (items !== null && !current));
  const text = draft ?? "";
  const add = (piece: string) => {
    onDraft(text.trim() ? `${text.replace(/\s+$/, "")}${/[.:]$/.test(text.trim()) ? " " : ". "}${piece}` : piece);
    box.current?.focus();
  };

  const save = async () => {
    if (!url || !text.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error);
      setItems((list) => [body.item, ...(list ?? []).filter((x) => x.id !== body.item.id)]);
      onDraft(null);
      onSaved();
    } catch (e) {
      setError((e instanceof Error && e.message) || "No se guardó. Revisa tu internet y prueba de nuevo: lo que escribiste sigue aquí.");
    } finally {
      setSaving(false);
    }
  };

  if (reportOpen && reportUrl) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">Informe del centro de imágenes</p>
          <button type="button" className={cn(small, "bg-white/10 hover:bg-white/20")} onClick={() => onReport(false)}>
            Volver a la lectura
          </button>
        </div>
        <iframe src={reportUrl} title="Informe del centro de imágenes" className="min-h-0 w-full flex-1 bg-white" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-2 border-b border-white/10 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-display text-base font-semibold">Lectura</p>
          <p className="truncate text-xs text-white/60">{about}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar la lectura" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/10">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {reportUrl ? (
          <button type="button" onClick={() => onReport(true)} className="flex w-full items-center gap-3 rounded-2xl bg-white/10 p-3 text-left transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]">
            <FileText className="h-6 w-6 shrink-0 text-[#8fe3ea]" aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Informe del centro de imágenes</span>
              <span className="block text-xs text-white/65">Venía con el estudio. Ábrelo al lado de la imagen.</span>
            </span>
          </button>
        ) : null}

        {error ? (
          <p role="alert" className="rounded-xl bg-[#7f1d1d] px-3 py-2 text-sm">
            {error}
            {items === null ? (
              <button type="button" className="ml-2 font-semibold underline" onClick={() => void load()}>
                Reintentar
              </button>
            ) : null}
          </p>
        ) : null}
        {items === null && !error ? (
          <p className="flex items-center gap-2 text-sm text-white/70">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Cargando…
          </p>
        ) : null}

        {writing ? (
          <div>
            <label className="block text-sm font-semibold" htmlFor="zs-lectura">
              {current ? "Cambiar la lectura" : "¿Qué ves en la imagen?"}
            </label>
            <textarea
              id="zs-lectura"
              ref={box}
              value={text}
              onChange={(e) => onDraft(e.target.value)}
              rows={7}
              maxLength={8000}
              placeholder="Escribe aquí tu lectura, con tus palabras."
              className="mt-2 w-full resize-y rounded-2xl border border-white/35 bg-white px-3.5 py-3 text-[15px] leading-6 text-[#0d1b2a] outline-none placeholder:text-[#6b7f8d] focus:border-[#50C9D5] focus:ring-2 focus:ring-[#50C9D5]/50"
            />
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Frases para agregar">
              {phrases.map((p) => (
                <button key={p} type="button" onClick={() => add(p)} className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/10 px-3 text-xs text-white/90 hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]">
                  <Plus className="h-3.5 w-3.5" aria-hidden /> {p}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void save()} disabled={saving || text.trim().length < 3} className={cn(small, "min-h-[44px] bg-[#50C9D5] px-5 font-semibold text-[#0d1b2a] hover:brightness-95 disabled:opacity-45")}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Guardar lectura
              </button>
              {current ? (
                <button type="button" onClick={() => onDraft(null)} className={cn(small, "min-h-[44px] hover:bg-white/10")}>
                  Cancelar
                </button>
              ) : null}
            </div>
            {current ? <p className="mt-2 text-xs text-white/60">La versión anterior queda guardada con su autor y su hora.</p> : null}
          </div>
        ) : current ? (
          <div>
            <p className="whitespace-pre-wrap rounded-2xl bg-white px-4 py-3 text-[15px] leading-6 text-[#0d1b2a]">{current.text}</p>
            <p className="mt-2 text-xs text-white/65">
              {current.authorName} · {when(current.createdAt)}
            </p>
            {canWrite ? (
              <button type="button" onClick={() => onDraft(current.text)} className={cn(small, "mt-3 bg-white/10 hover:bg-white/20")}>
                Cambiar la lectura
              </button>
            ) : null}
          </div>
        ) : items !== null ? (
          <p className="text-sm text-white/75">Todavía no hay una lectura. La escribe un profesional de salud.</p>
        ) : null}

        {note ? (
          <div>
            <p className="text-sm font-semibold">Nota al subirla</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">{note}</p>
          </div>
        ) : null}

        {items && items.length > 1 ? (
          <div>
            <button type="button" aria-expanded={older} onClick={() => setOlder((v) => !v)} className="flex min-h-[40px] items-center gap-1 text-sm text-white/80 hover:text-white">
              <ChevronDown className={cn("h-4 w-4 transition", older && "rotate-180")} aria-hidden /> Versiones anteriores ({items.length - 1})
            </button>
            {older ? (
              <ul className="mt-1 space-y-2">
                {items.slice(1).map((r) => (
                  <li key={r.id} className="rounded-xl bg-white/5 px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap text-white/85">{r.text}</p>
                    <p className="mt-1 text-xs text-white/55">
                      {r.authorName} · {when(r.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {measures ? (
        <section>
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Ruler className="h-4 w-4" aria-hidden /> Medidas y notas
          </p>
          {measures.length ? (
            <ul className="mt-2 space-y-1.5">
              {measures.map((m) => (
                <li key={m.uid} className="flex items-center gap-1 rounded-xl bg-white/5">
                  <button type="button" onClick={() => onJump(m.uid)} title="Ver en la imagen" className="min-w-0 flex-1 rounded-xl px-3 py-2 text-left hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]">
                    <span className="block text-sm">
                      {m.name}
                      {m.value ? <b className="font-semibold"> · {m.value}</b> : null}
                    </span>
                    {m.note ? <span className="block truncate text-sm text-white/80">«{m.note}»</span> : null}
                    <span className="block text-xs text-white/55">{m.author}</span>
                  </button>
                  {canWrite && (m.value || m.note) ? (
                    <button type="button" onClick={() => add(`${m.name}${m.note ? ` (${m.note})` : ""}${m.value ? `: ${m.value}` : ""}.`)} className="mr-1 inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-[#8fe3ea] hover:bg-white/10" aria-label={`Agregar «${m.name}» a la lectura`}>
                      <Plus className="h-3.5 w-3.5" aria-hidden /> Agregar
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-white/65">Toca «Medir» y dibuja sobre la imagen: se guarda sola con tu nombre.</p>
          )}
        </section>
        ) : null}

        {keys.length ? (
          <section>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Star className="h-4 w-4" aria-hidden /> Imágenes importantes
            </p>
            <ul className="mt-2 space-y-1.5">
              {keys.map((k) => (
                <li key={k.id}>
                  <button type="button" onClick={() => onJumpKey(k.id)} className="flex w-full items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-left text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#50C9D5]">
                    <MapPin className="h-4 w-4 shrink-0 text-[#8fe3ea]" aria-hidden />
                    <span className="min-w-0">
                      <span className="block truncate">{k.label}</span>
                      <span className="block text-xs text-white/55">{k.author}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
