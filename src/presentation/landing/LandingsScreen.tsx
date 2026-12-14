"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Eye, FileText, MousePointerClick, Plus } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import type { LandingDto } from "@/server/landing/LandingPagesService";

/** F-048 · Páginas armadas con el editor: lista, estado, visitas y clics, y crear una nueva. */
export default function LandingsScreen() {
  const router = useRouter();
  const [items, setItems] = useState<LandingDto[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/landings", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudieron cargar las páginas.");
      setItems(json.items);
      setCanCreate(json.can?.create === true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las páginas.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!title.trim()) return setError("Ponle un nombre a la página.");
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/landings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim() }) });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo crear la página.");
      router.push(`/eventos/paginas/${json.item.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la página.");
      setCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/eventos" aria-label="Volver a Eventos" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        tag="Eventos"
        title="Páginas"
        accent="para tus campañas"
        lead="Arma una página con bloques (portada, beneficios, preguntas, testimonio y botón para reservar) y comparte su enlace en redes, WhatsApp o anuncios."
      />

      {error ? <Notice tone="err">{error}</Notice> : null}

      {canCreate ? (
        <Card>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Nueva página">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ej.: Limpieza facial de verano" onKeyDown={(e) => e.key === "Enter" && void create()} />
            </Field>
            <Button icon={Plus} loading={creating} onClick={() => void create()}>
              Crear y editar
            </Button>
          </div>
        </Card>
      ) : null}

      {!items && !error ? <Loading /> : null}
      {items && items.length === 0 ? (
        <Card>
          <EmptyState title="Todavía no hay páginas" description="Crea la primera: parte con una plantilla que puedes cambiar." />
        </Card>
      ) : null}
      {items && items.length > 0 ? (
        <Card>
          <ul className="divide-y divide-line">
            {items.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <Link href={`/eventos/paginas/${p.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong">
                    <FileText className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{p.title}</span>
                    <span className="block text-xs text-ink-2">/l/{p.slug}</span>
                  </span>
                </Link>
                <div className="flex items-center gap-3 text-xs text-ink-2">
                  <span className="inline-flex items-center gap-1" title="Visitas">
                    <Eye className="h-3.5 w-3.5" aria-hidden /> {p.views}
                  </span>
                  <span className="inline-flex items-center gap-1" title="Clics en botones">
                    <MousePointerClick className="h-3.5 w-3.5" aria-hidden /> {p.clicks}
                  </span>
                  {p.archived ? <Badge tone="neutral">Archivada</Badge> : p.published ? <Badge tone="success">Publicada</Badge> : <Badge tone="warning">Borrador</Badge>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
