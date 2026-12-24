"use client";

import { useCallback, useEffect, useState } from "react";
import { FileCheck2, Lock } from "lucide-react";
import { Button, ErrorState, List, ListRow, SkeletonRows } from "@/presentation/ui";
import { announceLock } from "@/data/consultations/ConsultationsRepository";
import { reservedText } from "@/lib/clinical/careReasons";
import { chileShortDate, chileTime } from "@/presentation/shell/format";

type Visit = { id: string; startedAt: string; label: string; professional: string; reserved: string | null };
const SHORT = 5;

/** Atenciones firmadas de la persona: se tocan y se abren tal como quedaron. */
export default function SignedVisits({ patientId }: { patientId: string }) {
  const [items, setItems] = useState<Visit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await fetch(`/api/patients/${patientId}/visits`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (json?.ok) return setItems(json.items);
    announceLock(res?.status, json?.code);
    setFailed(true);
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="atenciones-firmadas">
      <h2 id="atenciones-firmadas" className="mb-2 font-display text-lg font-bold text-ink">Atenciones</h2>
      {failed ? (
        <ErrorState compact title="No pudimos cargar sus atenciones" onRetry={() => void load()} />
      ) : items === null ? (
        <SkeletonRows rows={2} label="Cargando atenciones" />
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-2">Todavía no tiene atenciones firmadas.</p>
      ) : (
        <>
          <List>
            {(all ? items : items.slice(0, SHORT)).map((v, i) => (
              <ListRow
                key={v.id}
                index={i}
                leading={v.reserved ? <Lock className="h-5 w-5 shrink-0 text-ink-3" aria-hidden /> : <FileCheck2 className="h-5 w-5 shrink-0 text-accent-strong" aria-hidden />}
                title={v.label}
                meta={v.reserved ? <span className="whitespace-normal">{chileShortDate(v.startedAt)} · {reservedText(v.reserved)}</span> : `${chileShortDate(v.startedAt)} · ${chileTime(v.startedAt)} · ${v.professional}`}
                href={v.reserved ? undefined : `/atenciones/firmada/${v.id}`}
              />
            ))}
          </List>
          {items.length > SHORT ? (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAll((x) => !x)}>{all ? "Ver menos" : `Ver las ${items.length}`}</Button>
          ) : null}
        </>
      )}
    </section>
  );
}
