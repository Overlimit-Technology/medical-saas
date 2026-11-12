"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, Mic, X } from "lucide-react";
import { Button, SidePanel, useToast } from "@/presentation/ui";
import DictationPanel, { type DraftFields } from "@/presentation/dictado/DictationPanel";
import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_STAGES } from "./consultation.constants";
import { useConsultationViewModel } from "./ConsultationViewModel";
import ClosedSummary from "./components/ClosedSummary";
import ConsultationHeader from "./components/ConsultationHeader";
import ContextRail from "./components/ContextRail";
import StageAssessment from "./components/StageAssessment";
import StageClosure from "./components/StageClosure";
import StageDiagnosis from "./components/StageDiagnosis";
import StageIntake from "./components/StageIntake";
import StageRail from "./components/StageRail";
import StageRecords from "./components/StageRecords";
import StageVitals from "./components/StageVitals";
import StartGate from "./components/StartGate";

type Props = {
  appointmentId: string;
};

function ConsoleSkeleton() {
  return (
    <div className="animate-fade-in space-y-4">
      <div className="h-16 rounded-2xl bg-surface-2" />
      <div className="h-20 rounded-2xl bg-surface-2" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3">
          <div className="h-40 rounded-2xl bg-surface-2" />
          <div className="h-64 rounded-2xl bg-surface-2" />
        </div>
        <div className="h-80 rounded-2xl bg-surface-2" />
      </div>
    </div>
  );
}

/**
 * Consola de consulta clinica. Une en un solo recorrido lo que antes estaba
 * partido entre el resumen de la cita y el formulario de "iniciar consulta":
 * el profesional entra, atiende por etapas y cierra dejando agendado el
 * control, creado el plan y registrado el cobro.
 */
export default function ConsultationConsole({ appointmentId }: Props) {
  const { state, actions } = useConsultationViewModel(appointmentId);
  // null = la etapa de fichas aun no se abrio en esta sesion; hasta entonces
  // manda el conteo que trajo el servidor, para no mostrar la etapa vacia
  // cuando la cita si tiene fichas.
  const [observedRecords, setObservedRecords] = useState<number | null>(null);

  const handleRecordsCount = useCallback((count: number) => setObservedRecords(count), []);
  const toast = useToast();
  // Dictado por voz dentro de la atención (A-N11): a un clic, y directo con ?dictar=1.
  const [dictating, setDictating] = useState(false);
  const [wantsDictation, setWantsDictation] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("dictar") === "1") setWantsDictation(true);
  }, []);
  useEffect(() => {
    if (wantsDictation && state.isStarted && state.canWrite && !state.isClosed) {
      setDictating(true);
      setWantsDictation(false);
    }
  }, [wantsDictation, state.isStarted, state.canWrite, state.isClosed]);

  const applyDictation = (fields: DraftFields) => {
    const map: Array<[keyof DraftFields, ConsultationSectionKey]> = [
      ["motivoConsulta", "chiefComplaint"],
      ["anamnesis", "anamnesis"],
      ["examenClinico", "physicalExam"],
      ["diagnosticoPresuntivo", "diagnosis"],
      ["indicaciones", "indications"],
    ];
    let filled = 0;
    for (const [from, to] of map) {
      const value = fields[from]?.trim();
      if (!value) continue;
      const current = (state.draft?.sections?.[to] ?? "").trim();
      actions.setSection(to, current ? `${current}\n\n${value}` : value);
      filled += 1;
    }
    setDictating(false);
    actions.goToStage("assessment");
    toast({ tone: "success", message: filled ? `Borrador pasado a la ficha (${filled} secciones). Revísalo antes de cerrar la atención.` : "El borrador venía vacío; no se cambió nada." });
  };

  if (state.loading) return <ConsoleSkeleton />;

  if (state.loadError || !state.bootstrap) {
    return (
      <div className="animate-rise-in mx-auto max-w-lg rounded-3xl border border-line bg-surface p-8 text-center shadow-sm">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
          <AlertCircle size={22} />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink">No se pudo abrir la consulta</h1>
        <p className="mt-1.5 text-sm text-ink-2">
          {state.loadError ?? "La cita no esta disponible para tu usuario."}
        </p>
        <Link
          href="/agenda"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent transition-colors hover:bg-accent"
        >
          <ArrowLeft size={15} /> Volver a la agenda
        </Link>
      </div>
    );
  }

  const { bootstrap, closure } = state;

  if (state.closeResult) {
    return <ClosedSummary bootstrap={bootstrap} result={state.closeResult} />;
  }

  if (!state.isStarted) {
    return (
      <div className="py-4">
        {state.actionError && (
          <div className="animate-fade-in mx-auto mb-4 max-w-3xl rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            {state.actionError}
          </div>
        )}
        <StartGate
          bootstrap={bootstrap}
          canWrite={state.canWrite}
          starting={state.starting}
          onStart={() => void actions.startConsultation()}
        />
      </div>
    );
  }

  const readOnly = !state.canWrite;
  const isFirstStage = state.stageIndex === 0;
  const isLastStage = state.stageIndex === CONSULTATION_STAGES.length - 1;
  const recordsCount =
    observedRecords ??
    bootstrap.history.records.filter((record) => record.belongsToThisAppointment).length;

  return (
    <div className="pb-8">
      <SidePanel open={dictating} onClose={() => setDictating(false)} title="Dictar la ficha" description={`${bootstrap.patient.fullName} · lo que dictes queda como borrador para revisar`} width={560}>
        <DictationPanel appointmentId={appointmentId} onApply={applyDictation} />
      </SidePanel>
      <ConsultationHeader
        patient={bootstrap.patient}
        appointment={bootstrap.appointment}
        startedAt={state.visit?.startedAt ?? null}
        saveState={state.saveState}
        isClosed={state.isClosed}
      />

      {!readOnly && !state.isClosed ? (
        <div className="mb-3 flex justify-end">
          <Button icon={Mic} variant="soft" onClick={() => setDictating(true)}>Dictar por voz</Button>
        </div>
      ) : null}
      <div className="mb-6 rounded-2xl border border-line bg-surface px-5 py-5 shadow-sm">
        <StageRail
          current={state.stage}
          currentIndex={state.stageIndex}
          draft={state.draft}
          recordsCount={recordsCount}
          disabled={false}
          onSelect={actions.goToStage}
        />
      </div>

      {state.actionError && (
        <div className="animate-fade-in mb-5 flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3">
          <AlertCircle size={16} className="mt-0.5 shrink-0 text-danger" />
          <p className="flex-1 text-sm text-danger">{state.actionError}</p>
          <button
            type="button"
            onClick={actions.dismissError}
            className="shrink-0 text-danger transition-colors hover:text-danger"
            aria-label="Cerrar aviso"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {readOnly && (
        <div className="mb-5 rounded-2xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          Estas viendo la consulta en modo lectura. Solo el profesional que atiende puede editarla.
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 rounded-2xl border border-line bg-surface p-6 shadow-sm">
          {state.stage === "intake" && (
            <StageIntake
              bootstrap={bootstrap}
              draft={state.draft}
              readOnly={readOnly}
              onSectionChange={actions.setSection}
            />
          )}

          {state.stage === "vitals" && (
            <StageVitals
              bootstrap={bootstrap}
              draft={state.draft}
              readOnly={readOnly}
              onVitalChange={actions.setVital}
              onCopyPrevious={actions.copyPreviousVitals}
            />
          )}

          {state.stage === "assessment" && (
            <StageAssessment
              bootstrap={bootstrap}
              draft={state.draft}
              readOnly={readOnly}
              onSectionChange={actions.setSection}
            />
          )}

          {state.stage === "records" && (
            <StageRecords
              appointmentId={appointmentId}
              patientId={bootstrap.patient.id}
              patientName={bootstrap.patient.fullName}
              doctorName={bootstrap.appointment.doctorName}
              onCountChange={handleRecordsCount}
            />
          )}

          {state.stage === "diagnosis" && (
            <StageDiagnosis
              draft={state.draft}
              readOnly={readOnly}
              onSectionChange={actions.setSection}
            />
          )}

          {state.stage === "closure" && closure && (
            <StageClosure
              bootstrap={bootstrap}
              draft={state.draft}
              closure={closure}
              recordsCount={recordsCount}
              readOnly={readOnly}
              closing={state.closing}
              onSectionChange={actions.setSection}
              onUpdate={actions.updateClosure}
              onTogglePlanTreatment={actions.togglePlanTreatment}
              onApplyPreset={actions.applyFollowUpPreset}
              onGoToStage={actions.goToStage}
              onClose={() => void actions.closeConsultation()}
            />
          )}

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
            <button
              type="button"
              onClick={actions.goPrevious}
              disabled={isFirstStage}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink-2 transition-all duration-200 hover:-translate-x-0.5 hover:border-line disabled:pointer-events-none disabled:opacity-40"
            >
              <ArrowLeft size={15} /> Anterior
            </button>

            <span className="text-xs tabular-nums text-ink-3">
              Etapa {state.stageIndex + 1} de {CONSULTATION_STAGES.length}
            </span>

            <button
              type="button"
              onClick={actions.goNext}
              disabled={isLastStage}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition-all duration-200 hover:translate-x-0.5 hover:bg-accent hover:shadow-lg hover:shadow-accent/25 disabled:pointer-events-none disabled:bg-line disabled:shadow-none"
            >
              {state.saveState === "saving" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : null}
              Siguiente <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="min-w-0 xl:sticky xl:top-24 xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto xl:pb-4">
          <ContextRail bootstrap={bootstrap} />
        </div>
      </div>
    </div>
  );
}
