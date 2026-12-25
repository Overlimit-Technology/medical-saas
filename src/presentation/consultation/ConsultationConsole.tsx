"use client";

import { useCallback, useEffect, useState } from "react";
import VisitAttachments from "@/presentation/clinical-history/VisitAttachments";
import PatientImages from "@/presentation/pacientes/imaging/PatientImages";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Loader2, X } from "lucide-react";
import { useConsultationViewModel } from "./ConsultationViewModel";
import ClosedSummary from "./components/ClosedSummary";
import ConsultationHeader from "./components/ConsultationHeader";
import StagePanel from "./components/StagePanel";
import AiAssistCard from "./components/AiAssistCard";
import { COMPLAINT_PHRASES } from "./closure.options";
import { stepIdOf } from "./consultation.constants";
import StageAssessment from "./components/StageAssessment";
import StageClosure from "./components/StageClosure";
import StageDiagnosis from "./components/StageDiagnosis";
import StageIntake from "./components/StageIntake";
import StageModule from "./components/StageModule";
import StageNote from "./components/StageNote";
import StageRecords from "./components/StageRecords";
import { HandwrittenRx } from "./components/RxNotes";
import { ui } from "./consultation.ui";
import ExamOrdersPanel from "@/presentation/exams/ExamOrdersPanel";
import PrescriptionsPanel from "@/presentation/prescriptions/PrescriptionsPanel";
import ClinicalSnapshotButton from "@/presentation/clinical/ClinicalSnapshot";
import StageVitals from "./components/StageVitals";
import StartGate from "./components/StartGate";
import { OpenWithReason } from "@/presentation/clinical/CareGate";
import SignedVisit from "@/presentation/clinical/SignedVisit";
import { btnClass } from "@/presentation/ui/zs";

type Props = {
  appointmentId: string;
};

function ConsoleSkeleton() {
  return (
    <div className="animate-fade-in space-y-4">
      <div className="h-16 rounded-2xl bg-slate-100" />
      <div className="h-20 rounded-2xl bg-slate-100" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3">
          <div className="h-40 rounded-2xl bg-slate-100" />
          <div className="h-64 rounded-2xl bg-slate-100" />
        </div>
        <div className="h-80 rounded-2xl bg-slate-100" />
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
  // Cita ya firmada: se abre lo firmado, y escribir otra atención es una decisión aparte.
  const [again, setAgain] = useState(false);

  const handleRecordsCount = useCallback((count: number) => setObservedRecords(count), []);

  // Al cambiar de paso se vuelve arriba: cada paso empieza por su título, no a mitad de página.
  useEffect(() => {
    document.querySelector("main")?.scrollTo({ top: 0 });
  }, [state.stage]);

  if (state.loading) return <ConsoleSkeleton />;

  if (state.reasonFor) return <OpenWithReason patientId={state.reasonFor} onOpened={actions.reload} />;

  if (state.loadError || !state.bootstrap) {
    return (
      <div className="animate-rise-in mx-auto max-w-lg rounded-3xl border border-slate-100 bg-white p-8 text-center shadow-sm">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-500">
          <AlertCircle size={22} />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">No se pudo abrir la consulta</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          {state.loadError ?? "La cita no está disponible para tu usuario."}
        </p>
        <Link
          href="/agenda"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
        >
          <ArrowLeft size={15} /> Volver a la agenda
        </Link>
      </div>
    );
  }

  const { bootstrap, closure } = state;

  if (state.closeResult) {
    return (
      <>
        <ClosedSummary bootstrap={bootstrap} result={state.closeResult} />
        {state.visit?.id ? (
          <div className="mx-auto mt-4 max-w-3xl">
            <VisitAttachments visitId={state.visit.id} />
          </div>
        ) : null}
      </>
    );
  }

  const signed = bootstrap.signed[0];
  if (!state.isStarted && signed && !again) return <SignedVisit id={signed.visitId} onAgain={state.canWrite ? () => setAgain(true) : undefined} />;

  if (!state.isStarted) {
    return (
      <div className="py-4">
        {state.actionError && (
          <div className="animate-fade-in mx-auto mb-4 max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {state.actionError}
          </div>
        )}
        <StartGate
          bootstrap={bootstrap}
          canWrite={state.canWrite}
          starting={state.starting}
          isAdmin={state.role === "ADMIN"}
          onStart={(key, signer) => void actions.startConsultation(key, signer)}
        />
      </div>
    );
  }

  const readOnly = !state.canWrite;
  const isLastStage = state.stageIndex === state.stages.length - 1;
  const currentStage = state.stages[state.stageIndex];
  const isClosureStage = state.stage === "closure";
  // Especialidades: la recepcion y los bloques de evaluacion van en la misma pagina.
  const mergedIntake = Boolean(state.attention && !state.attention.classicStages && !state.attention.steps?.length);
  // Flujo guiado: el paso actual (por ejemplo "measures").
  const currentStepId = stepIdOf(state.stage);
  const currentStep = currentStepId ? state.attention?.steps?.find((step) => step.id === currentStepId) ?? null : null;
  const recordsCount =
    observedRecords ??
    bootstrap.history.records.filter((record) => record.belongsToThisAppointment).length;

  // Se receta en un solo lugar: medicina en «Diagnóstico y receta»; las demás especialidades, al terminar.
  const rxStage = state.stages.some((s) => s.key === "diagnosis") ? "diagnosis" : "closure";
  const prescriptions = <PrescriptionsPanel patientId={bootstrap.patient.id} appointmentId={appointmentId} onList={actions.setIssued} onAllergies={actions.noteAllergies} />;

  const nextStage = state.stages[state.stageIndex + 1];
  const previousStage = state.stages[state.stageIndex - 1];

  return (
    <div className="mx-auto w-full max-w-[1360px] pb-10">
      <ConsultationHeader
        patient={bootstrap.patient}
        appointment={bootstrap.appointment}
        startedAt={state.visit?.startedAt ?? null}
        saveState={state.saveState}
        isClosed={state.isClosed}
        background={state.background}
        allergies={state.allergies}
        problems={state.problems.length}
        history={bootstrap.history}
        stages={state.stages}
        current={state.stage}
        currentIndex={state.stageIndex}
        type={state.attention}
        draft={state.draft}
        recordsCount={recordsCount}
        onSelect={actions.goToStage}
        onPrevious={actions.goPrevious}
        onNext={actions.goNext}
      />

      {/* IA05: el resumen de la ficha a mano al iniciar la consulta. */}
      <div className="mb-4 flex justify-end">
        <ClinicalSnapshotButton patientId={bootstrap.patient.id} variant="ghost" />
      </div>

      {state.actionError && !isClosureStage && (
        <div className="animate-fade-in mb-5 flex items-start gap-3 rounded-2xl border border-[#e5484d]/40 bg-[#fde4e4] px-4 py-3">
          <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#b91c1c]" />
          <p className="flex-1 text-[14px] text-[#b91c1c]">{state.actionError}</p>
          <button type="button" onClick={actions.dismissError} className="shrink-0 text-[#b91c1c]/70 transition-colors hover:text-[#b91c1c]" aria-label="Cerrar aviso">
            <X size={15} />
          </button>
        </div>
      )}

      {readOnly && (
        <div className="mb-5 rounded-2xl border border-[#e8a020]/50 bg-[#fcefd6] px-4 py-3 text-[14px] text-[#8a5a0b]">
          Estás viendo la atención en modo lectura. Solo el profesional que atiende puede editarla.
        </div>
      )}

      <div key={state.stage} className="space-y-8">
        {state.stage === "intake" && (
          <StageIntake
            bootstrap={bootstrap}
            draft={state.draft}
            readOnly={readOnly}
            background={state.background}
            backgroundState={state.backgroundState}
            onSectionChange={actions.setSection}
            onBackgroundChange={actions.setBackgroundField}
            complaintPhrases={COMPLAINT_PHRASES[bootstrap.attention.specialty]}
            stageMeta={currentStage}
          />
        )}

        {state.stage === "intake" && mergedIntake && state.attention && (
          <StageModule type={state.attention} bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} placement="intake" background={state.background} onBlockChange={actions.setBlock} />
        )}

        {currentStep && state.attention && currentStage && (
          currentStep.withIntake ? (
            <>
              <StageIntake
                bootstrap={bootstrap}
                draft={state.draft}
                readOnly={readOnly}
                background={state.background}
                backgroundState={state.backgroundState}
                onSectionChange={actions.setSection}
                onBackgroundChange={actions.setBackgroundField}
                complaintPhrases={COMPLAINT_PHRASES[bootstrap.attention.specialty]}
                stageMeta={currentStage}
              />
              <StageModule type={state.attention} bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} step={currentStep.id} background={state.background} onBlockChange={actions.setBlock} />
            </>
          ) : (
            <StagePanel stage={currentStage} surface={false}>
              <StageModule type={state.attention} bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} step={currentStep.id} background={state.background} onBlockChange={actions.setBlock} />
            </StagePanel>
          )
        )}

        {state.stage === "module" && state.attention && currentStage && (
          <StagePanel stage={currentStage} surface={false}>
            <StageModule type={state.attention} bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} background={state.background} onBlockChange={actions.setBlock} />
          </StagePanel>
        )}

        {bootstrap.clinicalAi.enabled && (state.stage === "note" || (state.stage === "assessment" && !mergedIntake)) && (
          <AiAssistCard appointmentId={appointmentId} value={state.draft.sections.aiNotes ?? ""} readOnly={readOnly} onSectionChange={actions.setSection} />
        )}

        {state.stage === "note" && state.attention && currentStage && (
          <StageNote stage={currentStage} type={state.attention} draft={state.draft} readOnly={readOnly} onBlockChange={actions.setBlock} />
        )}

        {(state.stage === "vitals" || state.stage === "assessment") && (
          <StageVitals bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} onVitalChange={actions.setVital} onCopyPrevious={actions.copyPreviousVitals} />
        )}

        {state.stage === "assessment" && (
          <StageAssessment bootstrap={bootstrap} draft={state.draft} readOnly={readOnly} onSectionChange={actions.setSection} />
        )}

        {(state.stage === "records" || state.stage === "assessment") && (
          <details className="group rounded-[22px] border border-[#dce3e8] bg-[#ffffff] px-5 py-4" open={state.stage === "records"}>
            <summary className="cursor-pointer list-none font-display text-[16px] font-bold text-[#0d1b2a]">
              Formularios con plantilla <span className="font-sans text-[13px] font-normal text-[#4a5c6d]">· opcional</span>
            </summary>
            <div className="mt-4">
              <StageRecords
                appointmentId={appointmentId}
                patientId={bootstrap.patient.id}
                patientName={bootstrap.patient.fullName}
                doctorName={bootstrap.appointment.doctorName}
                onCountChange={handleRecordsCount}
              />
            </div>
          </details>
        )}

        {state.stage === "diagnosis" && <StageDiagnosis draft={state.draft} allergies={state.allergies.text} readOnly={readOnly} onSectionChange={actions.setSection} />}

        {state.stage === rxStage && (
          <HandwrittenRx section={state.draft.sections.prescription} issued={state.issued} readOnly={readOnly} onClear={() => actions.setSection("prescription", "")} />
        )}

        {state.stage === rxStage &&
          (rxStage === "diagnosis" ? (
            <section className={ui.card}>
              <h3 className={`${ui.cardTitle} mb-4`}>Receta</h3>
              {prescriptions}
            </section>
          ) : (
            <details className="group rounded-[22px] border border-[#dce3e8] bg-[#ffffff] px-5 py-4">
              <summary className="cursor-pointer list-none font-display text-[16px] font-bold text-[#0d1b2a]">
                Receta <span className="font-sans text-[13px] font-normal text-[#4a5c6d]">· opcional</span>
              </summary>
              <div className="mt-4">{prescriptions}</div>
            </details>
          ))}

        {state.stage === rxStage && (
          <details className="group rounded-[22px] border border-[#dce3e8] bg-[#ffffff] px-5 py-4">
            <summary className="cursor-pointer list-none font-display text-[16px] font-bold text-[#0d1b2a]">
              Órdenes de examen <span className="font-sans text-[13px] font-normal text-[#4a5c6d]">· opcional</span>
            </summary>
            <div className="mt-4">
              <ExamOrdersPanel patientId={bootstrap.patient.id} patientName={bootstrap.patient.fullName} patientRun={bootstrap.patient.run} appointmentId={appointmentId} />
            </div>
          </details>
        )}

        {state.stage === "closure" && closure && (
          <StageClosure
            bootstrap={bootstrap}
            attention={state.attention}
            draft={state.draft}
            closure={closure}
            issued={state.issued}
            allergies={state.allergies}
            problems={state.problems}
            onGoTo={actions.goToStage}
            onFix={actions.applyFix}
            readOnly={readOnly}
            closing={state.closing}
            error={state.actionError}
            onSectionChange={actions.setSection}
            onUpdate={actions.updateClosure}
            onBlockChange={actions.setBlock}
            onToggleList={actions.toggleClosureList}
            onApplyPreset={actions.applyFollowUpPreset}
            onClose={(outcome) => void actions.closeConsultation(outcome)}
          />
        )}
      </div>

      {/* Lo que trae la persona (CD, fotos, exámenes en PDF) y lo que ya tenía, sin salir de la consulta. */}
      {state.visit?.id ? (
        <div className="mt-6 flex flex-col gap-4">
          <PatientImages compact readOnly={readOnly} patient={bootstrap.patient} links={{ appointmentId, clinicalVisitId: state.visit.id }} title="Imágenes y exámenes" />
          <VisitAttachments visitId={state.visit.id} />
        </div>
      ) : null}

      {/* Al terminar de llenar un paso largo, el siguiente queda a mano sin volver arriba. */}
      {!isLastStage && (
        <div className="mt-8 flex items-center justify-between gap-3 max-sm:flex-col-reverse max-sm:items-stretch">
          {previousStage ? (
            <button type="button" onClick={actions.goPrevious} className={btnClass("quiet", "sm")}>
              <ArrowLeft size={15} /> {previousStage.label}
            </button>
          ) : (
            <span />
          )}
          {nextStage && (
            <button type="button" onClick={actions.goNext} className={btnClass("primary", "md")}>
              {state.saveState === "saving" ? <Loader2 size={16} className="animate-spin" /> : null}
              Siguiente: {nextStage.label} <ArrowRight size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
