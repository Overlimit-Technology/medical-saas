"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ChevronDown, PenLine, X } from "lucide-react";
import { OpenWithReason } from "@/presentation/clinical/CareGate";
import { ClinicalSnapshotPanel } from "@/presentation/clinical/ClinicalSnapshot";
import SignedVisit from "@/presentation/clinical/SignedVisit";
import VisitAttachments from "@/presentation/clinical-history/VisitAttachments";
import ExamOrdersPanel from "@/presentation/exams/ExamOrdersPanel";
import PatientImages from "@/presentation/pacientes/imaging/PatientImages";
import PrescriptionsPanel from "@/presentation/prescriptions/PrescriptionsPanel";
import { Button, SidePanel, Skeleton, useToast } from "@/presentation/ui";
import { btnClass } from "@/presentation/ui/zs";
import { useConsultationViewModel, type VisitProps } from "./ConsultationViewModel";
import { ui } from "./consultation.ui";
import AttentionForms from "./components/AttentionForms";
import AttentionTypePicker from "./components/AttentionTypePicker";
import ClosedSummary from "./components/ClosedSummary";
import NextVisit from "./components/NextVisit";
import PatientSide from "./components/PatientSide";
import Referral from "./components/Referral";
import ReviewSign from "./components/ReviewSign";
import { HandwrittenRx } from "./components/RxNotes";
import StartGate from "./components/StartGate";
import VisitHeader from "./components/VisitHeader";
import VisitNote from "./components/VisitNote";

const COLUMNS = "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[250px_minmax(0,1fr)_310px]";
/** Las columnas de los lados quedan fijas y se mueven por su cuenta; la nota manda. */
const SIDE = "lg:sticky lg:top-[108px] lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto lg:overscroll-contain lg:pb-4 [scrollbar-width:thin]";

function Loading() {
  return (
    <div role="status" aria-label="Abriendo la atención" className="mx-auto w-full max-w-[1480px]">
      <Skeleton className="mb-4 h-24 rounded-[22px]" />
      <div className={COLUMNS}>
        <Skeleton className="h-80 rounded-[22px] max-xl:hidden" />
        <div className="flex flex-col gap-4"><Skeleton className="h-32 rounded-[22px]" /><Skeleton className="h-64 rounded-[22px]" /></div>
        <Skeleton className="h-64 rounded-[22px]" />
      </div>
    </div>
  );
}

function Notice({ tone, children, action }: { tone: "red" | "amber"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role={tone === "red" ? "alert" : "status"} className={`mb-4 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 text-[14px] text-[#0d1b2a] ${tone === "red" ? "border-[#e5484d]/40 bg-[#fde4e4]" : "border-[#e8a020]/50 bg-[#fcefd6]"}`}>
      <AlertCircle size={17} className={`shrink-0 ${tone === "red" ? "text-[#b91c1c]" : "text-[#8a5a0b]"}`} aria-hidden />
      <p className="min-w-0 flex-1">{children}</p>
      {action}
    </div>
  );
}

/**
 * La consulta, en una sola pantalla: a la izquierda lo que trae la persona, al centro la nota de hoy y a la derecha lo
 * que se lleva (próxima hora, receta, exámenes). Se guarda sola y termina en «Firmar».
 */
export default function ConsultationConsole({ appointmentId }: { appointmentId: string }) {
  const { state, actions, repo } = useConsultationViewModel(appointmentId);
  const direct = useSearchParams().get("atender") === "1";
  const toast = useToast();
  const [panel, setPanel] = useState<null | "review" | "type" | "snapshot">(null);
  // Bajo 1280 px no cabe la columna de la izquierda: se abre con un botón.
  const [showSide, setShowSide] = useState(false);
  // Cita ya firmada: se abre lo firmado, y escribir otra atención es una decisión aparte.
  const [again, setAgain] = useState(false);
  const started = Boolean(state.visit);

  // Al volver atrás o recargar no se empieza sola otra vez.
  useEffect(() => {
    if (started && direct) window.history.replaceState(null, "", window.location.pathname);
  }, [started, direct]);

  /** Lleva a un campo o a una parte de la nota, aunque esté en la columna recogida. */
  const goTo = useCallback((id: string) => {
    setPanel(null);
    if (id.startsWith("bg-")) setShowSide(true);
    // Después de cerrarse el panel, que al salir devuelve el foco a donde estaba.
    window.setTimeout(() => {
      const target = document.getElementById(id);
      if (!target) return;
      const field = target.matches("input,textarea,button") ? target : null;
      target.scrollIntoView({ block: field ? "center" : "start", behavior: "smooth" });
      field?.focus({ preventScroll: true });
    }, 80);
  }, []);

  if (state.loading) return <Loading />;
  if (state.reasonFor) return <OpenWithReason patientId={state.reasonFor} onOpened={actions.reload} />;
  if (state.loadError) {
    return (
      <div className={`${ui.card} mx-auto mt-6 max-w-lg text-center`}>
        <h1 className={ui.cardTitle}>No se pudo abrir la atención</h1>
        <p role="alert" className="mt-1.5 text-[14px] text-[#4a5c6d]">{state.loadError}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href="/agenda" className={btnClass("quiet", "sm")}><ArrowLeft size={15} aria-hidden /> Volver a la agenda</Link>
          <button type="button" onClick={actions.reload} className={btnClass("primary", "sm")}>Probar de nuevo</button>
        </div>
      </div>
    );
  }
  // Sin datos y sin error falta el PIN: el candado va encima.
  const { bootstrap, background, closure } = state;
  if (!bootstrap || !background || !closure) return <Loading />;

  if (state.closeResult) {
    return (
      <>
        <ClosedSummary bootstrap={bootstrap} result={state.closeResult} returnsAt={closure.next === "single" ? closure.slot?.startAt ?? null : null} />
        {state.visit?.id ? <div className="mx-auto mt-4 max-w-3xl"><VisitAttachments visitId={state.visit.id} /></div> : null}
      </>
    );
  }

  if (!started) {
    const signed = bootstrap.signed[0];
    if (signed && !again) return <SignedVisit id={signed.visitId} onAgain={state.canWrite ? () => setAgain(true) : undefined} />;
    return <StartGate state={{ ...state, bootstrap }} actions={actions} direct={direct && !again} />;
  }

  const readOnly = !state.canWrite || Boolean(state.elsewhere) || state.busy === "sign";
  const props: VisitProps = { appointmentId, state: { ...state, bootstrap, background, closure }, actions, repo, readOnly };
  const { patient } = bootstrap;
  const previous = bootstrap.history.totalVisits;

  // En piel y estética las fotos son parte de la nota: van al centro, para comparar antes y después.
  const photosFirst = bootstrap.attention.specialty === "dermo";
  const images = <PatientImages compact readOnly={readOnly} patient={patient} links={{ appointmentId, clinicalVisitId: state.visit!.id }} title={photosFirst ? "Fotos de antes y después" : "Imágenes"} />;

  const sign = (
    <button type="button" onClick={() => setPanel("review")} className={btnClass("primary", "md", "max-sm:w-full max-sm:justify-center")}><PenLine size={17} aria-hidden /> Revisar y firmar{state.problems.length ? <span className="ml-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#b91c1c] px-1 text-[12px] font-bold text-white" title="Hay datos por corregir">{state.problems.length}</span> : null}</button>
  );

  const changeType = async (key: string) => {
    if (key === state.attention?.key) return setPanel(null);
    const moved = await actions.changeType(key);
    if (!moved) return;
    setPanel(null);
    toast({ tone: "success", message: moved.length ? `Listo. Lo que habías escrito en ${moved.join(", ").toLowerCase()} pasó a la nota.` : "Listo. Lo que habías escrito sigue ahí." });
  };

  return (
    <div className="mx-auto w-full max-w-[1480px] pb-10">
      <VisitHeader {...props} onReview={() => setPanel("review")} onChangeType={() => setPanel("type")} onSnapshot={() => setPanel("snapshot")} onGoTo={goTo} />

      {state.elsewhere === "tab" ? (
        <Notice tone="amber" action={<Button size="sm" onClick={() => void actions.takeOver()}>Seguir aquí</Button>}>Abriste esta atención en otra pestaña. Aquí quedó en lectura para no pisar lo que escribas allá.</Notice>
      ) : state.elsewhere === "person" ? (
        <Notice tone="amber" action={<Button size="sm" onClick={() => void actions.takeOver()}>Traer sus cambios</Button>}>Otra persona escribió en esta atención. Trae sus cambios para seguir; lo tuyo no se pierde.</Notice>
      ) : !state.canWrite ? (
        <Notice tone="amber">Estás mirando la atención. Solo {bootstrap.appointment.doctorName} puede escribir en ella.</Notice>
      ) : null}
      {state.actionError && panel !== "review" ? (
        <Notice tone="red" action={<button type="button" aria-label="Cerrar aviso" onClick={actions.dismissError} className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/60"><X size={16} aria-hidden /></button>}>{state.actionError}</Notice>
      ) : null}
      {state.saveError && (state.saveState === "error" || state.backgroundState === "error") ? <Notice tone="red">{state.saveError} Lo escrito sigue aquí y se vuelve a intentar solo.</Notice> : null}

      <button type="button" aria-expanded={showSide} aria-controls="visit-side" onClick={() => setShowSide((v) => !v)} className={`${ui.soft} mb-3 min-h-10 xl:hidden`}>
        Antecedentes y visitas anteriores{previous ? ` (${previous})` : ""} <ChevronDown size={15} className={showSide ? "rotate-180" : ""} aria-hidden />
      </button>

      <div className={COLUMNS}>
        <aside id="visit-side" aria-label="Lo que trae la persona" className={`${showSide ? "" : "max-xl:hidden"} min-w-0 max-xl:col-span-full xl:sticky xl:top-[108px] xl:max-h-[calc(100vh-140px)] xl:overflow-y-auto xl:overscroll-contain xl:pb-4 [scrollbar-width:thin]`}>
          <PatientSide {...props} />
        </aside>

        <div className="min-w-0">
          <VisitNote {...props} photos={photosFirst ? images : null} />
          {readOnly ? null : <div className="mt-5 flex justify-end max-lg:hidden">{sign}</div>}
        </div>

        <aside aria-label="Lo que se lleva" className={`flex min-w-0 flex-col gap-3 ${SIDE}`}>
          <NextVisit {...props} />
          <div className="empty:hidden">
            <HandwrittenRx section={state.draft.sections.prescription} issued={state.issued} readOnly={readOnly} onClear={() => actions.setSection("prescription", "")} />
            <PrescriptionsPanel card readOnly={readOnly} patientId={patient.id} appointmentId={appointmentId} onList={actions.setIssued} onAllergies={actions.noteAllergies} />
          </div>
          <ExamOrdersPanel card readOnly={readOnly} patientId={patient.id} patientName={patient.fullName} patientRun={patient.run} appointmentId={appointmentId} />
          {photosFirst ? null : images}
          <AttentionForms {...props} />
          <Referral {...props} />
          <VisitAttachments visitId={state.visit!.id} />
        </aside>
        {/* Con las tarjetas una bajo otra, firmar es lo último. */}
        {readOnly ? null : <div className="flex justify-end lg:hidden">{sign}</div>}
      </div>

      <ReviewSign {...props} open={panel === "review"} onClose={() => setPanel(null)} onGoTo={goTo} />
      <SidePanel open={panel === "type"} onClose={() => setPanel(null)} width={760} title="Tipo de atención" description="Lo que ya escribiste no se pierde: si el nuevo tipo no tiene ese campo, pasa a la nota.">
        <AttentionTypePicker
          types={bootstrap.attention.types}
          selectedKey={state.attention?.key ?? null}
          suggestedKey={null}
          preselectedKey={bootstrap.attention.preselectedKey}
          canManage={false}
          canShare={false}
          onSelect={(key) => void changeType(key)}
          onTypesChange={() => undefined}
        />
      </SidePanel>
      <ClinicalSnapshotPanel patientId={patient.id} name={patient.fullName} open={panel === "snapshot"} onClose={() => setPanel(null)} />
    </div>
  );
}
