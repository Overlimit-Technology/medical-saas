"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { DocumentTemplateType } from "@/lib/documents/documentTemplate";
import { Badge, Button, Chip } from "@/presentation/ui";
import { ItemList, OpenRow, SettingCard, SettingPage, SettingWait, useSetting } from "../kit";
import DocumentEditor from "../forms/DocumentEditor";
import SpecialtyForm, { questionCount } from "../forms/SpecialtyForm";
import { ADMIN_DOCS, DOCS, DOCTOR_DOCS, isText, type Doc } from "../forms/documents";

type Form = { key: string; specialty: string; specialtyLabel: string; inUse: boolean; name: string; fields: number; classicStages: boolean; minutes: number; customized: boolean };
type Open = { form: string } | { doc: string } | { fresh: DocumentTemplateType } | null;

/** Atención y servicios › Fichas y documentos: lo que se pregunta al atender y lo que se entrega. */
export default function FormsSettings({ admin, me }: { admin: boolean; me: string }) {
  const [open, setOpen] = useState<Open>(null);
  const [adding, setAdding] = useState(false);
  const docs = useSetting("/api/form-templates", (j) => (j.items as Doc[]) ?? []);
  const forms = useSetting(admin ? "/api/attention-types/schemas" : null, (j) => (j.items as Form[]) ?? []);

  const go = (next: Open) => {
    setOpen(next);
    window.scrollTo({ top: 0 });
  };
  const home = () => {
    setAdding(false);
    go(null);
  };

  if (open && "form" in open) return <SpecialtyForm key={open.form} typeKey={open.form} onBack={() => { void forms.load(); home(); }} />;
  if (open) {
    const doc = "doc" in open ? (docs.value?.find((d) => d.id === open.doc) ?? null) : null;
    const type = "fresh" in open ? open.fresh : doc?.templateType;
    if (type) {
      return (
        <DocumentEditor
          key={doc?.id ?? type}
          type={type}
          doc={doc}
          admin={admin}
          onBack={home}
          onSaved={async (id) => { await docs.load(); setOpen({ doc: id }); }}
          onRemoved={async () => { await docs.load(); home(); }}
        />
      );
    }
  }

  const all = docs.value ?? [];
  const mine = admin ? all : all.filter((d) => d.ownerDoctorId === me);
  const clinic = admin ? [] : all.filter((d) => d.ownerDoctorId !== me);
  // De los que son una lista de preguntas, la clínica tiene un solo certificado.
  const offered = (admin ? ADMIN_DOCS : DOCTOR_DOCS).filter((t) => t !== "ATTENDANCE_CERTIFICATE" || !all.some((d) => d.templateType === t));

  return (
    <SettingPage id="forms">
      {admin ? <SpecialtyForms forms={forms.value} error={forms.error} onRetry={() => void forms.load()} onOpen={(form) => go({ form })} /> : null}
      <SettingCard
        title={admin ? "Lo que entregas al paciente" : "Tus documentos"}
        hint={admin ? "Recetas, órdenes, consentimientos y todo lo que se imprime o se envía." : "Los que creas aquí los usas solo tú."}
        action={docs.value && mine.length && !adding ? <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Agregar documento</Button> : null}
      >
        {!docs.value ? (
          <SettingWait error={docs.error} onRetry={() => void docs.load()} shape="list" />
        ) : (
          <>
            {adding || !mine.length ? (
              <div className="zs-inset rounded-2xl p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[15.5px] font-semibold text-ink">{mine.length ? "¿Qué quieres agregar?" : "Todavía no hay ninguno. ¿Con cuál partes?"}</p>
                  {mine.length ? <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button> : null}
                </div>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {offered.map((t) => {
                    const { icon: Icon, name, hint } = DOCS[t];
                    return (
                      <button key={t} type="button" onClick={() => go({ fresh: t })} className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left outline-none transition hover:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/40">
                        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" strokeWidth={1.8} aria-hidden />
                        <span className="min-w-0">
                          <span className="block text-[15px] font-semibold text-ink">{name}</span>
                          <span className="mt-0.5 block text-[14px] leading-relaxed text-ink-2">{hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {mine.length ? <ItemList label="Documentos">{mine.map((d) => <DocRow key={d.id} doc={d} onClick={() => go({ doc: d.id })} />)}</ItemList> : null}
          </>
        )}
      </SettingCard>
      {clinic.length ? (
        <SettingCard title="Los de la clínica" hint="También los puedes usar. Los cambia administración.">
          <ul className="flex flex-col gap-2.5 text-[15px] text-ink">
            {clinic.map((d) => <li key={d.id}>{d.name}{same(d) ? null : <span className="text-ink-2"> · {DOCS[d.templateType].name}</span>}</li>)}
          </ul>
        </SettingCard>
      ) : null}
    </SettingPage>
  );
}

/** «Receta médica» ya dice que es una receta: no se repite. */
const same = (d: Doc) => d.name.toLowerCase().startsWith(DOCS[d.templateType].name.toLowerCase());

function DocRow({ doc, onClick }: { doc: Doc; onClick: () => void }) {
  const { icon: Icon, name } = DOCS[doc.templateType];
  const questions = isText(doc.templateType, doc.body) ? null : questionCount(doc.fields.length);
  const detail = [same(doc) ? null : name, questions, doc.owner ? `solo ${doc.owner}` : null].filter(Boolean).join(" · ");
  return (
    <OpenRow
      lead={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong"><Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden /></span>}
      title={doc.name}
      detail={detail || undefined}
      onClick={onClick}
    />
  );
}

/** Primero las especialidades que hay en el equipo; las demás se piden. */
function SpecialtyForms({ forms, error, onRetry, onOpen }: { forms: Form[] | null; error: string | null; onRetry: () => void; onOpen: (key: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const title = "Lo que se pregunta al atender";
  if (!forms) return <SettingCard title={title}><SettingWait error={error} onRetry={onRetry} shape="list" /></SettingCard>;

  const specialties = Array.from(new Map(forms.map((f) => [f.specialty, f])).values());
  const used = specialties.filter((s) => s.inUse);
  const shown = more || !used.length ? specialties : used;
  const current = picked ?? shown[0]?.specialty;
  const rows = forms.filter((f) => f.specialty === current);
  const label = specialties.find((s) => s.specialty === current)?.specialtyLabel ?? "";
  return (
    <SettingCard title={title} hint={shown.length > 1 ? "Elige una especialidad y toca la ficha que quieres cambiar." : `${label}. Toca la ficha que quieres cambiar.`}>
      {shown.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Especialidad">
          {shown.map((s) => <Chip key={s.specialty} label={s.specialtyLabel} selected={s.specialty === current} onClick={() => setPicked(s.specialty)} />)}
        </div>
      ) : null}
      <ItemList label={`Fichas de ${label}`}>
        {rows.map((f) => (
          <OpenRow key={f.key} title={f.name} detail={[f.classicStages ? (f.fields ? `Examen, diagnóstico y receta, más ${questionCount(f.fields)}` : "Examen, diagnóstico y receta") : questionCount(f.fields), `${f.minutes} min`].join(" · ")} badge={f.customized ? <Badge tone="accent">Cambiada por tu clínica</Badge> : null} onClick={() => onOpen(f.key)} />
        ))}
      </ItemList>
      {!more && used.length && used.length < specialties.length ? <button type="button" onClick={() => setMore(true)} className="self-start text-[14.5px] font-semibold text-accent-strong hover:underline">Ver otras especialidades</button> : null}
    </SettingCard>
  );
}
