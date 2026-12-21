"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useState } from "react";
import Select from "@/presentation/common/Select";
import { usePrompt } from "@/presentation/common/dialogs";
import PatientForm from "@/presentation/pacientes/PatientForm";
import {
  CHANNEL_META,
  type BookingOptions,
  type ContactCard,
  type InboxConversation,
  type InboxStatus,
  type PatientHit,
  type TeamMember,
} from "@/domain/messaging/entities";
import { BackIcon, CalendarPlusIcon, CloseIcon, PlusIcon, RecordIcon } from "./icons";
import { handleOf, initials } from "./format";

type Props = {
  conversation: InboxConversation;
  card: ContactCard | null;
  cardError: string | null;
  team: TeamMember[];
  clinicLabel: string;
  onClose: () => void;
  onBackMobile: () => void;
  onStatus: (status: InboxStatus) => Promise<void>;
  onAssign: (userId: string | null) => Promise<void>;
  onTags: (tags: string[]) => Promise<void>;
  onSearchPatients: (q: string) => Promise<PatientHit[]>;
  onLink: (patientId: string | null) => Promise<void>;
  onLoadBooking: () => Promise<BookingOptions | null>;
  onBook: (input: { professionalId: string; boxId: string | null; date: string; time: string; durationMin: number }) => Promise<boolean>;
  onInfo: (message: string) => void;
};

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const TIMES = ["08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00"];

function chileParts(iso: string) {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { day: get("day"), month: MONTHS[Number(get("month")) - 1] ?? "", time: `${get("hour")}:${get("minute")}` };
}

function tomorrow() {
  const date = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function citaClass(status: string) {
  if (status === "Agendada" || status === "Confirmada") return "pill st-open";
  if (status === "Atendida") return "pill neutral";
  if (status === "Cancelada" || status === "No asistió") return "pill danger";
  return "pill st-pend";
}

export default function ContactPanel(props: Props) {
  const { conversation, card } = props;
  const prompt = usePrompt();
  const channel = CHANNEL_META[conversation.channel];
  const [linking, setLinking] = useState(false);
  // F-109: el paciente se crea aquí (antes se abría Pacientes en otra pestaña) y queda vinculado a la conversación.
  const [creatingPatient, setCreatingPatient] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PatientHit[]>([]);
  const [agendaOpen, setAgendaOpen] = useState(false);
  const [options, setOptions] = useState<BookingOptions | null>(null);
  const [booking, setBooking] = useState({ professionalId: "", boxId: "", date: tomorrow(), time: "11:30", durationMin: 30 });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLinking(false);
    setQuery("");
    setHits([]);
    setAgendaOpen(false);
  }, [conversation.id]);

  const { onSearchPatients } = props;
  useEffect(() => {
    if (!linking) return;
    const id = window.setTimeout(() => {
      void onSearchPatients(query).then(setHits);
    }, 250);
    return () => window.clearTimeout(id);
  }, [linking, query, onSearchPatients]);

  const openAgenda = async () => {
    if (!card?.linked) {
      props.onInfo("Vincula el contacto a un paciente para agendarle una cita.");
      return;
    }
    const loaded = options ?? (await props.onLoadBooking());
    if (!loaded) return;
    setOptions(loaded);
    setBooking((current) => ({
      ...current,
      professionalId: current.professionalId || loaded.professionals[0]?.id || "",
      boxId: current.boxId || loaded.boxes[0]?.id || "",
    }));
    setAgendaOpen(true);
  };

  const confirmAgenda = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!booking.professionalId) {
      props.onInfo("Elige un profesional.");
      return;
    }
    setSaving(true);
    const ok = await props.onBook({ ...booking, boxId: booking.boxId || null });
    setSaving(false);
    if (ok) setAgendaOpen(false);
  };

  const addTag = async () => {
    const value = await prompt({ title: "Agregar etiqueta", label: "Etiqueta", placeholder: "Ej.: Presupuesto", validate: (text) => (text.trim() ? null : "Escribe la etiqueta.") });
    if (value?.trim()) await props.onTags([...conversation.tags, value.trim()]);
  };

  const warn = (tag: string) => /reclamo|queja|urgente/i.test(tag);

  return (
    <aside className="pane p-ficha" aria-label="Ficha del contacto">
      <div className="fhead">
        <button type="button" className="btn icon-b close hide-mobile" aria-label="Cerrar ficha" onClick={props.onClose}>
          <CloseIcon />
        </button>
        <button type="button" className="btn icon-b back only-mobile" aria-label="Volver al chat" onClick={props.onBackMobile}>
          <BackIcon />
        </button>
        <span className="av av-l" aria-hidden="true">{initials(conversation.contact.displayName)}</span>
        <div className="fname">{conversation.contact.displayName}</div>
        <div className="fsub">{card?.linked ? `Paciente de ${props.clinicLabel}` : "Contacto nuevo"}</div>
        <div className="tags" style={{ justifyContent: "center" }}>
          {conversation.tags.map((tag) => (
            <button key={tag} type="button" className={warn(tag) ? "tagc warn" : "tagc"} title="Quitar etiqueta" onClick={() => void props.onTags(conversation.tags.filter((item) => item !== tag))}>
              {tag}
              <span aria-hidden="true">×</span>
              <span className="sr">Quitar etiqueta {tag}</span>
            </button>
          ))}
          <button type="button" className="tagc" onClick={() => void addTag()} aria-label="Agregar etiqueta">
            <PlusIcon size={12} /> Etiqueta
          </button>
        </div>
      </div>

      <div className="fsec">
        <h3>Contacto</h3>
        <dl className="kv">
          <dt>Canal</dt>
          <dd>{channel.label}</dd>
          <dt>{channel.handleLabel}</dt>
          <dd className="mono">{handleOf(conversation)}</dd>
          {card?.linked && card.patient && (
            <>
              <dt>Paciente</dt>
              <dd>{card.patient.fullName}</dd>
              {card.patient.email && (
                <>
                  <dt>Correo</dt>
                  <dd>{card.patient.email}</dd>
                </>
              )}
              {card.patient.age && (
                <>
                  <dt>Edad</dt>
                  <dd>{card.patient.age}</dd>
                </>
              )}
              {card.patient.insurance && (
                <>
                  <dt>Previsión</dt>
                  <dd>{card.patient.insurance}</dd>
                </>
              )}
            </>
          )}
        </dl>
        {props.cardError && <div className="alert err">{props.cardError}</div>}
        {card && !card.linked && (
          <>
            <div className="nolink">Este contacto todavía no está vinculado a un paciente de {props.clinicLabel}.</div>
            {!linking ? (
              <div className="actions start">
                <button type="button" className="btn" onClick={() => (card.canSearchPatients ? setLinking(true) : props.onInfo("Necesitas el permiso de Pacientes para vincular."))}>
                  Vincular a paciente
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    card.demo
                      ? props.onInfo("Prototipo: aquí se crea el paciente. Usa “Vincular a paciente” para elegir uno ficticio.")
                      : setCreatingPatient(true)
                  }
                >
                  Crear paciente
                </button>
              </div>
            ) : (
              <div className="agenda">
                <label className="field">
                  <span>Buscar paciente por nombre, RUN o teléfono</span>
                  <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ej.: Josefa" />
                </label>
                <div className="hits" role="listbox" aria-label="Pacientes encontrados">
                  {hits.length === 0 && <span className="hint" style={{ padding: 8 }}>{query.trim().length < 2 && !card.demo ? "Escribe al menos 2 letras." : "Sin resultados."}</span>}
                  {hits.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={async () => {
                        await props.onLink(hit.id);
                        setLinking(false);
                      }}
                    >
                      {hit.fullName}
                      <small>{hit.detail}</small>
                    </button>
                  ))}
                </div>
                <div className="actions">
                  <button type="button" className="btn" onClick={() => setLinking(false)}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {card?.linked && (
          <div className="actions start">
            <button type="button" className="lnk" onClick={() => void props.onLink(null)}>
              Desvincular paciente
            </button>
          </div>
        )}
        <PatientForm
          open={creatingPatient}
          patient={null}
          onClose={() => setCreatingPatient(false)}
          onSaved={(patient) => {
            setCreatingPatient(false);
            void props.onLink(patient.id);
          }}
        />
      </div>

      <div className="fsec">
        <h3>Gestión</h3>
        <div className="field zsel">
          <span>Estado</span>
          <Select
            ariaLabel="Estado de la conversación"
            value={conversation.status}
            onChange={(value) => value !== conversation.status && void props.onStatus(value as InboxStatus)}
            options={[
              { value: "OPEN", label: "Abierta" },
              { value: "PENDING", label: "Pendiente" },
              { value: "RESOLVED", label: "Resuelta" },
            ]}
          />
        </div>
        <div className="field zsel">
          <span>Asignado a</span>
          <Select
            ariaLabel="Asignado a"
            value={conversation.assignedToUserId ?? ""}
            onChange={(value) => (value || null) !== conversation.assignedToUserId && void props.onAssign(value || null)}
            options={[{ value: "", label: "Sin asignar" }, ...props.team.map((member) => ({ value: member.id, label: `${member.name} · ${member.role}` }))]}
          />
        </div>
      </div>

      <div className="fsec">
        <h3>Citas</h3>
        {(card?.appointments ?? []).map((item) => {
          const parts = chileParts(item.startAt);
          return (
            <div key={item.id} className="cita">
              <span className="cal" aria-hidden="true">
                <b>{parts.day}</b>
                <span>{parts.month}</span>
              </span>
              <span className="cita-t">
                <b>{item.specialty}</b>
                <span>{item.professional} · {parts.time}</span>
                <span className="sr">{new Date(item.startAt).toLocaleDateString("es-CL", { dateStyle: "long", timeZone: "America/Santiago" })}</span>
              </span>
              <span className={citaClass(item.status)}>{item.status}</span>
            </div>
          );
        })}
        {card && card.appointments.length === 0 && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{card.linked ? "Sin citas registradas." : "Vincula un paciente para ver sus citas."}</p>}

        {!agendaOpen && (
          <button type="button" className="btn btn-p btn-l" onClick={() => void openAgenda()} disabled={card ? !card.canBook : true}>
            <CalendarPlusIcon />
            Agendar cita
          </button>
        )}
        {agendaOpen && options && (
          <form className="agenda" onSubmit={confirmAgenda} aria-label="Agendar cita">
            <div className="field zsel">
              <span>Profesional</span>
              <Select ariaLabel="Profesional" value={booking.professionalId} onChange={(value) => setBooking({ ...booking, professionalId: value })} options={options.professionals.map((item) => ({ value: item.id, label: item.label }))} emptyText="No hay profesionales" />
            </div>
            <div className="row2">
              <label className="field">
                <span>Fecha</span>
                <DateField value={booking.date} onChange={(v) => setBooking({ ...booking, date: v })} allowClear={false} />
              </label>
              <div className="field zsel">
                <span>Hora</span>
                <Select ariaLabel="Hora" value={booking.time} onChange={(value) => setBooking({ ...booking, time: value })} options={TIMES.map((time) => ({ value: time, label: time }))} />
              </div>
            </div>
            {!options.demo && (
              <div className="row2">
                <div className="field zsel">
                  <span>Box</span>
                  <Select ariaLabel="Box" value={booking.boxId} onChange={(value) => setBooking({ ...booking, boxId: value })} options={options.boxes.map((item) => ({ value: item.id, label: item.label }))} emptyText="No hay boxes" />
                </div>
                <div className="field zsel">
                  <span>Duración</span>
                  <Select ariaLabel="Duración" value={String(booking.durationMin)} onChange={(value) => setBooking({ ...booking, durationMin: Number(value) })} options={options.durations.map((item) => ({ value: String(item), label: `${item} min` }))} />
                </div>
              </div>
            )}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setAgendaOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-p" disabled={saving}>
                {saving ? "Agendando…" : "Confirmar cita"}
              </button>
            </div>
          </form>
        )}
        {card?.recordUrl ? (
          <a className="lnk" href={card.recordUrl}>
            <RecordIcon />
            Abrir ficha clínica
          </a>
        ) : (
          <button
            type="button"
            className="lnk"
            onClick={() =>
              props.onInfo(
                card?.demo
                  ? card.linked
                    ? `Prototipo: en el producto se abre la ficha clínica de ${conversation.contact.displayName}.`
                    : "Vincula el contacto a un paciente para ver su ficha clínica."
                  : card?.linked
                    ? "Necesitas el permiso de Pacientes para abrir la ficha clínica."
                    : "Vincula el contacto a un paciente para ver su ficha clínica."
              )
            }
          >
            <RecordIcon />
            Abrir ficha clínica
          </button>
        )}
      </div>
    </aside>
  );
}
