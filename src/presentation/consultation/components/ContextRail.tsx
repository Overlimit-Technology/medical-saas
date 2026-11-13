"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  FileText,
  HeartPulse,
  Layers,
  Phone,
  Receipt,
  TriangleAlert,
} from "lucide-react";
import type { ConsultationBootstrap } from "@/domain/consultations/entities/Consultation";
import { formatCurrency, formatDateTime, formatRelative } from "../consultation.utils";

/** QA sesión 10: el sexo guardado en inglés ("female") se muestra en español. */
const genderLabel = (g: string) => ({ female: "Femenino", male: "Masculino", other: "Otro" } as Record<string, string>)[g.toLowerCase()] ?? g;

type Props = {
  bootstrap: ConsultationBootstrap;
};

function RailSection({
  title,
  icon: Icon,
  badge,
  defaultOpen = true,
  children,
}: {
  title: string;
  icon: typeof Layers;
  badge?: string | number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="rounded-2xl border border-line bg-surface shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left"
      >
        <Icon size={14} className="shrink-0 text-accent-strong" />
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-2">
          {title}
        </span>
        {badge !== undefined && (
          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-strong">
            {badge}
          </span>
        )}
        <ChevronDown
          size={14}
          className={`shrink-0 text-ink-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && <div className="animate-slide-down overflow-hidden px-4 pb-4">{children}</div>}
    </section>
  );
}

/**
 * Columna de contexto: lo que el profesional necesita tener a la vista sin
 * salir de la etapa en la que esta trabajando.
 */
export default function ContextRail({ bootstrap }: Props) {
  const { patient, history, appointment } = bootstrap;
  const allergies = history.carriedAllergies?.trim();
  const lastVisit = history.timeline[0];

  return (
    <aside className="flex flex-col gap-3">
      {allergies && (
        <div className="animate-rise-in rounded-2xl border border-danger/30 bg-danger-soft p-4">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-danger">
            <TriangleAlert size={13} /> Alergias
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-danger">{allergies}</p>
        </div>
      )}

      <RailSection title="Paciente" icon={HeartPulse}>
        <dl className="space-y-2 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-ink-3">RUN</dt>
            <dd className="font-medium tabular-nums text-ink">{patient.run}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-ink-3">Edad</dt>
            <dd className="font-medium text-ink">
              {patient.age !== null ? `${patient.age} años` : "Sin registro"}
            </dd>
          </div>
          {patient.gender && (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-xs text-ink-3">Sexo</dt>
              <dd className="font-medium text-ink">{genderLabel(patient.gender)}</dd>
            </div>
          )}
          {patient.phone && (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-xs text-ink-3">Teléfono</dt>
              <dd className="font-medium tabular-nums text-ink">{patient.phone}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-xs text-ink-3">Atenciones</dt>
            <dd className="font-medium text-ink">{history.totalVisits}</dd>
          </div>
        </dl>

        {patient.emergencyContactName && (
          <div className="mt-3 rounded-xl bg-surface-2 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-3">
              <Phone size={10} /> Contacto de emergencia
            </p>
            <p className="mt-1 text-sm font-medium text-ink">
              {patient.emergencyContactName}
            </p>
            {patient.emergencyContactPhone && (
              <p className="text-xs tabular-nums text-ink-2">
                {patient.emergencyContactPhone}
              </p>
            )}
          </div>
        )}
      </RailSection>

      {history.carriedMedication?.trim() && (
        <RailSection title="Medicación actual" icon={AlertTriangle} defaultOpen={false}>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-2">
            {history.carriedMedication}
          </p>
        </RailSection>
      )}

      {history.timeline.length > 0 && (
        <RailSection title="Consultas previas" icon={Layers} badge={history.totalVisits}>
          <ol className="relative space-y-3 border-l border-line pl-4">
            {history.timeline.map((entry, index) => (
              <li
                key={entry.id}
                className="animate-rise-in relative"
                style={{ animationDelay: `${index * 45}ms` }}
              >
                <span
                  className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ring-2 ring-white ${
                    index === 0 ? "bg-accent" : "bg-ink-3"
                  }`}
                />
                <p className="text-xs font-semibold text-ink-2">
                  {formatRelative(entry.startedAt)}
                  <span className="ml-1.5 font-normal text-ink-3">
                    {formatDateTime(entry.startedAt)}
                  </span>
                </p>
                {entry.diagnosis ? (
                  <p className="mt-0.5 line-clamp-2 text-sm text-ink">{entry.diagnosis}</p>
                ) : entry.chiefComplaint ? (
                  <p className="mt-0.5 line-clamp-2 text-sm italic text-ink-2">
                    {entry.chiefComplaint}
                  </p>
                ) : (
                  <p className="mt-0.5 text-sm text-ink-3">Sin diagnóstico ni motivo anotado</p>
                )}
                <p className="mt-0.5 text-[11px] text-ink-3">{entry.doctorName}</p>
              </li>
            ))}
          </ol>

          {lastVisit?.indications && (
            <div className="mt-3 rounded-xl border border-accent bg-accent-soft px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-accent-strong">
                Indicaciones de la vez anterior
              </p>
              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-ink-2">
                {lastVisit.indications}
              </p>
            </div>
          )}
        </RailSection>
      )}

      {history.plans.length > 0 && (
        <RailSection title="Planes de tratamiento" icon={Layers} badge={history.plans.length}>
          <ul className="space-y-2.5">
            {history.plans.map((plan) => {
              const percent =
                plan.totalSessions > 0
                  ? Math.round((plan.completedSessions / plan.totalSessions) * 100)
                  : 0;

              return (
                <li key={plan.id} className="rounded-xl bg-surface-2 px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                      {plan.name}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        plan.status === "ACTIVE"
                          ? "bg-accent text-accent-strong"
                          : "bg-line text-ink-2"
                      }`}
                    >
                      {plan.status === "ACTIVE" ? "Activo" : "Cerrado"}
                    </span>
                  </div>

                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-700 ease-out"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-ink-3">
                    {plan.completedSessions} de {plan.totalSessions} sesiones
                    {plan.nextSessionAt ? ` · próxima ${formatDateTime(plan.nextSessionAt)}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        </RailSection>
      )}

      {history.upcomingAppointments.length > 0 && (
        <RailSection
          title="Proximas citas"
          icon={CalendarClock}
          badge={history.upcomingAppointments.length}
          defaultOpen={false}
        >
          <ul className="space-y-2">
            {history.upcomingAppointments.map((item) => (
              <li key={item.id} className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <p className="font-medium text-ink">{formatDateTime(item.startAt)}</p>
                <p className="text-[11px] text-ink-3">
                  {item.doctorName} · {item.boxName}
                </p>
              </li>
            ))}
          </ul>
        </RailSection>
      )}

      {history.treatments.length > 0 && (
        <RailSection title="Tratamientos y cobros" icon={Receipt} defaultOpen={false}>
          <ul className="space-y-2">
            {history.treatments.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 border-b border-line pb-2 text-sm last:border-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{item.name}</p>
                  <p className="text-[11px] text-ink-3">{formatRelative(item.performedAt)}</p>
                </div>
                {item.amount !== null && (
                  <span
                    className={`shrink-0 text-xs font-semibold tabular-nums ${
                      item.paymentStatus === "PAID" ? "text-success" : "text-ink-3"
                    }`}
                  >
                    {formatCurrency(item.amount)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </RailSection>
      )}

      {history.records.length > 0 && (
        <RailSection
          title="Fichas del paciente"
          icon={FileText}
          badge={history.records.length}
          defaultOpen={false}
        >
          <ul className="space-y-2">
            {history.records.map((record) => (
              <li key={record.id} className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate font-medium text-ink">
                    {record.templateName}
                  </p>
                  {record.belongsToThisAppointment && (
                    <span className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[9px] font-bold uppercase text-accent-strong">
                      Hoy
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-ink-3">
                  {formatRelative(record.createdAt)} · {record.doctorName}
                </p>
              </li>
            ))}
          </ul>
        </RailSection>
      )}

      {appointment.notes?.trim() && (
        <RailSection title="Nota de la agenda" icon={FileText} defaultOpen={false}>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-2">
            {appointment.notes}
          </p>
        </RailSection>
      )}
    </aside>
  );
}
