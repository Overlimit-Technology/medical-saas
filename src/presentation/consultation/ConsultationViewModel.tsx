"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthRepositoryHttp } from "@/data/auth/AuthRepository";
import {
  ClinicalLockedClientError,
  ConsultationsRepositoryHttp,
  EditedElsewhereClientError,
  NotInCareClientError,
} from "@/data/consultations/ConsultationsRepository";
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
import { SPECIALTY_LABEL, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { closureText, readClosure, type Closure } from "@/lib/clinical/closure";
import { measureProblems, vitalProblems } from "@/lib/clinical/vitals";
import { saysNoAllergies } from "@/lib/prescriptions/recognize";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { minutesBetween } from "./consultation.utils";

export type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

/** Algo que impide firmar: cuál es, en qué campo está y, si se adivina, cómo queda bien. */
export type SignProblem = {
  id: string;
  label: string;
  problem: string;
  /** Id del campo en la pantalla, para llevar hasta ahí. */
  field: string;
  fix: { label: string; vitals?: Partial<Record<ConsultationVitalKey, string>>; blocks?: Record<string, string>; closure?: Partial<Closure> } | null;
};

export type BackgroundKey = keyof Omit<PatientBackgroundData, "updatedAt">;

/** Campos que cambiaron y todavía no se guardan. */
type Dirty = { sections: Set<ConsultationSectionKey>; vitals: Set<ConsultationVitalKey>; blocks: Set<string>; closure: boolean };

const EMPTY_DRAFT: ConsultationDraft = { sections: {}, vitals: {}, blocks: {} };
const nothing = (): Dirty => ({ sections: new Set(), vitals: new Set(), blocks: new Set(), closure: false });
const isDirty = (d: Dirty) => d.closure || d.sections.size + d.vitals.size + d.blocks.size > 0;
const messageOf = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** Pausa al escribir antes de guardar, y lo máximo que se espera si no hay pausa. */
const SAVE_DELAY_MS = 1400;
const SAVE_LIMIT_MS = 8000;
const RETRY_MS = 10_000;
const TABS_CHANNEL = "zs-consulta";

/**
 * La consulta: carga, guarda sola lo que va cambiando y firma. Al guardar viaja solo lo que cambió, así una pestaña
 * vieja no pisa lo que se escribió en otra.
 */
export function useConsultationViewModel(appointmentId: string) {
  const [bootstrap, setBootstrap] = useState<ConsultationBootstrap | null>(null);
  const [visit, setVisit] = useState<ConsultationVisit | null>(null);
  const [draft, setDraft] = useState<ConsultationDraft>(EMPTY_DRAFT);
  const [role, setRole] = useState<string | null>(null);
  const [attention, setAttention] = useState<AttentionTypeDef | null>(null);
  const [background, setBackground] = useState<PatientBackgroundData | null>(null);
  const [backgroundState, setBackgroundState] = useState<SaveState>("idle");
  const [closure, setClosure] = useState<Closure | null>(null);
  // Recetas emitidas en esta cita: salen en el documento tal como se emitieron.
  const [issued, setIssued] = useState<ConsultationPrescription[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // La administración abre una consulta ajena con un motivo.
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [busy, setBusy] = useState<null | "start" | "type" | "leave" | "sign">(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  /** «tab»: se abrió en otra pestaña. «person»: otra persona escribió en esta atención. */
  const [elsewhere, setElsewhere] = useState<null | "tab" | "person">(null);
  const [closeResult, setCloseResult] = useState<ConsultationClosureResult | null>(null);

  // Contador de ediciones: dispara el guardado sin confundir la carga con un cambio del profesional.
  const [revision, setRevision] = useState(0);
  const [backgroundRevision, setBackgroundRevision] = useState(0);

  const latest = useRef({ draft, background, closure, backgroundRevision });
  latest.current = { draft, background, closure, backgroundRevision };
  const dirty = useRef<Dirty>(nothing());
  // Lo que puso el sistema (motivo de la reserva, alergias): se guarda con el primer cambio, no por abrir la consulta.
  const prefilled = useRef<ConsultationSectionKey[]>([]);
  const savedBackground = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waitingSince = useRef<number | null>(null);
  const locked = useRef(false);

  const { repo, session } = useMemo(() => ({ repo: new ConsultationsRepositoryHttp(), session: new GetCurrentSessionUseCase(new AuthRepositoryHttp()) }), []);

  const canWrite = role === "DOCTOR";
  const open = Boolean(visit) && canWrite && !closeResult;

  // ------------------------------------------------------------------- carga

  /** Pone en pantalla lo que manda el servidor. Lo escrito que aún no se guarda se conserva. */
  const show = useCallback((data: ConsultationBootstrap) => {
    const { sections, vitals, blocks, closure: closureChanged } = dirty.current;
    const mine = latest.current.draft;
    const keep = <T extends object>(server: T, local: object | undefined, keys: Set<string>) =>
      ({ ...server, ...Object.fromEntries(Array.from(keys, (k) => [k, (local as Record<string, string> | undefined)?.[k] ?? ""])) }) as T;
    setDraft({ sections: keep(data.draft.sections, mine.sections, sections), vitals: keep(data.draft.vitals, mine.vitals, vitals), blocks: keep(data.draft.blocks ?? {}, mine.blocks, blocks) });
    prefilled.current = data.prefilled;
    setBootstrap(data);
    setVisit(data.visit);
    setAttention(data.attention.selected);
    setIssued(data.prescriptions);
    if (latest.current.backgroundRevision === savedBackground.current) setBackground(data.background);
    if (!closureChanged) setClosure(readClosure(data.closure, minutesBetween(data.appointment.startAt, data.appointment.endAt)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setLoadError(null);
      setReasonFor(null);
      const who = await session.execute().catch(() => null);
      if (!cancelled) setRole(who?.role ?? null);
      try {
        const data = await repo.getConsultation(appointmentId);
        if (!cancelled) show(data);
      } catch (error) {
        // Con la ficha bloqueada no es un error: el candado la muestra y al desbloquear se recarga.
        if (cancelled || error instanceof ClinicalLockedClientError) return;
        if (error instanceof NotInCareClientError) return setReasonFor(error.patientId);
        setLoadError(messageOf(error, "No se pudo cargar la consulta."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [appointmentId, repo, session, show, reloadKey]);

  // ---------------------------------------------------------------- guardado

  /** Lo que falta por guardar, y cómo devolverlo a la cola si no se pudo. `all`: también lo que solo puso el sistema. */
  const take = useCallback((all = false) => {
    const changed = dirty.current;
    if (!all && !isDirty(changed)) return null;
    prefilled.current.forEach((key) => changed.sections.add(key));
    prefilled.current = [];
    dirty.current = nothing();
    waitingSince.current = null;
    const { draft: now, closure: agreed } = latest.current;
    const only = (keys: Set<string>, values: object | undefined) => Object.fromEntries(Array.from(keys, (k) => [k, (values as Record<string, string> | undefined)?.[k] ?? ""]));
    const changes: ConsultationDraft = {
      sections: only(changed.sections, now.sections),
      vitals: only(changed.vitals, now.vitals),
      blocks: only(changed.blocks, now.blocks),
      ...(changed.closure && agreed ? { closure: agreed } : {}),
    };
    const restore = () => {
      changed.sections.forEach((k) => dirty.current.sections.add(k));
      changed.vitals.forEach((k) => dirty.current.vitals.add(k));
      changed.blocks.forEach((k) => dirty.current.blocks.add(k));
      dirty.current.closure ||= changed.closure;
    };
    return { changes, restore };
  }, []);

  /** Guarda lo que cambió. De a uno: el siguiente espera al anterior. Responde si quedó todo guardado. */
  const flush = useCallback((): Promise<boolean> => {
    if (!open) return Promise.resolve(true);
    const run = async () => {
      const pending = take();
      if (!pending) {
        setSaveState((s) => (s === "pending" ? "saved" : s));
        return true;
      }
      setSaveState("saving");
      try {
        await repo.saveDraft(appointmentId, pending.changes);
        locked.current = false;
        setSaveError(null);
        setSaveState(isDirty(dirty.current) ? "pending" : "saved");
        return true;
      } catch (error) {
        pending.restore();
        setSaveState("error");
        if (error instanceof ClinicalLockedClientError) locked.current = true;
        else if (error instanceof EditedElsewhereClientError) setElsewhere("person");
        else setSaveError(messageOf(error, "No se pudo guardar el avance."));
        return false;
      }
    };
    const next = queue.current.then(run, run);
    queue.current = next;
    return next;
  }, [appointmentId, open, repo, take]);

  const flushBackground = useCallback(async () => {
    const { background: data, backgroundRevision: at } = latest.current;
    if (!data || !canWrite || at === savedBackground.current) return;
    setBackgroundState("saving");
    try {
      const { allergies, diseases, medications, surgeries, contraindications = "" } = data;
      const { updatedAt } = await repo.saveBackground(appointmentId, { allergies, diseases, medications, surgeries, contraindications });
      savedBackground.current = at;
      setBackground((current) => (current ? { ...current, updatedAt } : current));
      setBackgroundState("saved");
    } catch (error) {
      setBackgroundState("error");
      if (error instanceof ClinicalLockedClientError) locked.current = true;
      else setSaveError(messageOf(error, "No se pudieron guardar los antecedentes."));
    }
  }, [appointmentId, canWrite, repo]);

  useEffect(() => {
    // Mientras se firma no se autoguarda: la firma ya lleva lo que falte.
    if (!open || busy === "sign" || elsewhere || !isDirty(dirty.current)) return;
    setSaveState("pending");
    waitingSince.current ??= Date.now();
    const wait = Math.max(0, Math.min(SAVE_DELAY_MS, SAVE_LIMIT_MS - (Date.now() - waitingSince.current)));
    const timer = window.setTimeout(() => void flush(), wait);
    return () => window.clearTimeout(timer);
  }, [revision, open, busy, elsewhere, flush]);

  useEffect(() => {
    if (backgroundRevision === 0 || !canWrite) return;
    setBackgroundState("pending");
    const timer = window.setTimeout(() => void flushBackground(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [backgroundRevision, canWrite, flushBackground]);

  // Si no se pudo guardar, se vuelve a intentar solo: cada tanto y apenas vuelve la conexión.
  useEffect(() => {
    if ((saveState !== "error" && backgroundState !== "error") || elsewhere || busy === "sign") return;
    const again = () => {
      if (locked.current) return;
      void flush();
      void flushBackground();
    };
    const timer = window.setInterval(again, RETRY_MS);
    window.addEventListener("online", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", again);
    };
  }, [saveState, backgroundState, elsewhere, busy, flush, flushBackground]);

  // Al desbloquear con el PIN: si la ficha no alcanzó a cargar, se carga; si quedó algo sin guardar, se guarda.
  useEffect(() => {
    const onUnlocked = () => {
      locked.current = false;
      if (!bootstrap) return setReloadKey((k) => k + 1);
      void flush();
      void flushBackground();
    };
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
  }, [bootstrap, flush, flushBackground]);

  // Al cambiar de pestaña o salir a otra pantalla se guarda lo último, sin esperar la pausa.
  const saveNow = useRef(() => {});
  saveNow.current = () => {
    if (busy === "sign") return;
    void flush();
    void flushBackground();
  };
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") saveNow.current();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      saveNow.current();
    };
  }, []);

  // Aviso del navegador si se cierra con algo sin guardar.
  const unsaved = [saveState, backgroundState].some((s) => s === "pending" || s === "saving" || s === "error");
  useEffect(() => {
    if (!unsaved || closeResult) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, closeResult]);

  // ------------------------------------------------------- la misma consulta en dos pestañas

  const tab = useRef(Math.random().toString(36).slice(2));
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (!open || typeof BroadcastChannel === "undefined") return;
    const c = new BroadcastChannel(TABS_CHANNEL);
    channel.current = c;
    // Manda la última que se abrió. Esta guarda lo que tenga y queda en lectura.
    c.onmessage = ({ data }) => {
      if (data?.appointmentId !== appointmentId || data.tab === tab.current) return;
      saveNow.current();
      setElsewhere("tab");
    };
    c.postMessage({ appointmentId, tab: tab.current });
    return () => {
      channel.current = null;
      c.close();
    };
  }, [appointmentId, open]);

  /** «Seguir aquí»: trae lo último guardado, sin botar lo propio, y vuelve a escribir. */
  const takeOver = useCallback(async () => {
    setActionError(null);
    try {
      await queue.current;
      show(await repo.getConsultation(appointmentId));
      setElsewhere(null);
      channel.current?.postMessage({ appointmentId, tab: tab.current });
    } catch (error) {
      if (!(error instanceof ClinicalLockedClientError)) setActionError(messageOf(error, "No se pudo traer lo último guardado."));
    }
  }, [appointmentId, repo, show]);

  // ---------------------------------------------------------------- escribir

  const setSection = useCallback((key: ConsultationSectionKey, value: string) => {
    dirty.current.sections.add(key);
    setDraft((d) => ({ ...d, sections: { ...d.sections, [key]: value } }));
    setRevision((r) => r + 1);
  }, []);

  const setVitals = useCallback((values: Partial<Record<ConsultationVitalKey, string>>) => {
    (Object.keys(values) as ConsultationVitalKey[]).forEach((key) => dirty.current.vitals.add(key));
    setDraft((d) => ({ ...d, vitals: { ...d.vitals, ...values } }));
    setRevision((r) => r + 1);
  }, []);

  const setBlocks = useCallback((values: Record<string, string>) => {
    Object.keys(values).forEach((id) => dirty.current.blocks.add(id));
    setDraft((d) => ({ ...d, blocks: { ...(d.blocks ?? {}), ...values } }));
    setRevision((r) => r + 1);
  }, []);

  const updateClosure = useCallback((change: Partial<Closure>) => {
    dirty.current.closure = true;
    setClosure((c) => (c ? { ...c, ...change } : c));
    setActionError(null);
    setRevision((r) => r + 1);
  }, []);

  /** Antecedentes: se comparten con todas sus fichas. Alergias y medicamentos además quedan en la atención de hoy. */
  const setBackgroundField = useCallback(
    (key: BackgroundKey, value: string) => {
      setBackground((b) => (b ? { ...b, [key]: value } : b));
      setBackgroundRevision((r) => r + 1);
      if (key === "allergies") setSection("allergies", value);
      if (key === "medications") setSection("currentMedication", value);
    },
    [setSection],
  );

  /** Se los preguntaron y siguen igual: quedan guardados con la fecha de hoy, sin tener que escribir nada. */
  const confirmBackground = useCallback(() => {
    setBackground((b) => (b ? { ...b, updatedAt: new Date().toISOString() } : b));
    setBackgroundRevision((r) => r + 1);
  }, []);

  /** Al recetar se anotaron sus alergias: ya quedaron en la ficha; aquí se muestran y pasan a la atención de hoy. */
  const noteAllergies = useCallback(
    (text: string) => {
      setBackground((b) => (b ? { ...b, allergies: text } : b));
      setSection("allergies", text);
    },
    [setSection],
  );

  // ---------------------------------------------------------------- acciones

  /** Hace algo que ocupa la pantalla. El PIN no es un error: el candado aparece encima. */
  const act = useCallback(async <T,>(kind: "start" | "type" | "leave" | "sign", work: () => Promise<T>, fallback: string): Promise<T | undefined> => {
    setBusy(kind);
    setActionError(null);
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof ClinicalLockedClientError)) setActionError(messageOf(error, fallback));
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);

  const start = useCallback(
    (attentionTypeKey: string, consentSigner: string | null) =>
      act(
        "start",
        async () => {
          const started = await repo.startConsultation(appointmentId, { attentionTypeKey, consent: consentSigner ? { signerName: consentSigner } : null });
          setAttention(bootstrap?.attention.types.find((type) => type.key === attentionTypeKey) ?? null);
          setVisit(started);
          return true;
        },
        "No se pudo iniciar la consulta.",
      ),
    [act, appointmentId, bootstrap, repo],
  );

  /** Cambia el tipo con la atención ya empezada. Devuelve los datos que pasaron a la nota. */
  const changeType = useCallback(
    (key: string) =>
      act(
        "type",
        async () => {
          if (!(await flush())) {
            if (locked.current) return undefined;
            throw new Error("Hay cambios sin guardar. Espera un momento y prueba de nuevo.");
          }
          const { moved } = await repo.changeType(appointmentId, key);
          show(await repo.getConsultation(appointmentId));
          return moved;
        },
        "No se pudo cambiar el tipo de atención.",
      ),
    [act, appointmentId, flush, repo, show],
  );

  /** Se abrió por error: vuelve a como estaba, si no se escribió nada. */
  const leave = useCallback(
    () =>
      act(
        "leave",
        async () => {
          // Si se escribió algo, el servidor lo dice y la atención queda guardada para después.
          await flush();
          await repo.leave(appointmentId);
          dirty.current = nothing();
          setSaveState("idle");
          return true;
        },
        "No se pudo salir de la atención.",
      ),
    [act, appointmentId, flush, repo],
  );

  const noShow = useCallback(
    () =>
      act(
        "sign",
        async () => {
          if (!bootstrap) return;
          await queue.current;
          await repo.noShow(appointmentId);
          dirty.current = nothing();
          setCloseResult({
            patientId: bootstrap.patient.id,
            appointmentStatus: "NO_SHOW",
            closedAt: new Date().toISOString(),
            followUpAppointmentId: null,
            createdPlanId: null,
            chargeRegistered: false,
            warnings: [],
            document: null,
          });
        },
        "No se pudo marcar que no vino.",
      ),
    [act, appointmentId, bootstrap, repo],
  );

  /** Lo que impide firmar: valores imposibles y un próximo control sin hora. */
  const problems = useMemo<SignProblem[]>(() => {
    const noSlot = closure && ((closure.next === "single" && !closure.slot) || (closure.next === "plan" && closure.sessions.length < 2));
    return [
      ...vitalProblems(draft.vitals).map((p) => {
        const values = Object.values(p.fix ?? {});
        return { id: `${p.key}-${p.label}`, label: p.label, problem: p.problem, field: `vital-${p.key}`, fix: p.fix ? { label: values.length > 1 ? "Darlas vuelta" : `Cambiar a ${values[0]}`, vitals: p.fix } : null };
      }),
      ...measureProblems(attention, draft.blocks).map((p) => ({ id: p.id, label: p.label, problem: p.problem, field: `field-${p.id}`, fix: p.fix ? { label: `Cambiar a ${p.fix}`, blocks: { [p.id]: p.fix } } : null })),
      ...(noSlot
        ? [{ id: "next", label: closure.next === "plan" ? "Las sesiones" : "El próximo control", problem: "Falta elegir la hora.", field: "next-visit", fix: { label: "No agendar", closure: { next: "none" as const } } }]
        : []),
    ];
  }, [attention, closure, draft.blocks, draft.vitals]);

  const applyFix = useCallback(
    ({ fix }: SignProblem) => {
      if (fix?.vitals) setVitals(fix.vitals);
      if (fix?.blocks) setBlocks(fix.blocks);
      if (fix?.closure) updateClosure(fix.closure);
    },
    [setBlocks, setVitals, updateClosure],
  );

  const sign = useCallback(async () => {
    if (!bootstrap || !closure || problems.length) return;
    await act(
      "sign",
      async () => {
        // Primero termina el guardado en curso; la firma lleva lo que falte.
        await queue.current;
        await flushBackground();
        const pending = take(true)!;
        const { sections, vitals, blocks } = pending.changes;
        const input: ConsultationClosureInput = {
          visitId: visit?.id ?? null,
          draft: { sections: { ...sections, ...closureText(closure) }, vitals, blocks, closure },
          followUp: followUpOf(closure, SPECIALTY_LABEL[bootstrap.attention.specialty]),
          charge: null,
          outcome: "COMPLETED",
        };
        try {
          const result = await repo.closeConsultation(appointmentId, input);
          setSaveState("saved");
          setCloseResult(result);
        } catch (error) {
          pending.restore();
          if (error instanceof EditedElsewhereClientError) setElsewhere("person");
          throw error;
        }
      },
      "No se pudo firmar la atención.",
    );
  }, [act, appointmentId, bootstrap, closure, flushBackground, problems.length, repo, take, visit]);

  /** Sus alergias, de un solo lugar: el encabezado, la receta y el documento dicen lo mismo. */
  const savedAllergies = bootstrap?.allergies.status;
  const allergies = useMemo<ConsultationAllergies>(() => {
    const text = (background?.allergies ?? "").trim();
    if (text) return { text, status: saysNoAllergies(text) ? "none" : "recorded" };
    return { text: "", status: savedAllergies === "unreadable" ? "unreadable" : "missing" };
  }, [background?.allergies, savedAllergies]);

  return {
    state: {
      bootstrap,
      visit,
      draft,
      attention,
      background,
      backgroundState,
      closure,
      issued,
      allergies,
      problems,
      role,
      canWrite,
      loading,
      loadError,
      reasonFor,
      busy,
      actionError,
      saveState,
      saveError,
      elsewhere,
      closeResult,
    },
    actions: {
      start,
      changeType,
      leave,
      noShow,
      sign,
      setSection,
      setVitals,
      setBlocks,
      setBackgroundField,
      confirmBackground,
      updateClosure,
      setIssued,
      noteAllergies,
      applyFix,
      takeOver,
      flush,
      dismissError: () => setActionError(null),
      reload: () => setReloadKey((k) => k + 1),
    },
    repo,
  };
}

export type ConsultationViewModel = ReturnType<typeof useConsultationViewModel>;
export type ConsultationState = ConsultationViewModel["state"];
export type ConsultationActions = ConsultationViewModel["actions"];

/** Lo que recibe cada parte de la pantalla, con la consulta ya cargada. */
export type VisitProps = {
  appointmentId: string;
  state: ConsultationState & { bootstrap: ConsultationBootstrap; background: PatientBackgroundData; closure: Closure };
  actions: ConsultationActions;
  repo: ConsultationViewModel["repo"];
  readOnly: boolean;
};

/** El control o las sesiones acordadas, como las agenda la firma. */
function followUpOf(c: Closure, specialty: string): ConsultationClosureInput["followUp"] {
  const common = { durationMinutes: c.minutes, notes: c.notes.trim() || null };
  if (c.next === "single" && c.slot) return { mode: "single", startAt: c.slot.startAt, boxId: c.slot.boxId, ...common };
  if (c.next === "plan" && c.sessions.length > 1) {
    const objective = c.objective.trim();
    return {
      mode: "plan",
      startAt: c.sessions[0].startAt,
      boxId: c.sessions[0].boxId,
      ...common,
      name: (objective ? `${specialty}: ${objective}` : `Plan de ${specialty.toLowerCase()}`).slice(0, 120),
      totalSessions: c.sessions.length,
      frequencyDays: c.every,
      treatmentIds: [],
      sessions: c.sessions,
    };
  }
  return null;
}
