"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FieldsManager, type FieldDef } from "@/presentation/crm/contactos/extras";
import { zs } from "@/presentation/ui/zs";

/** Datos propios de cada contacto y las etiquetas en uso. */
export default function ContactDataPanel() {
  const [defs, setDefs] = useState<FieldDef[] | null>(null);
  const [tags, setTags] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/crm/contacts/fields", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: FieldDef[] }) => (j.ok ? setDefs(j.items ?? []) : setFailed(true)))
      .catch(() => setFailed(true));
    fetch("/api/leads/pipeline", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; tags?: string[] }) => setTags(j.ok ? j.tags ?? [] : null))
      .catch(() => setTags(null));
  }, []);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <section className={zs.card} aria-labelledby="own-fields">
        <h2 id="own-fields" className="font-display text-[19px] font-bold text-slate-900">Datos propios</h2>
        <p className="mb-3 text-[13px] text-slate-500">Por ejemplo, previsión o comuna. Aparecen en cada contacto. No anotes aquí datos de salud.</p>
        {failed ? <p role="alert" className="text-[13px] text-danger">No pudimos cargar los datos. Recarga la página.</p> : defs ? <FieldsManager inline open defs={defs} onClose={() => {}} onSaved={setDefs} /> : <p className="text-[13px] text-slate-500">Cargando…</p>}
      </section>
      <section className={zs.card} aria-labelledby="own-tags">
        <h2 id="own-tags" className="font-display text-[19px] font-bold text-slate-900">Etiquetas</h2>
        <p className="text-[13px] text-slate-500">Se crean solas: escribe una en cualquier contacto y queda disponible para todos.</p>
        {tags?.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">{tags.map((t) => <li key={t} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[13px] text-slate-700">{t}</li>)}</ul>
        ) : null}
        <Link href="/crm/contactos" className="mt-3 inline-block text-[13px] font-semibold text-accent-strong hover:underline">Etiquetar contactos</Link>
      </section>
    </div>
  );
}
