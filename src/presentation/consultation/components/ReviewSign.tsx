"use client";

import { useMemo } from "react";
import { AlertCircle, CalendarCheck, PenLine, TriangleAlert } from "lucide-react";
import { attentionCopy, copyPatient } from "@/lib/clinical/attentionCopy";
import { closureText } from "@/lib/clinical/closure";
import { allergyMentions } from "@/lib/prescriptions/recognize";
import { Button, SidePanel } from "@/presentation/ui";
import type { VisitProps } from "../ConsultationViewModel";
import { formatDay, formatLongDay, formatTime, hasText } from "../consultation.utils";
import AttentionDocument from "./AttentionDocument";

type Note = { id: string; text: string; action?: string; field?: string; /** Se resuelve aquí mismo, sin volver a la ficha. */ confirm?: { label: string; run: () => void } };

/**
 * Lo último antes de firmar: qué falta corregir, qué conviene mirar, qué se agenda y cómo queda el documento. Solo lo
 * imposible impide firmar; lo demás se avisa.
 */
export default function ReviewSign({ open, onClose, onGoTo, state, actions }: VisitProps & { open: boolean; onClose: () => void; onGoTo: (id: string) => void }) {
  const { bootstrap, draft, closure, attention, issued, allergies, problems, background } = state;
  const { appointment, patient, previousFields } = bootstrap;
  const signing = state.busy === "sign";

  const copy = useMemo(
    () =>
      attentionCopy({
        clinicName: appointment.clinicName,
        startAt: appointment.startAt,
        doctor: { name: appointment.doctorName, specialty: appointment.doctorSpecialty, rut: appointment.doctorRut, signature: appointment.doctorSignatureUrl },
        patient: copyPatient(patient, patient.fullName, patient.age),
        attention,
        allergies: allergies.status === "unreadable" ? "No se pudieron leer en la ficha" : allergies.text,
        draft: { ...draft, sections: { ...draft.sections, ...closureText(closure) } },
        previousFields,
        prescriptions: issued,
      }),
    [appointment, patient, attention, allergies, draft, closure, previousFields, issued],
  );

  // Las alergias y los medicamentos vienen de la ficha: por sí solos no son algo escrito hoy.
  const written = Object.entries(draft.sections).some(([key, value]) => key !== "allergies" && key !== "currentMedication" && hasText(value));
  const empty = !written && !Object.values(draft.vitals).some(hasText) && !Object.values(draft.blocks ?? {}).some(hasText) && !issued.some((p) => !p.voided);

  const notes: Note[] = [];
  if (allergies.status === "missing") notes.push({ id: "allergies", text: "No está anotado si tiene alergias.", action: "Anotarlas", field: "bg-allergies" });
  if (allergies.status === "unreadable") notes.push({ id: "allergies", text: "No pudimos leer sus alergias. Pregúntale y avísale a administración." });
  if (!background.updatedAt && (hasText(background.diseases) || hasText(background.medications))) notes.push({ id: "background", text: "Sus antecedentes vienen de la última consulta. ¿Le preguntaste si siguen igual?", action: "Mirarlos", field: "bg-diseases", confirm: { label: "Siguen igual", run: actions.confirmBackground } });
  if ((!attention || attention.classicStages) && !hasText(draft.sections.diagnosis)) notes.push({ id: "diagnosis", text: "No escribiste un diagnóstico.", action: "Escribirlo", field: "section-diagnosis" });
  for (const m of allergyMentions(draft.sections.indications ?? "", allergies.text)) notes.push({ id: m.item, text: `Las indicaciones nombran ${m.item}. ${m.reason}`, action: "Mirarlas", field: "section-indications" });
  for (const m of allergyMentions(draft.blocks?.["enf.medicine"] ?? "", allergies.text)) notes.push({ id: `given-${m.item}`, text: `Anotaste que se administró ${m.item}. ${m.reason}`, action: "Mirarlo", field: "field-enf.medicine" });
  const risk = draft.blocks?.["psi.risk"];
  if ((risk === "Moderado" || risk === "Alto") && !hasText(draft.blocks?.["psi.safety"])) notes.push({ id: "safety", text: `Marcaste riesgo ${risk.toLowerCase()} y falta anotar qué se acordó para cuidarla.`, action: "Anotarlo", field: "field-psi.safety" });
  const same = (attention?.blocks ?? []).flatMap((b) => b.fields).filter((f) => hasText(draft.blocks?.[f.id]) && previousFields[f.id]?.value === draft.blocks?.[f.id]);
  if (same.length) notes.push({ id: "same", text: same.length === 1 ? `«${same[0].label}» quedó igual que la última vez.` : `${same.length} datos quedaron iguales que la última vez: ${same.slice(0, 3).map((f) => f.label.toLowerCase()).join(", ")}${same.length > 3 ? "…" : "."}`, action: "Confirmarlos", field: `field-${same[0].id}` });

  const plan = [
    closure.next === "single" && closure.slot ? `Vuelve el ${formatLongDay(closure.slot.startAt).toLowerCase()} a las ${formatTime(closure.slot.startAt)}.` : null,
    closure.next === "plan" && closure.sessions.length ? `Se agendan ${closure.sessions.length} sesiones, desde el ${formatDay(closure.sessions[0].startAt)} hasta el ${formatDay(closure.sessions[closure.sessions.length - 1].startAt)}.` : null,
    closure.next === "none" ? "No se agenda otra hora." : null,
    closure.referTo.trim() ? `Se deriva a ${closure.referTo.trim()}.` : null,
  ].filter(Boolean);

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={760}
      title="Revisa y firma"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Seguir escribiendo</Button>
          <Button icon={PenLine} loading={signing} disabled={problems.length > 0 || empty || Boolean(state.elsewhere)} onClick={() => void actions.sign()}>Confirmar y firmar</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {state.actionError ? (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-3 text-[14px] text-ink">
            <AlertCircle size={17} className="mt-0.5 shrink-0 text-danger" aria-hidden /> {state.actionError}
          </p>
        ) : null}

        {empty ? <p role="alert" className="rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-3 text-[14px] text-ink">Todavía no hay nada escrito. Si la persona no llegó, usa «No vino» en el menú «Más».</p> : null}

        {problems.length ? (
          <section aria-labelledby="review-problems" className="rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-3">
            <h3 id="review-problems" className="text-[14.5px] font-semibold text-ink">{problems.length === 1 ? "Falta corregir 1 dato" : `Falta corregir ${problems.length} datos`}</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {problems.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[14px] text-ink">
                  <span className="min-w-0 flex-1"><b className="font-semibold">{p.label}:</b> {p.problem}</span>
                  <span className="flex shrink-0 gap-1.5">
                    {p.fix ? <Button size="sm" variant="secondary" onClick={() => actions.applyFix(p)}>{p.fix.label}</Button> : null}
                    <Button size="sm" variant="ghost" onClick={() => onGoTo(p.field)}>Verlo</Button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {notes.length ? (
          <ul aria-label="Antes de firmar, mira esto" className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-3">
            {notes.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-ink">
                <span className="flex min-w-0 flex-1 items-start gap-2"><TriangleAlert size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden /> {n.text}</span>
                {n.confirm ? <Button size="sm" variant="secondary" onClick={n.confirm.run}>{n.confirm.label}</Button> : null}
                {n.field ? <Button size="sm" variant="ghost" onClick={() => onGoTo(n.field!)}>{n.action}</Button> : null}
              </li>
            ))}
          </ul>
        ) : null}

        <p className="flex items-start gap-2 text-[14.5px] text-ink"><CalendarCheck size={17} className="mt-0.5 shrink-0 text-accent-strong" aria-hidden /> <span>{plan.join(" ")}</span></p>

        <section aria-labelledby="review-document">
          <h3 id="review-document" className="mb-2 text-[13.5px] font-semibold text-ink-2">Así queda el documento</h3>
          <AttentionDocument copy={copy} signed={null} />
        </section>
        <p className="text-[13px] text-ink-2">Al firmar, el documento queda cerrado. Después solo se le agregan correcciones, con tu nombre y la hora.</p>
      </div>
    </SidePanel>
  );
}
