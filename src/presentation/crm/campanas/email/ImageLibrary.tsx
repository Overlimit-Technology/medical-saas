"use client";

/**
 * Imagen de un bloque del correo: subir una nueva (JPG, PNG o WebP, hasta 5 MB) o elegir una de la
 * biblioteca de la sede. La biblioteca se comparte entre todas las campañas de la sede; subir y
 * quitar imágenes es de administración (el servidor lo revisa igual).
 */
import { useCallback, useEffect, useState } from "react";
import { Check, ImagePlus, Images, Loader2, Trash2 } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import { useCan } from "@/presentation/common/useAccess";
import { cn } from "@/presentation/ui/cn";

type Item = { id: string; url: string; width: number; height: number; bytes: number; format: string };
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 5 * 1024 * 1024;
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ImageLibrary({ value, onPick }: { value: string; onPick: (url: string) => void }) {
  const can = useCan();
  const confirm = useConfirm();
  const canEdit = can("LEADS", "edit");
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/crm/email/imagen", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; items?: Item[]; error?: string } | null;
    if (j?.ok && j.items) setItems(j.items);
    else {
      setItems([]);
      setError(j?.error ?? "No se pudo cargar la biblioteca.");
    }
  }, []);

  useEffect(() => {
    if (open && items === null) void load();
  }, [open, items, load]);

  async function upload(file: File) {
    setError(null);
    if (!TYPES.includes(file.type)) return setError("La imagen tiene que ser JPG, PNG o WebP.");
    if (file.size > MAX) return setError(`La imagen no puede superar 5 MB (pesa ${kb(file.size)}).`);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/crm/email/imagen", { method: "POST", body: form });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null;
      if (!res.ok || !j?.ok || !j.url) throw new Error(j?.error || "No se pudo subir la imagen.");
      onPick(j.url);
      setItems(null); // se recarga con la nueva al abrir la biblioteca
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la imagen.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Item) {
    const ok = await confirm({ title: "¿Quitar esta imagen de la biblioteca?", message: "Los correos ya enviados que la usan dejarán de mostrarla.", confirmLabel: "Quitar", tone: "danger" });
    if (!ok) return;
    const res = await fetch(`/api/crm/email/imagen?id=${encodeURIComponent(item.id)}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) setItems((list) => (list ?? []).filter((x) => x.id !== item.id));
    else setError("No se pudo quitar la imagen.");
  }

  const tile = "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 transition hover:border-accent hover:text-accent-strong";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {canEdit ? (
          <label className={cn(tile, "cursor-pointer", busy && "opacity-60")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {busy ? "Subiendo…" : "Subir"}
            <input
              type="file"
              accept={TYPES.join(",")}
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
        ) : null}
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(tile, open && "border-accent text-accent-strong")}>
          <Images className="h-4 w-4" /> Biblioteca
        </button>
      </div>
      <p className="text-[11.5px] leading-relaxed text-slate-400">JPG, PNG o WebP de hasta 5 MB. Se ajustan a 1200 px de ancho.</p>
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      {open ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2">
          {items === null ? (
            <p className="flex items-center gap-2 p-2 text-[12.5px] text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Cargando imágenes…
            </p>
          ) : items.length === 0 ? (
            <p className="p-2 text-[12.5px] text-slate-500">Todavía no hay imágenes. Las que subas quedan aquí para usarlas en otras campañas.</p>
          ) : (
            <ul className="grid max-h-64 grid-cols-3 gap-1.5 overflow-auto">
              {items.map((it) => {
                const selected = it.url === value;
                return (
                  <li key={it.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onPick(it.url)}
                      title={`${it.width}×${it.height} · ${kb(it.bytes)} · ${it.format.toUpperCase()}`}
                      className={cn("block aspect-square w-full overflow-hidden rounded-lg border-2 bg-white", selected ? "border-accent" : "border-transparent hover:border-slate-300")}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.url.replace("/upload/", "/upload/c_fill,w_200,h_200/")} alt="" className="h-full w-full object-cover" loading="lazy" />
                      {selected ? (
                        <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-ink">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      ) : null}
                    </button>
                    {canEdit ? (
                      <button
                        type="button"
                        aria-label="Quitar de la biblioteca"
                        onClick={() => void remove(it)}
                        className="absolute right-1 top-1 hidden h-6 w-6 place-items-center rounded-full bg-white/90 text-slate-500 shadow hover:text-danger group-hover:grid"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
