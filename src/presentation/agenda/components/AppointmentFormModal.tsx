"use client";

import AttentionTypeSelect from "./AttentionTypeSelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { END_HOUR, NOTE_MAX_LENGTH, SLOT_MINUTES, START_HOUR } from "../agenda.constants";
import { normalizeId } from "@/lib/normalize";
import type {
  AgendaBox,
  AgendaDoctor,
  AgendaPatient,
  AppointmentFormState,
  AgendaTreatment,
  ContinuousPlanFormState,
} from "../agenda.types";

const CALENDAR_WEEK_DAYS = ["L", "M", "M", "J", "V", "S", "D"];
const monthFormatter = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" });
const dateLabelFormatter = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "long",
  year: "numeric",
});

function toMonthStart(value?: string) {
  if (value) {
    const parsedDate = new Date(`${value}T00:00:00`);
    if (!Number.isNaN(parsedDate.getTime())) {
      return new Date(parsedDate.getFullYear(), parsedDate.getMonth(), 1);
    }
  }

  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), 1);
}

function formatDateValue(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildCalendarDays(monthDate: Date) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1);
  const lastDayOfMonth = new Date(year, month + 1, 0);
  const leadingEmptyDays = (firstDayOfMonth.getDay() + 6) % 7;
  const calendarDays: Array<Date | null> = [];

  for (let index = 0; index < leadingEmptyDays; index += 1) {
    calendarDays.push(null);
  }

  for (let day = 1; day <= lastDayOfMonth.getDate(); day += 1) {
    calendarDays.push(new Date(year, month, day));
  }

  while (calendarDays.length % 7 !== 0) {
    calendarDays.push(null);
  }

  return calendarDays;
}

function buildTimeSlots() {
  const slots: string[] = [];

  for (let hour = START_HOUR; hour <= END_HOUR; hour += 1) {
    for (let minute = 0; minute < 60; minute += SLOT_MINUTES) {
      if (hour === END_HOUR && minute > 0) {
        continue;
      }
      slots.push(`${`${hour}`.padStart(2, "0")}:${`${minute}`.padStart(2, "0")}`);
    }
  }

  return slots;
}

type Props = {
  editingId: string | null;
  form: AppointmentFormState;
  patients: AgendaPatient[];
  patientSearchLoading: boolean;
  isRegisteringNewPatient: boolean;
  doctors: AgendaDoctor[];
  boxes: AgendaBox[];
  treatments: AgendaTreatment[];
  continuousPlanForm: ContinuousPlanFormState;
  errorMessage: string | null;
  /** El horario choca con otra cita del profesional/box y se puede dar como sobrecupo. */
  overbookOffer?: boolean;
  overbookingMaxPerDay?: number;
  onConfirmOverbook?: () => void;
  onDismissOverbook?: () => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent) => void;
  onFieldChange: (field: keyof AppointmentFormState, value: string) => void;
  onContinuousPlanFieldChange: (field: "name" | "notes" | "totalSessions" | "frequencyDays", value: string) => void;
  onContinuousPlanEnabledChange: (enabled: boolean) => void;
  onContinuousPlanTreatmentToggle: (treatmentId: string) => void;
  onPatientRunChange: (value: string) => void;
  onPatientSelect: (patientId: string) => void;
  onStartRegisterNewPatient: () => void;
  onOpenCancelConfirm: () => void;
};

export default function AppointmentFormModal({
  editingId,
  form,
  patients,
  patientSearchLoading,
  isRegisteringNewPatient,
  doctors,
  boxes,
  treatments,
  continuousPlanForm,
  errorMessage,
  overbookOffer = false,
  overbookingMaxPerDay = 0,
  onConfirmOverbook,
  onDismissOverbook,
  onClose,
  onSubmit,
  onFieldChange,
  onContinuousPlanFieldChange,
  onContinuousPlanEnabledChange,
  onContinuousPlanTreatmentToggle,
  onPatientRunChange,
  onPatientSelect,
  onStartRegisterNewPatient,
  onOpenCancelConfirm,
}: Props) {
  const shouldShowPatientResults = !isRegisteringNewPatient && !form.patientId && normalizeId(form.patientRun).length >= 3;
  const fieldClassName =
    "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-700 transition-all duration-200 focus:border-[#50c9d5] focus:outline-none focus:ring-2 focus:ring-[#50c9d5]/15";
  const dropdownTriggerClassName =
    "flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-sm text-slate-700 transition-all duration-200 hover:border-[#50c9d5]/40 focus:outline-none";
  const dropdownPanelClassName =
    "animate-fade-in absolute left-0 right-0 top-[calc(100%+8px)] z-20 overflow-hidden rounded-2xl border border-[#50c9d5]/20 bg-white shadow-xl shadow-[#50c9d5]/10";
  const dropdownItemClassName =
    "flex w-full items-center justify-between px-4 py-3 text-left text-sm transition-colors duration-200 hover:bg-[#50c9d5]/5";
  const [openDropdown, setOpenDropdown] = useState<"doctor" | "box" | "date" | "start" | "end" | "planTreatments" | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => toMonthStart(form.date));
  const doctorDropdownRef = useRef<HTMLDivElement | null>(null);
  const boxDropdownRef = useRef<HTMLDivElement | null>(null);
  const dateDropdownRef = useRef<HTMLDivElement | null>(null);
  const startDropdownRef = useRef<HTMLDivElement | null>(null);
  const endDropdownRef = useRef<HTMLDivElement | null>(null);
  const planTreatmentsDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        doctorDropdownRef.current?.contains(target) ||
        boxDropdownRef.current?.contains(target) ||
        dateDropdownRef.current?.contains(target) ||
        startDropdownRef.current?.contains(target) ||
        endDropdownRef.current?.contains(target) ||
        planTreatmentsDropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpenDropdown(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    setCalendarMonth(toMonthStart(form.date));
  }, [form.date]);

  const selectedDoctorLabel = useMemo(() => {
    const selectedDoctor = doctors.find((doctor) => doctor.id === form.doctorId);
    return selectedDoctor
      ? `${selectedDoctor.profile?.firstName ?? ""} ${selectedDoctor.profile?.lastName ?? ""}`.trim()
      : "Profesional";
  }, [doctors, form.doctorId]);

  const selectedBoxLabel = useMemo(() => {
    const selectedBox = boxes.find((box) => box.id === form.boxId);
    return selectedBox?.name ?? "Box";
  }, [boxes, form.boxId]);

  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);
  const timeSlots = useMemo(() => buildTimeSlots(), []);
  const selectedDateLabel = useMemo(() => {
    if (!form.date) {
      return "Fecha";
    }

    const selectedDate = new Date(`${form.date}T00:00:00`);
    if (Number.isNaN(selectedDate.getTime())) {
      return "Fecha";
    }

    return dateLabelFormatter.format(selectedDate);
  }, [form.date]);
  const selectedPlanTreatments = useMemo(
    () => treatments.filter((treatment) => continuousPlanForm.treatmentIds.includes(treatment.id)),
    [treatments, continuousPlanForm.treatmentIds],
  );
  const selectedPlanTreatmentSummary = useMemo(() => {
    if (selectedPlanTreatments.length === 0) {
      return "Sin tratamientos seleccionados";
    }

    const visibleNames = selectedPlanTreatments.slice(0, 2).map((treatment) => treatment.name);
    const remaining = selectedPlanTreatments.length - visibleNames.length;

    return remaining > 0 ? `${visibleNames.join(", ")} +${remaining} mas` : visibleNames.join(", ");
  }, [selectedPlanTreatments]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm transition-opacity" onClick={onClose} />
      <div className="relative w-full max-w-2xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">
              {editingId ? "Editar cita" : "Nueva cita"}
            </p>
            <h3 className="mt-1 text-xl font-semibold text-slate-900">
              {editingId ? "Actualizar detalles de la cita" : "Agendar cita médica"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        <form onSubmit={onSubmit} className="mt-6 grid gap-4">
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              placeholder="Run"
              value={form.patientRun}
              onChange={(event) => onPatientRunChange(event.target.value)}
              className={fieldClassName}
            />

            {shouldShowPatientResults && (
              <div className="animate-fade-in absolute left-0 right-0 top-[calc(100%+8px)] z-20 overflow-hidden rounded-2xl border border-[#50c9d5]/20 bg-white shadow-xl shadow-[#50c9d5]/10">
                {patientSearchLoading ? (
                  <div className="px-4 py-3 text-sm text-slate-500">Buscando pacientes...</div>
                ) : patients.length > 0 ? (
                  <div className="max-h-64 overflow-y-auto">
                    {patients.map((patient) => (
                      <button
                        key={patient.id}
                        type="button"
                        onClick={() => onPatientSelect(patient.id)}
                        className="flex w-full items-start justify-between gap-3 border-b border-[#50c9d5]/10 px-4 py-3 text-left transition-colors duration-200 last:border-b-0 hover:bg-[#50c9d5]/5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {patient.firstName} {patient.lastName}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            RUN {patient.run}
                          </p>
                        </div>
                        <div className="shrink-0 text-right text-[11px] text-slate-400">
                          {patient.phone || patient.email || ""}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div>
                    <div className="px-4 py-3 text-sm text-slate-500">
                      No se encontraron pacientes para ese Run.
                    </div>
                    <button
                      type="button"
                      onClick={onStartRegisterNewPatient}
                      className="flex w-full items-center gap-2 border-t border-[#50c9d5]/10 px-4 py-3 text-sm font-medium text-[#1e737b] transition-colors hover:bg-[#50c9d5]/5"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                      Registrar paciente nuevo
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <input
              type="text"
              placeholder="Nombre"
              value={form.patientFirstName}
              onChange={(event) => onFieldChange("patientFirstName", event.target.value)}
              className={fieldClassName}
            />
            <input
              type="text"
              placeholder="Primer apellido"
              value={form.patientLastName}
              onChange={(event) => onFieldChange("patientLastName", event.target.value)}
              className={fieldClassName}
            />
          </div>
          {isRegisteringNewPatient && (
            <input
              type="text"
              placeholder="Segundo apellido (opcional)"
              value={form.patientSecondLastName}
              onChange={(event) => onFieldChange("patientSecondLastName", event.target.value)}
              className={fieldClassName}
            />
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <input
              type="email"
              placeholder="Correo electrónico"
              value={form.patientEmail}
              onChange={(event) => onFieldChange("patientEmail", event.target.value)}
              className={fieldClassName}
            />
            <input
              type="tel"
              placeholder="Número de teléfono"
              value={form.patientPhone}
              onChange={(event) => onFieldChange("patientPhone", event.target.value)}
              className={fieldClassName}
            />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div ref={doctorDropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((current) => (current === "doctor" ? null : "doctor"))}
                className={`${dropdownTriggerClassName} ${
                  openDropdown === "doctor"
                    ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                    : ""
                }`}
              >
                <span className={form.doctorId ? "text-slate-700" : "text-slate-400"}>
                  {selectedDoctorLabel}
                </span>
                <span
                  className={`text-[#1e737b] transition-transform duration-200 ${
                    openDropdown === "doctor" ? "rotate-180" : ""
                  }`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                </span>
              </button>

              {openDropdown === "doctor" && (
                <div className={dropdownPanelClassName}>
                  <div className="max-h-64 overflow-y-auto py-1">
                    <button
                      type="button"
                        onClick={() => {
                          onFieldChange("doctorId", "");
                          setOpenDropdown(null);
                        }}
                      className={`${dropdownItemClassName} ${
                        !form.doctorId ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-600"
                      }`}
                    >
                      <span>Profesional</span>
                    </button>
                    {doctors.map((doctor) => {
                      const label = `${doctor.profile?.firstName ?? ""} ${doctor.profile?.lastName ?? ""}`.trim();
                      const selected = form.doctorId === doctor.id;
                      return (
                        <button
                          key={doctor.id}
                          type="button"
                          onClick={() => {
                            onFieldChange("doctorId", doctor.id);
                            setOpenDropdown(null);
                          }}
                          className={`${dropdownItemClassName} ${
                            selected ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-700"
                          }`}
                        >
                          <span className="truncate">{label || "Profesional"}</span>
                          {selected ? (
                            <span className="text-[#1e737b]">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div ref={boxDropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((current) => (current === "box" ? null : "box"))}
                className={`${dropdownTriggerClassName} ${
                  openDropdown === "box"
                    ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                    : ""
                }`}
              >
                <span className={form.boxId ? "text-slate-700" : "text-slate-400"}>
                  {selectedBoxLabel}
                </span>
                <span
                  className={`text-[#1e737b] transition-transform duration-200 ${
                    openDropdown === "box" ? "rotate-180" : ""
                  }`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                </span>
              </button>

              {openDropdown === "box" && (
                <div className={dropdownPanelClassName}>
                  <div className="max-h-64 overflow-y-auto py-1">
                    <button
                      type="button"
                        onClick={() => {
                          onFieldChange("boxId", "");
                          setOpenDropdown(null);
                        }}
                      className={`${dropdownItemClassName} ${
                        !form.boxId ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-600"
                      }`}
                    >
                      <span>Box</span>
                    </button>
                    {boxes.map((box) => {
                      const selected = form.boxId === box.id;
                      return (
                        <button
                          key={box.id}
                          type="button"
                          onClick={() => {
                            onFieldChange("boxId", box.id);
                            setOpenDropdown(null);
                          }}
                          className={`${dropdownItemClassName} ${
                            selected ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-700"
                          }`}
                        >
                          <span className="truncate">{box.name}</span>
                          {selected ? (
                            <span className="text-[#1e737b]">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div ref={dateDropdownRef} className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((current) => (current === "date" ? null : "date"))}
                className={`${dropdownTriggerClassName} ${
                  openDropdown === "date"
                    ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                    : ""
                }`}
              >
                <span className={`truncate ${form.date ? "text-slate-700" : "text-slate-400"}`}>
                  {selectedDateLabel}
                </span>
                <span
                  className={`text-[#1e737b] transition-transform duration-200 ${
                    openDropdown === "date" ? "rotate-180" : ""
                  }`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                </span>
              </button>

              {openDropdown === "date" && (
                <div className="animate-fade-in absolute bottom-[calc(100%+8px)] left-0 right-0 z-20 overflow-hidden rounded-2xl border border-[#50c9d5]/20 bg-white p-4 shadow-xl shadow-[#50c9d5]/10">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          (current) => new Date(current.getFullYear(), current.getMonth() - 1, 1),
                        )
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#1e737b] transition-colors hover:bg-[#50c9d5]/10"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                    </button>
                    <p className="text-sm font-semibold capitalize text-slate-800">
                      {monthFormatter.format(calendarMonth)}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setCalendarMonth(
                          (current) => new Date(current.getFullYear(), current.getMonth() + 1, 1),
                        )
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#1e737b] transition-colors hover:bg-[#50c9d5]/10"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-7 gap-1 text-center">
                    {CALENDAR_WEEK_DAYS.map((dayLabel, index) => (
                      <span
                        key={`${dayLabel}-${index}`}
                        className="pb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400"
                      >
                        {dayLabel}
                      </span>
                    ))}
                    {calendarDays.map((calendarDay, index) => {
                      if (!calendarDay) {
                        return <span key={`empty-${index}`} className="h-10 w-10" />;
                      }

                      const dayValue = formatDateValue(calendarDay);
                      const isSelected = form.date === dayValue;
                      const isToday = formatDateValue(new Date()) === dayValue;

                      return (
                        <button
                          key={dayValue}
                          type="button"
                          onClick={() => {
                            onFieldChange("date", dayValue);
                            setOpenDropdown(null);
                          }}
                          className={`flex h-10 w-10 items-center justify-center rounded-xl text-sm font-medium transition-all duration-200 ${
                            isSelected
                              ? "bg-[#50c9d5] text-[#080b04] shadow-lg shadow-[#50c9d5]/25"
                              : isToday
                                ? "bg-[#50c9d5]/10 text-[#1e737b]"
                                : "text-slate-600 hover:bg-[#50c9d5]/8 hover:text-[#1e737b]"
                          }`}
                        >
                          {calendarDay.getDate()}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div ref={startDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenDropdown((current) => (current === "start" ? null : "start"))}
                  className={`${dropdownTriggerClassName} ${
                    openDropdown === "start"
                      ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                      : ""
                  }`}
                >
                  <span className={form.start ? "text-slate-700" : "text-slate-400"}>
                    {form.start || "Hora inicio"}
                  </span>
                  <span
                    className={`text-[#1e737b] transition-transform duration-200 ${
                      openDropdown === "start" ? "rotate-180" : ""
                    }`}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                  </span>
                </button>

                {openDropdown === "start" && (
                  <div className={dropdownPanelClassName}>
                    <div className="max-h-64 overflow-y-auto py-1">
                      {timeSlots.map((timeValue) => {
                        const selected = form.start === timeValue;
                        return (
                          <button
                            key={`start-${timeValue}`}
                            type="button"
                            onClick={() => {
                              onFieldChange("start", timeValue);
                              setOpenDropdown(null);
                            }}
                            className={`${dropdownItemClassName} ${
                              selected ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-700"
                            }`}
                          >
                            <span>{timeValue}</span>
                            {selected ? (
                              <span className="text-[#1e737b]">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div ref={endDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenDropdown((current) => (current === "end" ? null : "end"))}
                  className={`${dropdownTriggerClassName} ${
                    openDropdown === "end"
                      ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                      : ""
                  }`}
                >
                  <span className={form.end ? "text-slate-700" : "text-slate-400"}>
                    {form.end || "Hora fin"}
                  </span>
                  <span
                    className={`text-[#1e737b] transition-transform duration-200 ${
                      openDropdown === "end" ? "rotate-180" : ""
                    }`}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
                  </span>
                </button>

                {openDropdown === "end" && (
                  <div className={dropdownPanelClassName}>
                    <div className="max-h-64 overflow-y-auto py-1">
                      {timeSlots.map((timeValue) => {
                        const selected = form.end === timeValue;
                        return (
                          <button
                            key={`end-${timeValue}`}
                            type="button"
                            onClick={() => {
                              onFieldChange("end", timeValue);
                              setOpenDropdown(null);
                            }}
                            className={`${dropdownItemClassName} ${
                              selected ? "bg-[#50c9d5]/10 text-[#1e737b]" : "text-slate-700"
                            }`}
                          >
                            <span>{timeValue}</span>
                            {selected ? (
                              <span className="text-[#1e737b]">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="relative">
            <textarea
              placeholder="Descripción"
              value={form.notes}
              maxLength={NOTE_MAX_LENGTH}
              onChange={(event) => onFieldChange("notes", event.target.value)}
              className={`${fieldClassName} min-h-[90px] pr-16`}
            />
            <span className="pointer-events-none absolute bottom-2.5 right-3 text-xs text-slate-300">
              {form.notes.length}/{NOTE_MAX_LENGTH}
            </span>
          </div>

          <AttentionTypeSelect
            doctorId={form.doctorId}
            value={form.attentionTypeKey}
            onChange={(key) => onFieldChange("attentionTypeKey", key)}
          />

          {!editingId && (
            <div className="rounded-2xl border border-[#50c9d5]/20 bg-[#50c9d5]/[0.04] p-4">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Crear plan continuo</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Genera multiples sesiones a partir de esta primera cita.
                  </p>
                </div>
                <span className="relative inline-flex h-6 w-11 shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={continuousPlanForm.enabled}
                    onChange={(event) => onContinuousPlanEnabledChange(event.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="absolute inset-0 rounded-full bg-slate-200 transition-colors peer-checked:bg-[#50c9d5]" />
                  <span className="absolute left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5" />
                </span>
              </label>

              {continuousPlanForm.enabled && (
                <div className="mt-4 grid gap-3">
                  <input
                    type="text"
                    placeholder="Nombre del plan"
                    value={continuousPlanForm.name}
                    onChange={(event) => onContinuousPlanFieldChange("name", event.target.value)}
                    className={fieldClassName}
                  />

                  <div className="grid gap-3 md:grid-cols-2">
                    <input
                      type="number"
                      min={1}
                      placeholder="Cantidad de sesiones"
                      value={continuousPlanForm.totalSessions}
                      onChange={(event) => onContinuousPlanFieldChange("totalSessions", event.target.value)}
                      className={fieldClassName}
                    />
                    <input
                      type="number"
                      min={1}
                      placeholder="Frecuencia (dias)"
                      value={continuousPlanForm.frequencyDays}
                      onChange={(event) => onContinuousPlanFieldChange("frequencyDays", event.target.value)}
                      className={fieldClassName}
                    />
                  </div>

                  <textarea
                    placeholder="Notas del plan (opcional)"
                    value={continuousPlanForm.notes}
                    onChange={(event) => onContinuousPlanFieldChange("notes", event.target.value)}
                    className={`${fieldClassName} min-h-[80px]`}
                  />

                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
                      Tratamientos del plan
                    </p>
                    {treatments.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-500">
                        No hay tratamientos disponibles para asociar.
                      </p>
                    ) : (
                      <div ref={planTreatmentsDropdownRef} className="relative mt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenDropdown((current) => (current === "planTreatments" ? null : "planTreatments"))
                          }
                          className={`${dropdownTriggerClassName} ${
                            openDropdown === "planTreatments"
                              ? "border-[#50c9d5] ring-2 ring-[#50c9d5]/15"
                              : ""
                          }`}
                        >
                          <span className={selectedPlanTreatments.length > 0 ? "text-slate-700" : "text-slate-400"}>
                            {selectedPlanTreatments.length > 0
                              ? `${selectedPlanTreatments.length} tratamiento${
                                  selectedPlanTreatments.length === 1 ? "" : "s"
                                } seleccionado${selectedPlanTreatments.length === 1 ? "" : "s"}`
                              : "Seleccionar tratamientos"}
                          </span>
                          <span
                            className={`text-[#1e737b] transition-transform duration-200 ${
                              openDropdown === "planTreatments" ? "rotate-180" : ""
                            }`}
                          >
                            <svg
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </span>
                        </button>

                        {openDropdown === "planTreatments" && (
                          <div className={dropdownPanelClassName}>
                            <div className="max-h-56 overflow-y-auto py-1">
                              {treatments.map((treatment) => {
                                const selected = continuousPlanForm.treatmentIds.includes(treatment.id);
                                return (
                                  <label
                                    key={treatment.id}
                                    className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm transition-colors ${
                                      selected
                                        ? "bg-[#50c9d5]/10 text-[#1e737b]"
                                        : "text-slate-700 hover:bg-[#50c9d5]/5"
                                    }`}
                                  >
                                    <span className="truncate">{treatment.name}</span>
                                    <input
                                      type="checkbox"
                                      checked={selected}
                                      onChange={() => onContinuousPlanTreatmentToggle(treatment.id)}
                                      className="h-4 w-4 rounded border-slate-300 text-[#1e737b] focus:ring-[#50c9d5]/40"
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <p className="mt-2 text-xs text-slate-500">{selectedPlanTreatmentSummary}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="animate-fade-in rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-600">
              {errorMessage}
            </div>
          )}

          {overbookOffer && (
            <div
              role="alert"
              className="animate-fade-in rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <p className="font-semibold">Ese horario ya está ocupado</p>
              <p className="mt-1 text-amber-800">
                El profesional o el box ya tienen una cita a esa hora. Puedes agendarla igual como{" "}
                <strong>sobrecupo</strong>: quedará marcada en la agenda y se avisará al profesional.
                {overbookingMaxPerDay > 0
                  ? ` Máximo ${overbookingMaxPerDay} sobrecupo${overbookingMaxPerDay === 1 ? "" : "s"} por profesional al día.`
                  : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onConfirmOverbook}
                  className="rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-600"
                >
                  Agendar como sobrecupo
                </button>
                <button
                  type="button"
                  onClick={onDismissOverbook}
                  className="rounded-full border border-amber-300 px-4 py-2 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100"
                >
                  Elegir otro horario
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col justify-end gap-3 pt-2 sm:flex-row">
            <button
              type="button"
              onClick={editingId ? onOpenCancelConfirm : onClose}
              className="rounded-full border border-slate-200 px-5 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-800"
            >
              {editingId ? "Cancelar cita" : "Cancelar"}
            </button>
            <button
              type="submit"
              className="rounded-full bg-[#50c9d5] px-5 py-2.5 text-sm font-semibold text-[#080b04] transition-all hover:bg-[#45bcc8] hover:shadow-lg hover:shadow-[#50c9d5]/20"
            >
              {isRegisteringNewPatient ? "Guardar paciente y cita" : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
