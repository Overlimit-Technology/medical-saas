"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Archive, ChevronLeft, Copy, ExternalLink, Eye, ImagePlus, Loader2, MousePointerClick, Plus, Save, Trash2 } from "lucide-react";
import { Badge, Button, Card, Field, Input, Select, Textarea } from "@/presentation/ui";
import { Loading, Notice } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { useSiteOrigin } from "@/presentation/common/useSiteOrigin";
import { BLOCK_LABEL, CTA_LABEL, emptyBlock, LANDING_MAX_BLOCKS, type CtaTarget, type LandingBlock, type LandingBlockKind } from "@/lib/landing/landingBlocks";
import type { LandingDto } from "@/server/landing/LandingPagesService";
import LandingView, { type LandingClinic } from "./LandingView";

const KINDS: LandingBlockKind[] = ["hero", "text", "benefits", "image", "faq", "testimonial", "cta"];

/** Sube una imagen con la misma ruta que las portadas de eventos (Cloudinary) y devuelve su URL. */
async function uploadImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/events/cover", { method: "POST", body: form });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo subir la imagen.");
  return json.url as string;
}

function ImagePicker({ value, onChange, label }: { value: string | null; onChange: (url: string | null) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-ink-2">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="h-14 w-24 rounded-lg border border-line object-cover" />
        ) : null}
        <Button size="sm" variant="secondary" icon={busy ? Loader2 : ImagePlus} disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? "Subiendo…" : value ? "Cambiar imagen" : "Subir imagen"}
        </Button>
        {value ? (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Quitar
          </Button>
        ) : null}
        <input
          ref={ref}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            setErr(null);
            try {
              onChange(await uploadImage(f));
            } catch (x) {
              setErr(x instanceof Error ? x.message : "No se pudo subir la imagen.");
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      {err ? <p className="text-xs text-danger">{err}</p> : null}
    </div>
  );
}

/** Formulario de un bloque según su tipo. */
function BlockForm({ block, onChange }: { block: LandingBlock; onChange: (b: LandingBlock) => void }) {
  switch (block.kind) {
    case "hero":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Título">
            <Input value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </Field>
          <Field label="Subtítulo" optional>
            <Textarea rows={2} value={block.subtitle} maxLength={400} onChange={(e) => onChange({ ...block, subtitle: e.target.value })} />
          </Field>
          <ImagePicker label="Imagen de portada (opcional)" value={block.imageUrl} onChange={(imageUrl) => onChange({ ...block, imageUrl })} />
        </div>
      );
    case "text":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Título" optional>
            <Input value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </Field>
          <Field label="Texto" hint="Los enlaces que empiecen con https:// se vuelven clicables.">
            <Textarea rows={5} value={block.body} maxLength={2000} onChange={(e) => onChange({ ...block, body: e.target.value })} />
          </Field>
        </div>
      );
    case "benefits":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Título" optional>
            <Input value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </Field>
          {block.items.map((item, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label={`Beneficio ${i + 1}`} value={item} maxLength={200} onChange={(e) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? e.target.value : x)) })} />
              <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Quitar beneficio ${i + 1}`} onClick={() => onChange({ ...block, items: block.items.filter((_, j) => j !== i) })} />
            </div>
          ))}
          {block.items.length < 12 ? (
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange({ ...block, items: [...block.items, ""] })}>
              Agregar beneficio
            </Button>
          ) : null}
        </div>
      );
    case "image":
      return (
        <div className="flex flex-col gap-2">
          <ImagePicker label="Imagen" value={block.url || null} onChange={(url) => onChange({ ...block, url: url ?? "" })} />
          <Field label="Pie de foto" optional hint="También lo leen los lectores de pantalla.">
            <Input value={block.caption} maxLength={200} onChange={(e) => onChange({ ...block, caption: e.target.value })} />
          </Field>
        </div>
      );
    case "faq":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Título" optional>
            <Input value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          </Field>
          {block.items.map((item, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-xl border border-line p-2.5">
              <div className="flex items-center gap-2">
                <Input aria-label={`Pregunta ${i + 1}`} placeholder="Pregunta" value={item.q} maxLength={200} onChange={(e) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
                <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Quitar pregunta ${i + 1}`} onClick={() => onChange({ ...block, items: block.items.filter((_, j) => j !== i) })} />
              </div>
              <Textarea aria-label={`Respuesta ${i + 1}`} placeholder="Respuesta" rows={2} value={item.a} maxLength={1000} onChange={(e) => onChange({ ...block, items: block.items.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
            </div>
          ))}
          {block.items.length < 12 ? (
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange({ ...block, items: [...block.items, { q: "", a: "" }] })}>
              Agregar pregunta
            </Button>
          ) : null}
        </div>
      );
    case "testimonial":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Testimonio" hint="Usa solo testimonios que el paciente aceptó publicar.">
            <Textarea rows={3} value={block.quote} maxLength={1000} onChange={(e) => onChange({ ...block, quote: e.target.value })} />
          </Field>
          <Field label="Quién lo dice" optional>
            <Input value={block.author} maxLength={120} onChange={(e) => onChange({ ...block, author: e.target.value })} />
          </Field>
        </div>
      );
    case "cta":
      return (
        <div className="flex flex-col gap-2">
          <Field label="Texto del botón">
            <Input value={block.label} maxLength={60} onChange={(e) => onChange({ ...block, label: e.target.value })} />
          </Field>
          <Field label="Lleva a">
            <Select
              value={block.target}
              onChange={(v) => onChange({ ...block, target: v as CtaTarget, url: v === "url" ? block.url ?? "" : null })}
              options={(Object.keys(CTA_LABEL) as CtaTarget[]).map((t) => ({ value: t, label: CTA_LABEL[t] }))}
            />
          </Field>
          {block.target === "url" ? (
            <Field label="Enlace">
              <Input value={block.url ?? ""} maxLength={500} placeholder="https://" onChange={(e) => onChange({ ...block, url: e.target.value })} />
            </Field>
          ) : null}
          <Field label="Nota bajo el botón" optional>
            <Input value={block.note} maxLength={200} placeholder="Ej.: Cupos limitados este mes" onChange={(e) => onChange({ ...block, note: e.target.value })} />
          </Field>
        </div>
      );
  }
}

/** F-048 · Editor de una landing: bloques a la izquierda, vista previa en vivo a la derecha. */
export default function LandingEditor({ id }: { id: string }) {
  const toast = useToast();
  const origin = useSiteOrigin();
  const confirm = useConfirm();
  const [page, setPage] = useState<LandingDto | null>(null);
  const [clinic, setClinic] = useState<LandingClinic | null>(null);
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<LandingBlock[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<LandingBlockKind>("text");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/landings/${id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo cargar la página.");
      setPage(json.item);
      setClinic(json.clinic);
      setTitle(json.item.title);
      setBlocks(json.item.blocks);
      setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la página.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Avisar antes de salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const patch = async (key: string, body: Record<string, unknown>, ok: string) => {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(`/api/landings/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      setPage(json.item);
      if ("blocks" in body) {
        setBlocks(json.item.blocks);
        setTitle(json.item.title);
        setDirty(false);
      }
      toast({ tone: "success", message: ok });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = () => patch("save", { title, blocks }, "Página guardada.");
  const togglePublish = async () => {
    if (!page) return;
    if (!page.published && dirty && !(await save())) return;
    await patch("publish", { published: !page.published }, page.published ? "La página dejó de estar publicada: el enlace ya no funciona." : "Página publicada: ya puedes compartir el enlace.");
  };
  const toggleArchive = async () => {
    if (!page) return;
    if (!page.archived) {
      const yes = await confirm({ title: "¿Archivar la página?", message: "Deja de estar publicada y el enlace ya no funciona. Puedes restaurarla después.", confirmLabel: "Archivar" });
      if (!yes) return;
    }
    await patch("archive", { archived: !page.archived }, page.archived ? "Página restaurada (sin publicar)." : "Página archivada.");
  };

  const update = (i: number, b: LandingBlock) => {
    setBlocks((list) => list.map((x, j) => (j === i ? b : x)));
    setDirty(true);
  };
  const move = (i: number, d: -1 | 1) => {
    setBlocks((list) => {
      const next = [...list];
      const [b] = next.splice(i, 1);
      next.splice(i + d, 0, b);
      return next;
    });
    setDirty(true);
  };
  const remove = (i: number) => {
    setBlocks((list) => list.filter((_, j) => j !== i));
    setDirty(true);
  };
  const add = () => {
    setBlocks((list) => [...list, emptyBlock(adding)]);
    setDirty(true);
  };

  const link = page ? `${origin}/l/${page.slug}` : "";

  if (error && !page) return <Notice tone="err">{error}</Notice>;
  if (!page || !clinic) return <Loading />;
  const readOnly = !page.can.manage;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/eventos/paginas" aria-label="Volver a Páginas" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <p className="text-xs text-ink-2">Página de campaña</p>
            <h1 className="truncate text-xl font-bold text-ink">{page.title}</h1>
          </div>
          {page.archived ? <Badge tone="neutral">Archivada</Badge> : page.published ? <Badge tone="success">Publicada</Badge> : <Badge tone="warning">Borrador</Badge>}
          {dirty ? <Badge tone="accent">Cambios sin guardar</Badge> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <span className="inline-flex items-center gap-1" title="Visitas">
            <Eye className="h-3.5 w-3.5" aria-hidden /> {page.views} visitas
          </span>
          <span className="inline-flex items-center gap-1" title="Clics en botones">
            <MousePointerClick className="h-3.5 w-3.5" aria-hidden /> {page.clicks} clics
          </span>
        </div>
      </div>

      {error && readOnly ? <Notice tone="err">{error}</Notice> : null}
      {readOnly ? <Notice>Solo quien creó la página o administración puede editarla.</Notice> : null}

      {page.published ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink">{link}</span>
            <Button
              size="sm"
              variant="secondary"
              icon={Copy}
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(
                  () => toast({ tone: "success", message: "Enlace copiado." }),
                  () => toast({ tone: "error", message: "No se pudo copiar el enlace." }),
                );
              }}
            >
              Copiar enlace
            </Button>
            <a href={`/l/${page.slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent-strong hover:bg-accent-soft">
              <ExternalLink className="h-4 w-4" aria-hidden /> Abrir
            </a>
          </div>
          <p className="mt-2 text-xs text-ink-2">Para medir de dónde llegan, agrega «?ref=instagram» (o whatsapp, correo…) al final del enlace.</p>
        </Card>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Card>
            <Field label="Nombre de la página" hint="Se usa como título al compartir el enlace.">
              <Input
                value={title}
                maxLength={120}
                disabled={readOnly}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setDirty(true);
                }}
              />
            </Field>
          </Card>

          {blocks.map((b, i) => (
            <Card key={i}>
              <fieldset disabled={readOnly} className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <legend className="text-sm font-semibold text-ink">
                    {i + 1}. {BLOCK_LABEL[b.kind]}
                  </legend>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="ghost" icon={ArrowUp} aria-label={`Subir bloque ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)} />
                    <Button size="sm" variant="ghost" icon={ArrowDown} aria-label={`Bajar bloque ${i + 1}`} disabled={i === blocks.length - 1} onClick={() => move(i, 1)} />
                    <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Quitar bloque ${i + 1}`} onClick={() => remove(i)} />
                  </div>
                </div>
                <BlockForm block={b} onChange={(nb) => update(i, nb)} />
              </fieldset>
            </Card>
          ))}

          {!readOnly ? (
            <Card>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Agregar bloque" className="min-w-[12rem] flex-1">
                  <Select value={adding} onChange={(v) => setAdding(v as LandingBlockKind)} options={KINDS.map((k) => ({ value: k, label: BLOCK_LABEL[k] }))} />
                </Field>
                <Button variant="secondary" icon={Plus} disabled={blocks.length >= LANDING_MAX_BLOCKS} onClick={add}>
                  Agregar
                </Button>
              </div>
            </Card>
          ) : null}

          {!readOnly ? (
            <div className="sticky bottom-3 z-[2] flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-3 shadow-pop backdrop-blur">
              {/* El error va junto a los botones: así se ve aunque el bloque con problemas esté lejos. */}
              {error ? (
                <p role="alert" className="w-full rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  {error}
                </p>
              ) : null}
              <Button icon={Save} loading={busy === "save"} disabled={!dirty} onClick={() => void save()}>
                Guardar
              </Button>
              {!page.archived ? (
                <Button variant={page.published ? "secondary" : "soft"} loading={busy === "publish"} onClick={() => void togglePublish()}>
                  {page.published ? "Despublicar" : dirty ? "Guardar y publicar" : "Publicar"}
                </Button>
              ) : null}
              <Button variant="ghost" icon={Archive} loading={busy === "archive"} onClick={() => void toggleArchive()}>
                {page.archived ? "Restaurar" : "Archivar"}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="xl:sticky xl:top-4 xl:self-start">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-3">Vista previa</p>
          <div className="max-h-[80vh] overflow-y-auto rounded-3xl border border-line bg-surface-2 p-4">
            <LandingView blocks={blocks} clinic={clinic} preview />
          </div>
        </div>
      </div>
    </div>
  );
}
