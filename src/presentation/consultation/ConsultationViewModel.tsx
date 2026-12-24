"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthRepositoryHttp } from "@/data/auth/AuthRepository";
import { ConsultationsRepositoryHttp } from "@/data/consultations/ConsultationsRepository";
import { GetCurrentSessionUseCase } from "@/domain/auth/usecases/GetCurrentSessionUseCase";
import type {
  ConsultationAllergies,
  ConsultationBootstrap,
  ConsultationClosureInput,
  ConsultationClosureResult,
  ConsultationDraft,
  ConsultationPrescription,
  ConsultationSectionKey,
  ConsultationVisit,
  ConsultationVitalKey,
  PatientBackgroundData,
} from "@/domain/consultations/entities/Consultation";
import { ClinicalLockedClientError, NotInCareClientError } from "@/data/consultations/ConsultationsRepository";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { SPECIALTY_LABEL, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { measureProblems, vitalProblems } from "@/lib/clinical/vitals";
import { saysNoAllergies } from "@/lib/prescriptions/recognize";
import {
  CloseConsultationUseCase,
  GetConsultationUseCase,
  SaveConsultationDraftUseCase,
  StartConsultationUseCase,
} from "@/domain/consultations/usecases/ConsultationsUseCases";
import {
  AUTOSAVE_DELAY_MS,
  stagesFor,
  type ConsultationStageKey,
} from "./consultation.constants";
import {
  addDays,
  fromDateTimeInputs,
  closureSections,
  minutesBetween,
  toDateInputValue,
  toTimeInputValue,
} from "./consultation.utils";

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error";
export type FollowUpMode = "none" | "single" | "plan";

export type ClosureForm = {
  followUpMode: FollowUpMode;
  followUpDate: string;
  followUpTime: string;
  followUpDuration: string;
  followUpBoxId: string;
  followUpNotes: string;
  planSessions: string;
  planFrequency: string;
  planObjective: string;
  planTechniques: string[];
  referralOn: boolean;
  referralTo: string;
  referralReason: string;
  referralSessions: string;
  referralFrequency: string;
  referralTechniques: string[];
  referralPriority: "normal" | "preferente" | "urgente";
  outcome: "COMPLETED" | "NO_SHOW";
};

/** Un valor imposible impide firmar: se dice cuál es, en qué paso está y, si se adivina, cómo queda bien. */
export type SignProblem = {
  id: string;
  label: string;
  problem: string;
  stage: ConsultationStageKey;
  fix: { label: string; vitals?: Partial<Record<ConsultationVitalKey, string>>; blocks?: Record<string, string> } | null;
};

const EMPTY_DRAFT: ConsultationDraft = { sections: {}, vitals: {}, blocks: {} };

function buildInitialClosure(bootstrap: ConsultationBootstrap): ClosureForm {
  const start = new Date(bootstrap.appointment.startAt);
  const suggested = addDays(start, 7);

  return {
    followUpMode: "none",
    followUpDate: toDateInputValue(suggested),
    followUpTime: toTimeInputValue(start),
    followUpDuration: String(
      minutesBetween(bootstrap.appointment.startAt, bootstrap.appointment.endAt)
    ),
    followUpBoxId: bootstrap.appointment.boxId,
    followUpNotes: "",
    planSessions: "10",
    planFrequency: "3",
    planObjective: "",
    planTechniques: [],
    referralOn: false,
    referralTo: "",
    referralReason: "",
    referralSessions: "",
    referralFrequency: "3",
    referralTechniques: [],
    referralPriority: "normal",
    outcome: "COMPLETED",
  };
}

export function useConsultationViewModel(appointmentId: string) {
  const [bootstrap, setBootstrap] = useState<ConsultationBootstrap | null>(null);
  const [visit, setVisit] = useState<ConsultationVisit | null>(null);
  const [draft, setDraft] = useState<ConsultationDraft>(EMPTY_DRAFT);
  const [stage, setStage] = useState<ConsultationStageKey>("intake");
  const [role, setRole] = useState<string | null>(null);
  const [attention, setAttention] = useState<AttentionTypeDef | null>(null);
  const [background, setBackground] = useState<PatientBackgroundData | null>(null);
  const [backgroundState, setBackgroundState] = useState<SaveState>("idle");
  const [backgroundRevision, setBackgroundRevision] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // La administración abre una consulta ajena con un motivo.
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const [closure, setClosure] = useState<ClosureForm | null>(null);
  const [closing, setClosing] = useState(false);
  const [closeResult, setCloseResult] = useState<ConsultationClosureResult | null>(null);
  // Recetas emitidas en esta cita: salen en el documento tal como se emitieron.
  const [issued, setIssued] = useState<ConsultationPrescription[]>([]);

  // Contador de ediciones: dispara el autoguardado sin confundir la hidratacion
  // inicial del borrador con un cambio del profesional.
  const [revision, setRevision] = useState(0);
  const draftRef = useRef<ConsultationDraft>(EMPTY_DRAFT);
  draftRef.current = draft;
  const backgroundRef = useRef<PatientBackgroundData | null>(null);
  backgroundRef.current = background;

  const useCases = useMemo(() => {
    const repo = new ConsultationsRepositoryHttp();
    return {
      repo,
      get: new GetConsultationUseCase(repo),
      start: new StartConsultationUseCase(repo),
      save: new SaveConsultationDraftUseCase(repo),
      close: new CloseConsultationUseCase(repo),
      session: new GetCurrentSessionUseCase(new AuthRepositoryHttp()),
    };
  }, []);

  const canWrite = role === "DOCTOR";
  const isStarted = Boolean(visit);
  const isClosed = Boolean(closeResult);

  // ------------------------------------------------------------------- carga

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      setReasonFor(null);

      try {
        const session = await useCases.session.execute();
        if (!cancelled) setRole(session.role);
      } catch {
        if (!cancelled) setRole(null);
      }

      try {
        const data = await useCases.get.execute(appointmentId);
        if (cancelled) return;

        setBootstrap(data);
        setDraft({ ...data.draft, blocks: data.draft.blocks ?? {} });
        setVisit(data.visit);
        setAttention(data.attention.selected);
        setBackground(data.background);
        setIssued(data.prescriptions);
        setClosure(buildInitialClosure(data));
      } catch (error) {
        // Con la ficha bloqueada no es un error: el candado la muestra y al desbloquear se recarga.
        if (error instanceof ClinicalLockedClientError) return;
        if (!cancelled && error instanceof NotInCareClientError) return setReasonFor(error.patientId);
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "No se pudo cargar la consulta."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [appointmentId, useCases, reloadKey]);

  // ---------------------------------------------------------- autoguardado

  const flushDraft = useCallback(async () => {
    if (!visit || !canWrite) return;

    setSaveState("saving");
    try {
      const result = await useCases.save.execute(appointmentId, draftRef.current);
      setLastSavedAt(result.savedAt);
      setSaveState("saved");
    } catch (error) {
      setSaveState("error");
      if (error instanceof ClinicalLockedClientError) return;
      setActionError(error instanceof Error ? error.message : "No se pudo guardar el avance.");
    }
  }, [appointmentId, canWrite, useCases, visit]);

  const flushBackground = useCallback(async () => {
    const data = backgroundRef.current;
    if (!data || !canWrite) return;
    setBackgroundState("saving");
    try {
      const { updatedAt } = await useCases.repo.saveBackground(appointmentId, {
        allergies: data.allergies,
        diseases: data.diseases,
        medications: data.medications,
        surgeries: data.surgeries,
        contraindications: data.contraindications ?? "",
      });
      setBackground((current) => (current ? { ...current, updatedAt } : current));
      setBackgroundState("saved");
    } catch (error) {
      setBackgroundState("error");
      if (!(error instanceof ClinicalLockedClientError)) {
        setActionError(error instanceof Error ? error.message : "No se pudieron guardar los antecedentes.");
      }
    }
  }, [appointmentId, canWrite, useCases]);

  useEffect(() => {
    if (backgroundRevision === 0 || !canWrite) return;
    setBackgroundState("pending");
    const timer = window.setTimeout(() => void flushBackground(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [backgroundRevision, canWrite, flushBackground]);

  // Al desbloquear con el PIN: si la ficha no alcanzo a cargar, se carga; si quedo algo sin guardar, se guarda.
  useEffect(() => {
    const onUnlocked = () => {
      if (!bootstrap) setReloadKey((k) => k + 1);
      else {
        if (saveState === "error" || saveState === "pending") void flushDraft();
        if (backgroundState === "error") void flushBackground();
      }
    };
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
  }, [bootstrap, saveState, backgroundState, flushDraft, flushBackground]);

  useEffect(() => {
    // Mientras se firma no se autoguarda: la firma ya lleva todo lo escrito.
    if (revision === 0 || !visit || !canWrite || isClosed || closing) return;

    setSaveState("pending");
    const timer = window.setTimeout(() => void flushDraft(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [revision, visit, canWrite, isClosed, closing, flushDraft]);

  // Aviso del navegador si se intenta salir con cambios sin confirmar.
  useEffect(() => {
    if (saveState === "idle" || saveState === "saved") return;

    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [saveState]);

  // ---------------------------------------------------------------- acciones

  const startConsultation = useCallback(async (attentionTypeKey: string, consentSigner: string | null) => {
    setStarting(true);
    setActionError(null);

    try {
      const started = await useCases.start.execute(appointmentId, {
        attentionTypeKey,
        consent: consentSigner ? { signerName: consentSigner } : null,
      });
      setVisit(started);
      setAttention(bootstrap?.attention.types.find((type) => type.key === attentionTypeKey) ?? null);
      setStage("intake");
    } catch (error) {
      if (!(error instanceof ClinicalLockedClientError)) {
        setActionError(error instanceof Error ? error.message : "No se pudo iniciar la consulta.");
      }
    } finally {
      setStarting(false);
    }
  }, [appointmentId, bootstrap, useCases]);

  const setBlock = useCallback((fieldId: string, value: string) => {
    setDraft((previous) => ({ ...previous, blocks: { ...(previous.blocks ?? {}), [fieldId]: value } }));
    setRevision((current) => current + 1);
  }, []);

  /** Antecedentes generales: alergias y farmacos tambien quedan en la atencion de hoy. */
  const setBackgroundField = useCallback(
    (key: keyof Omit<PatientBackgroundData, "updatedAt">, value: string) => {
      setBackground((current) => (current ? { ...current, [key]: value } : current));
      setBackgroundRevision((current) => current + 1);
      if (key === "allergies" || key === "medications") {
        const section = key === "allergies" ? "allergies" : "currentMedication";
        setDraft((previous) => ({ ...previous, sections: { ...previous.sections, [section]: value } }));
        setRevision((current) => current + 1);
      }
    },
    []
  );

  /** Al recetar se anotaron sus alergias: ya quedaron en la ficha; aquí se muestran y pasan a la atención de hoy. */
  const noteAllergies = useCallback((text: string) => {
    setBackground((current) => (current ? { ...current, allergies: text } : current));
    setDraft((previous) => ({ ...previous, sections: { ...previous.sections, allergies: text } }));
    setRevision((current) => current + 1);
  }, []);

  const setSection = useCallback((key: ConsultationSectionKey, value: string) => {
    setDraft((previous) => ({
      ...previous,
      sections: { ...previous.sections, [key]: value },
    }));
    setRevision((current) => current + 1);
  }, []);

  const setVital = useCallback((key: ConsultationVitalKey, value: string) => {
    setDraft((previous) => ({
      ...previous,
      vitals: { ...previous.vitals, [key]: value },
    }));
    setRevision((current) => current + 1);
  }, []);

  /** Copia las ultimas mediciones conocidas a los campos que siguen vacios. */
  const copyPreviousVitals = useCallback(() => {
    if (!bootstrap) return;

    setDraft((previous) => {
      const vitals = { ...previous.vitals };
      for (const [key, reading] of Object.entries(bootstrap.history.lastVitals)) {
        const vitalKey = key as ConsultationVitalKey;
        if (!vitals[vitalKey]?.trim() && reading) {
          vitals[vitalKey] = String(reading.value).replace(".", ",");
        }
      }
      return { ...previous, vitals };
    });
    setRevision((current) => current + 1);
  }, [bootstrap]);

  const updateClosure = useCallback(<K extends keyof ClosureForm>(key: K, value: ClosureForm[K]) => {
    setClosure((previous) => (previous ? { ...previous, [key]: value } : previous));
    setActionError(null);
  }, []);

  /** Agrega o quita una opcion de una lista del cierre (tecnicas del plan o de la derivacion). */
  const toggleClosureList = useCallback((key: "planTechniques" | "referralTechniques", option: string) => {
    setClosure((previous) => {
      if (!previous) return previous;
      const list = previous[key];
      return { ...previous, [key]: list.includes(option) ? list.filter((item) => item !== option) : [...list, option] };
    });
  }, []);

  /** Atajo "vuelve en N días": mueve la fecha manteniendo la hora elegida. */
  const applyFollowUpPreset = useCallback(
    (days: number) => {
      if (!bootstrap) return;
      const base = new Date(bootstrap.appointment.startAt);
      updateClosure("followUpDate", toDateInputValue(addDays(base, days)));
    },
    [bootstrap, updateClosure]
  );

  /** Sus alergias, de un solo lugar: el encabezado, la receta y el documento dicen lo mismo. */
  const savedAllergies = bootstrap?.allergies.status;
  const allergies = useMemo<ConsultationAllergies>(() => {
    const text = (background?.allergies ?? "").trim();
    if (text) return { text, status: saysNoAllergies(text) ? "none" : "recorded" };
    return { text: "", status: savedAllergies === "unreadable" ? "unreadable" : "missing" };
  }, [background?.allergies, savedAllergies]);

  /** Valores imposibles: mientras haya uno no se firma. Cada uno dice en qué paso está. */
  const problems = useMemo<SignProblem[]>(() => {
    const keys = stagesFor(attention).map((item) => item.key);
    const stageOf = (fieldId: string): ConsultationStageKey => {
      const block = attention?.blocks.find((b) => b.fields.some((f) => f.id === fieldId));
      const wanted: ConsultationStageKey = block?.step ? `step:${block.step}` : block?.placement ?? "module";
      return keys.includes(wanted) ? wanted : keys.includes("module") ? "module" : keys[0];
    };
    return [
      ...vitalProblems(draft.vitals).map((p) => {
        const values = Object.values(p.fix ?? {});
        return { id: p.label, label: p.label, problem: p.problem, stage: "assessment" as const, fix: p.fix ? { label: values.length > 1 ? "Darlas vuelta" : `Cambiar a ${values[0]}`, vitals: p.fix } : null };
      }),
      ...measureProblems(attention, draft.blocks).map((p) => ({ id: p.id, label: p.label, problem: p.problem, stage: stageOf(p.id), fix: p.fix ? { label: `Cambiar a ${p.fix}`, blocks: { [p.id]: p.fix } } : null })),
    ];
  }, [attention, draft.blocks, draft.vitals]);

  const applyFix = useCallback((problem: SignProblem) => {
    const { fix } = problem;
    if (!fix) return;
    setDraft((previous) => ({ ...previous, vitals: { ...previous.vitals, ...fix.vitals }, blocks: { ...(previous.blocks ?? {}), ...fix.blocks } }));
    setRevision((current) => current + 1);
  }, []);

  /** Traduce el formulario de cierre al contrato del dominio. */
  const buildClosureInput = useCallback((override?: ClosureForm["outcome"]): ConsultationClosureInput | { error: string } => {
    if (!closure || !bootstrap) return { error: "La consulta aún no está lista." };
    const outcome = override ?? closure.outcome;

    let followUp: ConsultationClosureInput["followUp"] = null;

    if (closure.followUpMode !== "none" && outcome === "COMPLETED") {
      const startAt = fromDateTimeInputs(closure.followUpDate, closure.followUpTime);
      if (!startAt) return { error: "Indica fecha y hora del próximo control." };
      if (startAt.getTime() <= Date.now()) {
        return { error: "El próximo control debe quedar en el futuro." };
      }

      const durationMinutes = Number(closure.followUpDuration);
      if (!Number.isFinite(durationMinutes) || durationMinutes < 5) {
        return { error: "La duración del control debe ser de al menos 5 minutos." };
      }

      if (closure.followUpMode === "single") {
        followUp = {
          mode: "single",
          startAt: startAt.toISOString(),
          durationMinutes,
          boxId: closure.followUpBoxId || bootstrap.appointment.boxId,
          notes: closure.followUpNotes.trim() || null,
        };
      } else {
        const totalSessions = Number(closure.planSessions);
        const frequencyDays = Number(closure.planFrequency);

        if (!Number.isInteger(totalSessions) || totalSessions < 2) {
          return { error: "Un plan necesita al menos 2 sesiones." };
        }
        if (!Number.isInteger(frequencyDays) || frequencyDays < 1) {
          return { error: "Indica cada cuántos días se repite la sesión." };
        }

        const label = SPECIALTY_LABEL[bootstrap.attention.specialty];
        const objective = closure.planObjective.trim();
        followUp = {
          mode: "plan",
          name: (objective ? `${label}: ${objective}` : `Plan de ${label.toLowerCase()}`).slice(0, 120),
          startAt: startAt.toISOString(),
          durationMinutes,
          boxId: closure.followUpBoxId || bootstrap.appointment.boxId,
          totalSessions,
          frequencyDays,
          treatmentIds: [],
          notes: closure.followUpNotes.trim() || null,
        };
      }
    }

    if (closure.referralOn && outcome === "COMPLETED" && !closure.referralTo) {
      return { error: "Elige a qué especialidad derivas al paciente." };
    }

    // El plan y la derivacion se guardan como texto en la atencion: asi salen en el documento firmado.
    const sections = { ...draftRef.current.sections };
    if (outcome === "COMPLETED") Object.assign(sections, closureSections(closure));
    const draft = { ...draftRef.current, sections };

    return { visitId: visit?.id ?? null, draft, followUp, charge: null, outcome };
  }, [bootstrap, closure, visit]);

  const closeConsultation = useCallback(async (outcome?: ClosureForm["outcome"]) => {
    const input = buildClosureInput(outcome);
    if ("error" in input) {
      setActionError(input.error);
      return;
    }
    // Un valor imposible no se firma. El servidor lo revisa otra vez.
    if (input.outcome === "COMPLETED" && problems.length) {
      setActionError("Hay un valor que no es posible. Corrígelo para firmar.");
      return;
    }

    setClosing(true);
    setActionError(null);

    try {
      const result = await useCases.close.execute(appointmentId, input);
      setCloseResult(result);
      setSaveState("saved");
    } catch (error) {
      // Falta el PIN: el candado aparece encima y, al ponerlo, se firma de nuevo.
      if (error instanceof ClinicalLockedClientError) return;
      setActionError(error instanceof Error ? error.message : "No se pudo cerrar la consulta.");
    } finally {
      setClosing(false);
    }
  }, [appointmentId, buildClosureInput, problems, useCases]);

  // ------------------------------------------------------------- navegacion

  const stages = useMemo(() => stagesFor(attention), [attention]);
  const stageIndex = Math.max(0, stages.findIndex((item) => item.key === stage));
  // Si la etapa guardada no existe en este tipo (por ejemplo "intake" en un flujo guiado), se parte por la primera.
  const currentStageKey = stages[stageIndex]?.key ?? stage;

  const goToStage = useCallback((next: ConsultationStageKey) => {
    setStage(next);
    setActionError(null);
  }, []);

  const goNext = useCallback(() => {
    const next = stages[stageIndex + 1];
    if (next) goToStage(next.key);
  }, [goToStage, stageIndex, stages]);

  const goPrevious = useCallback(() => {
    const previous = stages[stageIndex - 1];
    if (previous) goToStage(previous.key);
  }, [goToStage, stageIndex, stages]);

  return {
    state: {
      bootstrap,
      visit,
      draft,
      stage: currentStageKey,
      stageIndex,
      stages,
      attention,
      background,
      backgroundState,
      role,
      canWrite,
      isStarted,
      isClosed,
      loading,
      loadError,
      reasonFor,
      starting,
      actionError,
      saveState,
      lastSavedAt,
      closure,
      closing,
      closeResult,
      issued,
      allergies,
      problems,
    },
    actions: {
      startConsultation,
      setSection,
      setVital,
      setBlock,
      setBackgroundField,
      copyPreviousVitals,
      updateClosure,
      toggleClosureList,
      applyFollowUpPreset,
      closeConsultation,
      setIssued,
      noteAllergies,
      applyFix,
      flushDraft,
      goToStage,
      goNext,
      goPrevious,
      dismissError: () => setActionError(null),
      reload: () => setReloadKey((k) => k + 1),
    },
  };
}
