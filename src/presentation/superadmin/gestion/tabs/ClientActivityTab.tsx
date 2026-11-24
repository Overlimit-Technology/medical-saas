"use client";

import { useCallback, useEffect, useState } from "react";
import type { ActivityRowDto } from "@/server/super-admin/gestion/dto";
import { Badge, EmptyState } from "../../SuperAdminPrimitives";
import { api } from "../../dashboard/format";
import { btnGhost } from "../../dashboard/ui";
import { ErrorBox, LoadingRows, Panel } from "../GestionUi";
import { chileDateTime } from "../labels";

const SOURCE_LABEL: Record<ActivityRowDto["source"], { label: string; tone: "teal" | "slate" | "cyan" }> = {
  gestion: { label: "Gestión", tone: "teal" },
  auditoria: { label: "Historial", tone: "slate" },
  acceso: { label: "Acceso", tone: "cyan" },
};

type Page = { items: ActivityRowDto[]; nextCursor: string | null };

// Pestana Actividad: registro de cambios sobre el cliente, paginado por cursor ("Ver más").
export default function ClientActivityTab({ clinicId, refreshKey }: { clinicId: string; refreshKey: number }) {
  const [items, setItems] = useState<ActivityRowDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = `/api/super-admin/clinics/${encodeURIComponent(clinicId)}/activity?limit=30`;

  const loadFirst = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<Page>(base);
      setItems(res.items);
      setCursor(res.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la actividad.");
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst, refreshKey]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const res = await api<Page>(`${base}&cursor=${encodeURIComponent(cursor)}`);
      setItems((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
      });
      setCursor(res.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar más actividad.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Panel title="Registro de cambios sobre este cliente" description="Acciones del equipo Zensya y últimos accesos de su equipo.">
      {error && items.length === 0 ? (
        <ErrorBox message={error} onRetry={() => void loadFirst()} />
      ) : loading && items.length === 0 ? (
        <LoadingRows label="Cargando actividad" />
      ) : items.length === 0 ? (
        <EmptyState title="Sin actividad registrada" />
      ) : (
        <>
          <ol className="divide-y divide-line">
            {items.map((a) => {
              const src = SOURCE_LABEL[a.source];
              return (
                <li key={a.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:gap-4">
                  <time dateTime={a.at} className="shrink-0 text-xs tabular-nums text-ink-2 sm:w-40 sm:text-sm">
                    {chileDateTime(a.at)}
                  </time>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">{a.summary}</p>
                    {a.note && <p className="mt-0.5 text-sm italic text-ink-2">“{a.note}”</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                      <Badge tone={src.tone}>{src.label}</Badge>
                      <span className="break-all">{a.actor}</span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
          {cursor && (
            <div className="mt-3 flex justify-center">
              <button type="button" className={btnGhost} onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? "Cargando..." : "Ver más"}
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
