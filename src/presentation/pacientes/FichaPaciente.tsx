"use client";

import { interestLabels } from "@/lib/events/audience";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CONSENT_ORIGIN_LABEL, type ConsentOrigin } from "@/lib/consent/consent";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import DicomImportPanel from "./imaging/dicom/DicomImportPanel";
import { PatientExportCard } from "./PatientExportCard";
import type { ViewerStudy } from "./imaging/dicom/DicomViewer";
import { useFeature } from "@/presentation/plans/PlanGate";
import SentMessagesCard from "@/presentation/pacientes/SentMessagesCard";
import PatientAgreementsCard from "@/presentation/agreements/PatientAgreementsCard";
import { StorageUsageBar } from "@/presentation/storage/StorageUsageBar";
import UploadStudyPanel from "./imaging/UploadStudyPanel";
import ImagingGallery from "./imaging/ImagingGallery";
import PatientDocuments from "./documents/PatientDocuments";
import PatientConsentsList from "@/presentation/consents/PatientConsentsList";
import BeforeAfterOverlay from "./imaging/BeforeAfterOverlay";
import { canPerform } from "@/lib/permissions";
import type { StorageUsage } from "@/lib/storage/storageLimits";
import {
  ArrowLeft,
  CalendarPlus,
  ClipboardList,
  FileDown,
  FileImage,
  FileText,
  Lock,
  Maximize2,
  Mail,
  Pencil,
  Phone,
  Stethoscope,
  Trash2,
  Upload,
  ScanLine,
  Wallet,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  EmptyState,
  ErrorState,
  KpiCard,
  List,
  ListRow,
  ProgressBar,
  SidePanel,
  Skeleton,
  SkeletonRows,
  cn,
  formatCLP,
  useConfirm,
  useToast,
} from "@/presentation/ui";
import ChargePanel from "@/presentation/caja/ChargePanel";
import { chileShortDate, chileTime } from "@/presentation/shell/format";
import { canSeeClinical, canUseCaja } from "@/lib/navigation";
import { hasPermission } from "@/lib/permissions";
import PatientForm from "./PatientForm";
import PortalAccess from "./PortalAccess";
import { WaitlistAddButton } from "@/presentation/agenda/nueva/WaitlistPanel";
import HistoriaClinica from "./HistoriaClinica";
import PatientBudgets from "./budgets/PatientBudgets";
import ExamOrdersPanel from "@/presentation/exams/ExamOrdersPanel";
import PrescriptionsPanel from "@/presentation/prescriptions/PrescriptionsPanel";
import ClinicalSnapshotButton from "@/presentation/clinical/ClinicalSnapshot";
import ClinicalLock, { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import CareGate, { CareBanner, CareReasons, useCare } from "@/presentation/clinical/CareGate";
import { generatePatientPDF } from "./generatePatientPDF";
import {
  APPOINTMENT_STATUS,
  ageFrom,
  fullName,
  type FichaAppointment,
  type ImagingStudy,
  type Me,
  type PatientDetail,
  type PatientTreatmentItem,
  type PaymentItem,
  type TreatmentPlanItem,
} from "./types";
import AppointmentRecords from "@/presentation/clinical-records/AppointmentRecords";
import { professionalName } from "@/lib/people/professionalName";

type Tab = "resumen" | "citas" | "tratamientos" | "pagos" | "documentos" | "clinica";
type Load<T> = { status: "idle" | "loading" | "error" | "ready"; data: T };

const doctorLabel = (a: FichaAppointment) => professionalName(a.doctor);

function fileNumber(p: PatientDetail) {
  const d = new Date(p.createdAt);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${p.id.slice(-4).toUpperCase()}`;
}

// PA18: Cornerstone solo en el navegador y solo cuando se abre un estudio.
const DicomViewer = dynamic(() => import("./imaging/dicom/DicomViewer"), { ssr: false });

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? "Error");
  return json as T;
}

/**
 * Ficha del paciente en una sola vista (rediseño, sesión 5): datos, citas, tratamientos, pagos,
 * documentos e historia clínica. Cada pestaña aparece solo si la persona tiene el permiso;
 * lo clínico exige `canSeeClinical` y la API lo registra en AuditLog.
 */
export default function FichaPaciente({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [me, setMe] = useState<(Me & { name: string; actions?: unknown }) | null>(null);
  const [patient, setPatient] = useState<Load<PatientDetail | null>>({ status: "loading", data: null });
  const [tab, setTab] = useState<Tab>("resumen");
  // 1.5: historia clínica filtrada por una cita (?tab=clinica&cita=ID), para quien no tiene Agenda.
  const [citaFilter, setCitaFilter] = useState<string | null>(null);
  const [treatments, setTreatments] = useState<Load<PatientTreatmentItem[]>>({ status: "idle", data: [] });
  const [plans, setPlans] = useState<Load<TreatmentPlanItem[]>>({ status: "idle", data: [] });
  const [payments, setPayments] = useState<Load<PaymentItem[]>>({ status: "idle", data: [] });
  const [studies, setStudies] = useState<Load<{ items: ImagingStudy[]; restricted: boolean }>>({ status: "idle", data: { items: [], restricted: true } });
  const [editOpen, setEditOpen] = useState(false);
  const [charging, setCharging] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  // PA18: importador y visor DICOM.
  const dicomFeature = useFeature("dicom");
  const [dicomOpen, setDicomOpen] = useState(false);
  const [dicomStudy, setDicomStudy] = useState<ViewerStudy | null>(null);
  const openDicom = useCallback(async (studyId: string) => {
    try {
      const j = await getJson<{ study: ViewerStudy }>(`/api/imaging/dicom/studies/${studyId}`);
      if (!j.study.series.length) {
        toast({ tone: "info", message: "Este estudio todavía no tiene imágenes. Vuelve a importarlo." });
        return;
      }
      setDicomStudy(j.study);
    } catch {
      toast({ tone: "error", message: "No se pudo abrir el estudio DICOM." });
    }
  }, [toast]);
  const [viewing, setViewing] = useState<ImagingStudy | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const closeZoom = useCallback(() => setZoomed(false), []);
  const [comparing, setComparing] = useState(false);
  const closeCompare = useCallback(() => setComparing(false), []);
  const [pdfBusy, setPdfBusy] = useState(false);

  const can = useMemo(() => {
    const ctx = { role: me?.role ?? null, permissions: me?.permissions ?? [], isSuperAdmin: me?.isSuperAdmin === true };
    const p = (perm: Parameters<typeof hasPermission>[2]) => hasPermission(ctx.role, ctx.permissions, perm, ctx.isSuperAdmin);
    return {
      edit: p("PATIENTS"),
      agenda: p("AGENDA"),
      caja: canUseCaja(ctx),
      clinical: canSeeClinical(ctx),
      plans: p("AGENDA") || p("CLINICAL_VISITS"),
      seguimiento: p("SEGUIMIENTO"),
      download: canPerform({ ...ctx, actions: me?.actions }, "PATIENTS", "export"),
      budgets: canPerform({ ...ctx, actions: me?.actions }, "PATIENTS", "edit"),
    };
  }, [me]);

  // Quién puede abrir lo clínico de esta persona: quien la atiende, o quien eligió un motivo.
  const care = useCare(id, can.clinical);
  const careVia = care.item?.via ?? null;

  const loadPatient = useCallback(async () => {
    setPatient((s) => ({ ...s, status: "loading" }));
    try {
      const json = await getJson<{ item: PatientDetail }>(`/api/patients/${id}`);
      setPatient({ status: "ready", data: json.item });
    } catch (e) {
      setPatient({ status: e instanceof Error && e.message.includes("no encontrado") ? "ready" : "error", data: null });
    }
  }, [id]);

  const loadTreatments = useCallback(async () => {
    setTreatments((s) => ({ ...s, status: "loading" }));
    try {
      const json = await getJson<{ items: PatientTreatmentItem[] }>(`/api/patients/${id}/treatments`);
      setTreatments({ status: "ready", data: json.items });
    } catch {
      setTreatments({ status: "error", data: [] });
    }
  }, [id]);

  const loadPlans = useCallback(async () => {
    setPlans((s) => ({ ...s, status: "loading" }));
    try {
      const json = await getJson<{ items: TreatmentPlanItem[] }>(`/api/treatment-plans?patientId=${encodeURIComponent(id)}`);
      setPlans({ status: "ready", data: json.items });
    } catch {
      setPlans({ status: "error", data: [] });
    }
  }, [id]);

  const loadPayments = useCallback(async () => {
    setPayments((s) => ({ ...s, status: "loading" }));
    try {
      const json = await getJson<{ items: PaymentItem[] }>(`/api/caja/pagos?patientId=${encodeURIComponent(id)}`);
      setPayments({ status: "ready", data: json.items });
    } catch {
      setPayments({ status: "error", data: [] });
    }
  }, [id]);

  const [storage, setStorage] = useState<StorageUsage | null>(null);
  const loadStorage = useCallback(() => {
    getJson<{ usage: StorageUsage }>("/api/storage/usage")
      .then((j) => setStorage(j.usage))
      .catch(() => setStorage(null));
  }, []);

  const loadStudies = useCallback(async () => {
    loadStorage();
    setStudies((s) => ({ ...s, status: "loading" }));
    try {
      const json = await getJson<{ items: ImagingStudy[]; restricted?: boolean }>(`/api/patients/${id}/imaging`);
      setStudies({ status: "ready", data: { items: json.items, restricted: json.restricted !== false } });
    } catch {
      setStudies((s) => ({ ...s, status: "error" }));
    }
  }, [id, loadStorage]);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok) setMe({ role: j.session?.role ?? null, permissions: j.session?.permissions ?? [], isSuperAdmin: j.session?.isSuperAdmin === true, name: j.profileName ?? "", actions: j.session?.actions });
      })
      .catch(() => undefined);
    void loadPatient();
    void loadTreatments();
    const search = new URLSearchParams(window.location.search);
    const t = search.get("tab") as Tab | null;
    if (t) setTab(t);
    if (t === "clinica" && search.get("cita")) setCitaFilter(search.get("cita"));
  }, [loadPatient, loadTreatments]);

  // Cargar cada pestaña la primera vez que se abre.
  useEffect(() => {
    if (!me) return;
    if (tab === "tratamientos" && can.plans && plans.status === "idle") void loadPlans();
    if (tab === "pagos" && can.caja && payments.status === "idle") void loadPayments();
    if (tab === "documentos" && studies.status === "idle") void loadStudies();
    if (tab === "documentos" && can.plans && plans.status === "idle") void loadPlans();
  }, [tab, me, can, plans.status, payments.status, studies.status, loadPlans, loadPayments, loadStudies]);

  // Al abrir con un motivo, o al poner el PIN, los estudios se vuelven a pedir: ahora sí vienen con su imagen.
  useEffect(() => {
    if (careVia === "reason") setStudies((s) => (s.status === "ready" && s.data.restricted ? { ...s, status: "idle" } : s));
  }, [careVia]);
  useEffect(() => {
    const onUnlocked = () => setStudies((s) => (s.status === "error" ? { ...s, status: "idle" } : s));
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlocked);
  }, []);

  const changeTab = (t: Tab) => {
    setTab(t);
    setCitaFilter(null);
    window.history.replaceState(null, "", t === "resumen" ? `/pacientes/${id}` : `/pacientes/${id}?tab=${t}`);
  };
  const changeTabWithCita = (t: Tab, citaId: string) => {
    setTab(t);
    setCitaFilter(citaId);
    window.history.replaceState(null, "", `/pacientes/${id}?tab=${t}&cita=${encodeURIComponent(citaId)}`);
  };

  const now = new Date();
  const p = patient.data;
  const appts = useMemo(() => ((p?.appointments ?? []) as unknown as FichaAppointment[]), [p]);
  const upcoming = appts
    .filter((a) => new Date(a.startAt) >= now && (a.status === "SCHEDULED" || a.status === "CONFIRMED"))
    .sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt));
  const past = appts.filter((a) => !upcoming.includes(a));
  const toCharge = appts.filter(
    (a) => a.paymentStatus === "PENDING" && a.status !== "CANCELLED" && a.status !== "NO_SHOW" && (a.status === "COMPLETED" || new Date(a.startAt) <= now),
  );

  // 1.5: con Agenda, la cita se abre en su panel; sin Agenda, en la historia clínica filtrada por esa cita.
  const openAppointment = (a: FichaAppointment) => {
    if (can.agenda) router.push(`/agenda?cita=${a.id}`);
    else if (can.clinical) changeTabWithCita("clinica", a.id);
  };

  const removePatient = async () => {
    if (!p) return;
    const ok = await confirm({
      title: `¿Quitar a ${fullName(p)} de la lista?`,
      message: "Deja de aparecer en la lista y en el buscador. Sus citas pasadas, pagos y fichas se conservan. No se puede eliminar si tiene citas hoy o más adelante.",
      confirmLabel: "Quitar de la lista",
      tone: "danger",
    });
    if (!ok) return;
    const res = await fetch(`/api/patients/${p.id}`, { method: "DELETE" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      toast({ tone: "error", message: json?.error ?? "No se pudo quitar. Prueba de nuevo.", durationMs: 7000 });
      return;
    }
    toast({ tone: "success", message: `${fullName(p)} salió de la lista. Su historia se conserva.` });
    router.push("/pacientes");
  };

  const downloadPdf = async () => {
    if (!p) return;
    setPdfBusy(true);
    try {
      const items = studies.status === "ready" ? studies.data.items : (await getJson<{ items: ImagingStudy[] }>(`/api/patients/${p.id}/imaging`).catch(() => ({ items: [] }))).items;
      generatePatientPDF({ patient: p, appointments: p.appointments ?? [], treatments: treatments.data, studies: items });
    } finally {
      setPdfBusy(false);
    }
  };

  if (patient.status === "loading" && !p) {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-10 w-2/3 rounded-full" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }
  if (patient.status === "error") {
    return (
      <Card className="mx-auto max-w-3xl">
        <ErrorState title="No pudimos abrir la ficha" onRetry={() => void loadPatient()} />
      </Card>
    );
  }
  if (!p) {
    return (
      <Card className="mx-auto max-w-3xl">
        <EmptyState
          title="No encontramos a este paciente"
          description="Puede que lo hayan eliminado o que sea de otra sede."
          action={<Button variant="secondary" icon={ArrowLeft} onClick={() => router.push(can.edit ? "/pacientes" : "/inicio")}>{can.edit ? "Volver a pacientes" : "Volver al inicio"}</Button>}
        />
      </Card>
    );
  }

  const age = ageFrom(p.birthDate ?? null);
  const completed = appts.filter((a) => a.status === "COMPLETED").length;
  const noShows = appts.filter((a) => a.status === "NO_SHOW").length;
  const activeTreatments = treatments.data.filter((t) => t.status === "in_progress");

  const TABS: { key: Tab; label: string; show: boolean; count?: number }[] = [
    { key: "resumen", label: "Resumen", show: true },
    { key: "citas", label: "Citas", show: true, count: appts.length },
    { key: "tratamientos", label: "Tratamientos", show: true, count: activeTreatments.length || undefined },
    { key: "pagos", label: "Pagos", show: can.caja, count: toCharge.length || undefined },
    { key: "documentos", label: "Documentos", show: true },
    { key: "clinica", label: "Historia clínica", show: can.clinical },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <nav aria-label="Ruta" className="flex items-center gap-2 text-sm text-ink-2">
        {/* QA sesión 10: el Profesional sin la lista de pacientes vuelve a sus Atenciones. */}
        <button type="button" onClick={() => router.push(can.edit || !me ? "/pacientes" : "/atenciones")} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 hover:bg-surface-2 hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> {can.edit || !me ? "Pacientes" : "Atenciones"}
        </button>
      </nav>

      <Card className="animate-rise">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={fullName(p)} size={56} />
          <div className="min-w-0 flex-1 basis-56 sm:basis-80">
            <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">{fullName(p)}</h1>
            <p className="mt-1 text-sm text-ink-2">
              RUT {p.run}
              {age !== null ? ` · ${age} años` : ""} · Ficha N° {fileNumber(p)}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {p.phone ? (
                <a href={`tel:${p.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 text-accent-strong hover:underline">
                  <Phone className="h-3.5 w-3.5" aria-hidden /> {p.phone}
                </a>
              ) : null}
              {p.email ? (
                <a href={`mailto:${p.email}`} className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-accent-strong hover:underline">
                  <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{p.email}</span>
                </a>
              ) : null}
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {can.agenda ? (
              <Button icon={CalendarPlus} onClick={() => router.push(`/agenda?paciente=${p.id}`)}>Agendar cita</Button>
            ) : null}
            {can.agenda && me?.role !== "DOCTOR" ? <WaitlistAddButton patient={{ id: p.id, firstName: p.firstName, lastName: p.lastName }} /> : null}
            {can.edit ? (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditOpen(true)}>Editar datos</Button>
            ) : null}
            {can.edit ? <PortalAccess patientId={p.id} firstName={p.firstName} phone={p.phone ?? null} /> : null}
            {can.clinical ? <ClinicalSnapshotButton patientId={p.id} name={p.firstName} size="md" /> : null}
          </div>
        </div>
      </Card>

      <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1" role="tablist" aria-label="Secciones de la ficha">
        {TABS.filter((t) => t.show).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => changeTab(t.key)}
            className={cn(
              "relative -mb-px inline-flex h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors",
              tab === t.key ? "border-accent-strong text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.key === "clinica" ? <Lock className="h-3.5 w-3.5" aria-hidden /> : null}
            {t.label}
            {t.count ? <span className="rounded-full bg-surface-2 px-1.5 text-xs tabular-nums text-ink-2">{t.count}</span> : null}
          </button>
        ))}
      </div>

      <div key={tab} className="animate-rise" role="tabpanel">
        {tab === "resumen" ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard label="Citas" value={appts.length} />
              <KpiCard label="Atendidas" value={completed} />
              <KpiCard label="No vino" value={noShows} lowerIsBetter />
              <Card className="flex flex-col justify-center">
                <p className="text-sm text-ink-2">Próxima cita</p>
                <p className="mt-1 font-display text-lg font-bold text-ink">{upcoming[0] ? `${chileShortDate(upcoming[0].startAt)} · ${chileTime(upcoming[0].startAt)}` : "Sin agendar"}</p>
              </Card>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader title="Datos" action={can.edit ? <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditOpen(true)}>Editar</Button> : undefined} />
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                  {[
                    ["Nacimiento", p.birthDate ? `${new Date(String(p.birthDate)).toLocaleDateString("es-CL", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" })}${age !== null ? ` (${age} años)` : ""}` : null],
                    ["Sexo asignado al nacer", p.gender ? ({ female: "Femenino", male: "Masculino", other: "Otro" } as Record<string, string>)[p.gender.toLowerCase()] ?? p.gender : null],
                    ["Dirección", [p.address, p.city].filter(Boolean).join(", ")],
                    ["Contacto de emergencia", [p.emergencyContactName, p.emergencyContactPhone].filter(Boolean).join(" · ")],
                    [
                      "Consentimiento",
                      p.consentAcceptedAt
                        ? `Aceptado${p.consentVersion ? ` (versión ${p.consentVersion})` : ""} el ${new Date(String(p.consentAcceptedAt)).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" })}${p.consentOrigin ? ` · ${CONSENT_ORIGIN_LABEL[p.consentOrigin as ConsentOrigin] ?? p.consentOrigin}` : ""}`
                        : p.consentOrigin
                          ? "No acepta: solo correos necesarios para su atención"
                          : p.communicationsConsent === true
                            ? "Aceptó comunicaciones antes del consentimiento único"
                            : "No se le ha preguntado",
                    ],
                    ["Le interesa", interestLabels(p.interests).join(", ")],
                    ["Publicidad", p.communicationsConsent === true ? "Acepta novedades y promociones" : "No"],
                  ].map(([k, v]) => (
                    <div key={k as string}>
                      <dt className="text-ink-3">{k}</dt>
                      <dd className="mt-0.5 text-ink">{v || <span className="text-ink-3">Sin registrar</span>}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <Card padded={false} className="overflow-hidden">
                <div className="px-5 pt-5">
                  <CardHeader title="Próximas citas" />
                </div>
                {upcoming.length ? (
                  <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
                    {upcoming.slice(0, 4).map((a, i) => (
                      <ListRow
                        key={a.id}
                        index={i}
                        onClick={() => openAppointment(a)}
                        title={`${chileShortDate(a.startAt)} · ${chileTime(a.startAt)}`}
                        meta={doctorLabel(a)}
                        trailing={<Badge tone={APPOINTMENT_STATUS[a.status]?.tone ?? "neutral"}>{APPOINTMENT_STATUS[a.status]?.label ?? a.status}</Badge>}
                      />
                    ))}
                  </List>
                ) : (
                  <EmptyState compact title="No tiene citas agendadas" action={can.agenda ? <Button size="sm" icon={CalendarPlus} onClick={() => router.push(`/agenda?paciente=${p.id}`)}>Agendar cita</Button> : undefined} />
                )}
              </Card>
            </div>
            {activeTreatments.length ? (
              <Card>
                <CardHeader title="Tratamientos en curso" action={<Button size="sm" variant="ghost" onClick={() => changeTab("tratamientos")}>Ver todos</Button>} />
                <div className="mt-3 flex flex-col gap-3">
                  {activeTreatments.slice(0, 3).map((t) => (
                    <ProgressBar key={t.id} label={t.treatmentName} value={t.paidPayments} max={Math.max(1, t.totalPayments)} detail={`${t.paidPayments} de ${t.totalPayments} pagos`} />
                  ))}
                </div>
              </Card>
            ) : null}
            {can.edit || can.caja ? <PatientAgreementsCard patientId={p.id} canEdit={can.edit || can.caja} /> : null}
            {me?.role === "ADMIN" ? <PatientExportCard patientId={p.id} patientName={`${p.firstName} ${p.lastName}`.trim()} /> : null}
            {can.edit ? (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-ink">Quitar de la lista</h2>
                    <p className="text-sm text-ink-2">Para pacientes que ya no se atienden aquí. Su historia, citas y pagos se conservan (Ley 20.584).</p>
                  </div>
                  <Button variant="secondary" icon={Trash2} onClick={() => void removePatient()}>Quitar de la lista…</Button>
                </div>
              </Card>
            ) : null}
          </div>
        ) : null}

        {tab === "citas" ? (
          <div className="flex flex-col gap-4">
            <CitasTab upcoming={upcoming} past={past} onOpen={openAppointment} canAgenda={can.agenda} onSchedule={() => router.push(`/agenda?paciente=${p.id}`)} />
            <SentMessagesCard patientId={p.id} />
          </div>
        ) : null}

        {tab === "tratamientos" ? (
          <div className="flex flex-col gap-4">
            {can.plans ? (
              <Card padded={false} className="overflow-hidden">
                <div className="px-5 pt-5">
                  <CardHeader title="Planes de sesiones" description="Sesiones agendadas en serie desde la Agenda." />
                </div>
                {plans.status === "loading" || plans.status === "idle" ? (
                  <div className="p-5"><SkeletonRows rows={2} label="Cargando planes" /></div>
                ) : plans.status === "error" ? (
                  <ErrorState compact onRetry={() => void loadPlans()} />
                ) : plans.data.length === 0 ? (
                  <EmptyState compact title="Sin planes de sesiones" description="Al agendar, marca “Repetir como plan de sesiones”." />
                ) : (
                  <div className="flex flex-col gap-4 p-5">
                    {plans.data.map((pl) => (
                      <div key={pl.id} className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">{pl.name}</span>
                          <Badge tone={pl.status === "ACTIVE" ? "accent" : pl.status === "COMPLETED" ? "success" : "neutral"}>
                            {pl.status === "ACTIVE" ? "En curso" : pl.status === "COMPLETED" ? "Terminado" : "Cancelado"}
                          </Badge>
                        </div>
                        <ProgressBar
                          label="Sesiones atendidas"
                          value={pl.sessions.completed}
                          max={Math.max(1, pl.sessions.total - pl.sessions.cancelled)}
                          detail={pl.sessions.nextSessionAt ? `Próxima: ${chileShortDate(pl.sessions.nextSessionAt)} · ${chileTime(pl.sessions.nextSessionAt)}` : "Sin próxima sesión"}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            ) : null}
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 pt-5">
                <CardHeader
                  title="Tratamientos y sus pagos"
                  action={can.seguimiento ? <Button size="sm" variant="ghost" onClick={() => router.push(`/seguimiento?patientId=${p.id}`)}>Ver seguimiento</Button> : undefined}
                />
              </div>
              {treatments.status === "loading" || treatments.status === "idle" ? (
                <div className="p-5"><SkeletonRows rows={2} label="Cargando tratamientos" /></div>
              ) : treatments.status === "error" ? (
                <ErrorState compact onRetry={() => void loadTreatments()} />
              ) : treatments.data.length === 0 ? (
                <EmptyState compact icon={ClipboardList} title="Sin tratamientos registrados" />
              ) : (
                <div className="flex flex-col gap-4 p-5">
                  {treatments.data.map((t) => (
                    <div key={t.id} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-ink">{t.treatmentName}</span>
                        <Badge tone={t.status === "completed" ? "success" : "accent"}>{t.status === "completed" ? "Pagado" : "En curso"}</Badge>
                        <span className="text-xs text-ink-3">Desde {chileShortDate(t.performedAt)}</span>
                      </div>
                      <ProgressBar label="Pagos" value={t.paidPayments} max={Math.max(1, t.totalPayments)} detail={`${t.paidPayments} de ${t.totalPayments}`} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <PatientBudgets patientId={p.id} canEdit={can.budgets} />
          </div>
        ) : null}

        {tab === "pagos" && can.caja ? (
          <div className="flex flex-col gap-4">
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 pt-5">
                <CardHeader title="Por cobrar" description="Citas que ya pasaron o se atendieron y siguen sin pago." />
              </div>
              {toCharge.length ? (
                <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
                  {toCharge.map((a, i) => (
                    <ListRow
                      key={a.id}
                      index={i}
                      title={`${chileShortDate(a.startAt)} · ${chileTime(a.startAt)}`}
                      meta={doctorLabel(a)}
                      trailing={<Button size="sm" icon={Wallet} onClick={() => setCharging(a.id)}>Cobrar</Button>}
                    />
                  ))}
                </List>
              ) : (
                <EmptyState compact title="No tiene nada pendiente" description="Todas sus citas atendidas están cobradas." />
              )}
            </Card>
            <PagosHistorial state={payments} onRetry={() => void loadPayments()} />
          </div>
        ) : null}

        {tab === "documentos" ? (
          <ClinicalPart clinical={can.clinical}>
          <CareBanner item={care.item} />
          {can.clinical && care.status === "ready" && !care.allowed ? (
            <Card className="mb-4">
              <CareReasons name={p.firstName} what="sus exámenes, recetas y documentos clínicos" onPick={care.open} />
            </Card>
          ) : null}
          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
              <CardHeader title="Documentos" description="Estudios de imagen, documentos emitidos y el resumen del paciente en PDF." />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={FileDown} loading={pdfBusy} onClick={() => void downloadPdf()}>Resumen PDF</Button>
                {can.edit && dicomFeature.allowed ? <Button size="sm" variant="secondary" icon={ScanLine} onClick={() => setDicomOpen(true)}>Importar estudio DICOM</Button> : null}
                {can.edit ? <Button size="sm" icon={Upload} onClick={() => setUploadOpen(true)}>Subir estudio</Button> : null}
              </div>
            </div>
            {can.edit && storage ? (
              <div className="px-5 pt-3">
                <StorageUsageBar usage={storage} compact />
              </div>
            ) : null}
            {studies.status === "loading" || studies.status === "idle" ? (
              <div className="p-5"><SkeletonRows rows={3} label="Cargando documentos" /></div>
            ) : studies.status === "error" ? (
              <ErrorState compact onRetry={() => void loadStudies()} />
            ) : studies.data.items.length === 0 ? (
              <EmptyState compact icon={FileImage} title="Sin estudios todavía" description="Sube radiografías, ecografías u otros exámenes para tenerlos a mano." />
            ) : (
              <>
                {studies.data.restricted ? (
                  <p className="mx-5 mt-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
                    <Lock className="h-4 w-4 shrink-0" aria-hidden /> Ves la lista de estudios. La imagen y la observación las ve quien atiende a esta persona.
                  </p>
                ) : null}
                <ImagingGallery items={studies.data.items} restricted={studies.data.restricted} onOpen={(s) => (s.imagingStudyId ? void openDicom(s.imagingStudyId) : setViewing(s))} onCompare={() => setComparing(true)} />
              </>
            )}
            <PatientDocuments
              key={careVia ?? "sin-abrir"}
              patientId={p.id}
              appointments={appts.map((a) => ({ id: a.id, startAt: a.startAt }))}
              plans={plans.status === "ready" ? plans.data.filter((x) => x.status !== "CANCELLED").map((x) => ({ id: x.id, name: x.name })) : []}
            />
            {can.edit || can.clinical ? <PatientConsentsList patientId={p.id} canRevoke={can.edit || can.clinical} /> : null}
            {can.clinical && care.allowed ? (
              <div className="border-t border-line px-5 py-4">
                <ExamOrdersPanel patientId={p.id} patientName={fullName(p)} patientRun={p.run} />
              </div>
            ) : null}
            {can.clinical && care.allowed ? (
              <div className="border-t border-line px-5 py-4">
                <PrescriptionsPanel patientId={p.id} />
              </div>
            ) : null}
          </Card>
          </ClinicalPart>
        ) : null}

        {tab === "clinica" && can.clinical ? (
          <Card>
            <CareGate patientId={p.id} name={p.firstName}>
          {citaFilter ? (
            <>
              {appts.find((x) => x.id === citaFilter)?.status === "COMPLETED" ? (
                <Button className="mb-4" icon={Stethoscope} onClick={() => router.push(`/atenciones/firmada/${citaFilter}`)}>Ver la atención</Button>
              ) : null}
              <AppointmentRecords
                appointmentId={citaFilter}
                patientId={p.id}
                patientName={fullName(p)}
                doctorName={(() => {
                  const cita = appts.find((x) => x.id === citaFilter);
                  return cita ? doctorLabel(cita) : "Profesional";
                })()}
                title={(() => {
                  const cita = appts.find((x) => x.id === citaFilter);
                  return cita ? `Fichas de la cita del ${new Date(cita.startAt).toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Santiago" })}` : "Fichas de esta cita";
                })()}
              />
              <button type="button" onClick={() => changeTab("clinica")} className="mt-4 text-sm font-medium text-accent-strong hover:underline">
                Ver toda la historia clínica
              </button>
            </>
          ) : (
            <HistoriaClinica patientId={p.id} patientName={fullName(p)} />
          )}
            </CareGate>
          </Card>
        ) : null}
      </div>

      <PatientForm
        open={editOpen}
        patient={p}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          toast({ tone: "success", message: "Datos guardados." });
          void loadPatient();
        }}
      />
      <ChargePanel
        appointmentId={charging}
        onClose={() => setCharging(null)}
        onCharged={() => {
          void loadPatient();
          if (payments.status !== "idle") void loadPayments();
        }}
      />
      <UploadStudyPanel
        open={uploadOpen}
        patientId={p.id}
        patientName={fullName(p)}
        uploaderName={me?.name || (me?.role === "DOCTOR" ? "Profesional" : "Recepción")}
        plans={plans.status === "ready" ? plans.data.filter((x) => x.status === "ACTIVE") : []}
        zones={Array.from(new Set((studies.status === "ready" ? studies.data.items : []).map((x) => x.zone).filter((z): z is string => Boolean(z))))}
        onClose={() => setUploadOpen(false)}
        onSaved={() => {
          setUploadOpen(false);
          toast({ tone: "success", message: "Estudio guardado en la ficha." });
          void loadStudies();
        }}
      />
      <DicomImportPanel
        open={dicomOpen}
        patient={{ id: p.id, run: p.run ?? null, firstName: p.firstName, lastName: p.lastName, secondLastName: p.secondLastName ?? null, birthDate: p.birthDate ?? null, gender: p.gender ?? null }}
        freeBytes={storage && storage.limitBytes > 0 ? Math.max(0, storage.limitBytes - storage.usedBytes - storage.reservedBytes) : null}
        onClose={() => setDicomOpen(false)}
        onDone={() => {
          toast({ tone: "success", message: "Estudio DICOM guardado en la ficha." });
          void loadStudies();
        }}
      />
      {dicomStudy ? <DicomViewer study={dicomStudy} onClose={() => setDicomStudy(null)} /> : null}
      <BeforeAfterOverlay open={comparing} items={studies.status === "ready" ? studies.data.items : []} onClose={closeCompare} />
      <SidePanel open={Boolean(viewing)} onClose={() => { setZoomed(false); setViewing(null); }} title={viewing?.studyName ?? "Estudio"} description={viewing ? `${chileShortDate(viewing.studiedAt)} · ${viewing.doctorName}` : undefined} width={640}>
        {viewing ? (
          <div className="flex flex-col gap-4">
            {viewing.imageUrl && viewing.mimeType === "application/pdf" ? (
              <button type="button" onClick={() => setZoomed(true)} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-5 text-left text-sm text-ink-2 transition hover:border-ink-3">
                <FileText className="h-6 w-6 shrink-0 text-ink-3" aria-hidden /> Documento PDF. Ábrelo para leerlo aquí mismo.
              </button>
            ) : viewing.imageUrl ? (
              <button type="button" onClick={() => setZoomed(true)} className="block overflow-hidden rounded-xl border border-line" aria-label="Ver imagen en grande">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={viewing.imageUrl} alt={`Imagen del estudio ${viewing.studyName}`} className="w-full object-contain" />
              </button>
            ) : (
              <p className="text-sm text-ink-2">Este estudio no tiene imagen adjunta.</p>
            )}
            {viewing.observation ? (
              <div>
                <h3 className="text-sm font-semibold text-ink">Observación</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{viewing.observation}</p>
              </div>
            ) : null}
            {viewing.imageUrl ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" icon={Maximize2} onClick={() => setZoomed(true)}>{viewing.mimeType === "application/pdf" ? "Abrir documento" : "Ver en grande"}</Button>
                {can.download ? (
                  <Button
                    variant="secondary"
                    icon={FileDown}
                    onClick={() => {
                      // Descarga en la misma pestaña (la ruta responde como adjunto).
                      const a = document.createElement("a");
                      a.href = `${viewing.imageUrl}?download=1`;
                      a.download = "";
                      a.click();
                    }}
                  >
                    Descargar
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </SidePanel>
      <ImageViewerOverlay
        open={zoomed && Boolean(viewing?.imageUrl)}
        src={viewing?.imageUrl ?? null}
        title={viewing?.studyName ?? "Estudio"}
        mimeType={viewing?.mimeType}
        onClose={closeZoom}
      />
    </div>
  );
}

/** Lo clínico pide el PIN si la clínica lo usa; recepción ve lo suyo sin PIN. */
function ClinicalPart({ clinical, children }: { clinical: boolean; children: React.ReactNode }) {
  return clinical ? <ClinicalLock inline><div>{children}</div></ClinicalLock> : <>{children}</>;
}

function CitasTab({
  upcoming,
  past,
  onOpen,
  canAgenda,
  onSchedule,
}: {
  upcoming: FichaAppointment[];
  past: FichaAppointment[];
  onOpen: (a: FichaAppointment) => void;
  canAgenda: boolean;
  onSchedule: () => void;
}) {
  const [which, setWhich] = useState<"proximas" | "pasadas">(upcoming.length ? "proximas" : "pasadas");
  const rows = which === "proximas" ? upcoming : past;
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
        <Chip label="Próximas" count={upcoming.length} selected={which === "proximas"} onClick={() => setWhich("proximas")} />
        <Chip label="Pasadas" count={past.length} selected={which === "pasadas"} onClick={() => setWhich("pasadas")} />
        {canAgenda ? <Button size="sm" className="ml-auto" icon={CalendarPlus} onClick={onSchedule}>Agendar</Button> : null}
      </div>
      {rows.length === 0 ? (
        <EmptyState compact title={which === "proximas" ? "No tiene citas próximas" : "Todavía no tiene citas pasadas"} />
      ) : (
        <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
          {rows.map((a, i) => (
            <ListRow
              key={a.id}
              index={i}
              onClick={() => onOpen(a)}
              title={`${chileShortDate(a.startAt)} · ${chileTime(a.startAt)}`}
              meta={`${doctorLabel(a)}${a.paymentStatus === "PAID" ? " · Pagada" : a.paymentStatus === "WAIVED" ? " · Sin cobro" : ""}`}
              trailing={<Badge tone={APPOINTMENT_STATUS[a.status]?.tone ?? "neutral"}>{APPOINTMENT_STATUS[a.status]?.label ?? a.status}</Badge>}
            />
          ))}
        </List>
      )}
      <p className="px-5 pb-4 pt-2 text-xs text-ink-3">Se muestran las últimas 50 citas.</p>
    </Card>
  );
}

function PagosHistorial({ state, onRetry }: { state: Load<PaymentItem[]>; onRetry: () => void }) {
  const paid = state.data.filter((x) => x.status === "PAID").reduce((s, x) => s + x.amount, 0);
  const pending = state.data.filter((x) => x.status === "PENDING").reduce((s, x) => s + x.amount, 0);
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="px-5 pt-5">
        <CardHeader title="Pagos de tratamientos" description={state.status === "ready" && state.data.length ? `Pagado ${formatCLP(paid)} · Pendiente ${formatCLP(pending)}` : undefined} />
      </div>
      {state.status === "loading" || state.status === "idle" ? (
        <div className="p-5"><SkeletonRows rows={3} label="Cargando pagos" /></div>
      ) : state.status === "error" ? (
        <ErrorState compact onRetry={onRetry} />
      ) : state.data.length === 0 ? (
        <EmptyState compact icon={Wallet} title="Sin pagos registrados" />
      ) : (
        <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
          {state.data.map((x, i) => (
            <ListRow
              key={x.id}
              index={i}
              title={x.treatment.name}
              meta={`${chileShortDate(x.recordedAt)}${x.notes ? ` · ${x.notes}` : ""}`}
              trailing={
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-ink">{formatCLP(x.amount)}</span>
                  <Badge tone={x.status === "PAID" ? "success" : x.status === "WAIVED" ? "neutral" : "warning"}>
                    {x.status === "PAID" ? "Pagado" : x.status === "WAIVED" ? "Exento" : "Pendiente"}
                  </Badge>
                </div>
              }
            />
          ))}
        </List>
      )}
    </Card>
  );
}
