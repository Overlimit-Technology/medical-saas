"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useState } from "react";
import { Button, Field, Input, Select } from "@/presentation/ui";
import { SidePanel } from "@/presentation/ui";
import { useAlert } from "@/presentation/common/dialogs";
import { formatRun, isValidRun } from "@/lib/run";
import { INTERESTS, readInterests, type InterestKey } from "@/lib/events/audience";
import type { PatientDetail } from "./types";

type FormState = {
  firstName: string;
  lastName: string;
  secondLastName: string;
  run: string;
  phone: string;
  email: string;
  birthDate: string;
  gender: string;
  address: string;
  city: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  occupation: string;
  healthInsurance: string;
  legalGuardianName: string;
  legalGuardianRun: string;
};

const EMPTY: FormState = {
  firstName: "",
  lastName: "",
  secondLastName: "",
  run: "",
  phone: "",
  email: "",
  birthDate: "",
  gender: "",
  address: "",
  city: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  occupation: "",
  healthInsurance: "",
  legalGuardianName: "",
  legalGuardianRun: "",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{8,20}$/;

const GENDERS = [
  { value: "", label: "Sin registrar" },
  { value: "Femenino", label: "Femenino" },
  { value: "Masculino", label: "Masculino" },
  { value: "Intersexual", label: "Intersexual" },
  { value: "Prefiere no decir", label: "Prefiere no decir" },
];

/** Sistema de salud al que pertenece: la ficha clínica lo exige (Decreto 41). */
const INSURANCES = ["Fonasa A", "Fonasa B", "Fonasa C", "Fonasa D", "Isapre", "Fuerzas Armadas o Carabineros", "Particular, sin previsión"];
const insuranceOptions = (current: string) => [{ value: "", label: "Sin registrar" }, ...[...INSURANCES, ...(current && !INSURANCES.includes(current) ? [current] : [])].map((v) => ({ value: v, label: v }))];

const isMinor = (birthDate: string) => {
  const [y, m, d] = birthDate.split("-").map(Number);
  if (!y || !m || !d) return false;
  const now = new Date();
  return new Date(y + 18, m - 1, d) > now;
};

function fromPatient(p: PatientDetail | null): FormState {
  if (!p) return EMPTY;
  return {
    firstName: p.firstName ?? "",
    lastName: p.lastName ?? "",
    secondLastName: p.secondLastName ?? "",
    run: p.run ?? "",
    phone: p.phone ?? "",
    email: p.email ?? "",
    birthDate: p.birthDate ? String(p.birthDate).slice(0, 10) : "",
    gender: ({ female: "Femenino", male: "Masculino", f: "Femenino", m: "Masculino" } as Record<string, string>)[(p.gender ?? "").toLowerCase()] ?? p.gender ?? "",
    address: p.address ?? "",
    city: p.city ?? "",
    emergencyContactName: p.emergencyContactName ?? "",
    emergencyContactPhone: p.emergencyContactPhone ?? "",
    occupation: p.occupation ?? "",
    healthInsurance: p.healthInsurance ?? "",
    legalGuardianName: p.legalGuardianName ?? "",
    legalGuardianRun: p.legalGuardianRun ?? "",
  };
}

function validate(f: FormState) {
  const e: Partial<Record<keyof FormState, string>> = {};
  if (!f.firstName.trim()) e.firstName = "Escribe el nombre.";
  if (!f.lastName.trim()) e.lastName = "Escribe el primer apellido.";
  if (!f.run.trim()) e.run = "Escribe el RUT, por ejemplo 12.345.678-5.";
  else if (!isValidRun(f.run)) e.run = "Ese RUT no es válido. Revisa el dígito verificador (ej.: 12.345.678-5).";
  if (f.email && !EMAIL.test(f.email.trim())) e.email = "Revisa el correo, por ejemplo nombre@correo.cl.";
  if (f.phone && !PHONE.test(f.phone.trim())) e.phone = "Revisa el teléfono, por ejemplo +56 9 1234 5678.";
  if (f.emergencyContactPhone && !PHONE.test(f.emergencyContactPhone.trim())) e.emergencyContactPhone = "Revisa el teléfono de emergencia.";
  if (f.legalGuardianRun.trim() && !isValidRun(f.legalGuardianRun)) e.legalGuardianRun = "Ese RUT no es válido. Revisa el dígito verificador.";
  return e;
}

const orNull = (v: string) => (v.trim() ? v.trim() : null);

/**
 * Agregar o editar los datos de un paciente (panel lateral). Al crear pide lo mínimo;
 * al editar muestra también nacimiento, dirección y contacto de emergencia.
 */
export default function PatientForm({
  open,
  patient,
  onClose,
  onSaved,
}: {
  open: boolean;
  patient: PatientDetail | null;
  onClose: () => void;
  onSaved: (patient: { id: string; firstName: string; lastName: string }, warning?: string | null) => void;
}) {
  const editing = Boolean(patient);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  // null = no se ha preguntado (no se envía nada masivo hasta que acepte).
  // 2.6: consentimiento único (obligatorio marcar Acepta o No acepta al crear) y publicidad aparte, desmarcada.
  const [consent, setConsent] = useState<boolean | null>(null);
  const [marketing, setMarketing] = useState(false);
  const [consentTouched, setConsentTouched] = useState(false);
  const [interests, setInterests] = useState<InterestKey[]>([]);
  const [guardian, setGuardian] = useState(false);
  const alert = useAlert();
  // F-109: el texto vigente se lee aquí mismo (antes abría /consentimiento en otra pestaña).
  const showConsent = async () => {
    const res = await fetch("/api/consent").then((r) => r.json()).catch(() => null);
    const sections = (res?.ok ? res.sections : null) as Array<{ key: string; title: string; body: string }> | null;
    await alert({
      title: "Términos y consentimiento informado",
      tone: sections ? "info" : "error",
      okLabel: "Cerrar",
      message: sections ? (
        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1 text-left">
          {res.version ? <p className="text-xs text-ink-3">Versión {res.version}</p> : null}
          {sections.map((sec) => (
            <section key={sec.key}>
              <h3 className="text-sm font-semibold text-ink">{sec.title}</h3>
              <p className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-ink-2">{sec.body}</p>
            </section>
          ))}
        </div>
      ) : (
        "No se pudo cargar el texto. Prueba de nuevo en un momento."
      ),
    });
  };

  useEffect(() => {
    if (open) {
      setForm(fromPatient(patient));
      setErrors({});
      setApiError(null);
      setTouched(false);
      setConsent(patient ? (patient.consentAcceptedAt ? true : patient.consentOrigin ? false : null) : null);
      setMarketing(patient?.communicationsConsent === true);
      setConsentTouched(false);
      setInterests(readInterests(patient?.interests));
      setGuardian(false);
    }
  }, [open, patient]);

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
    if (touched) setErrors((prev) => ({ ...prev, [k]: undefined }));
  };

  const submit = async (ev?: React.FormEvent) => {
    ev?.preventDefault();
    setTouched(true);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!editing && consent === null) {
      setApiError("Marca si el paciente acepta o no el consentimiento informado. Pregúntale antes de guardar.");
      return;
    }
    setSaving(true);
    setApiError(null);
    const body: Record<string, string | null> = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      secondLastName: orNull(form.secondLastName),
      run: formatRun(form.run),
      phone: orNull(form.phone),
      email: orNull(form.email),
    };
    const payload: Record<string, unknown> = body;
    if (consent !== null && (consentTouched || !editing)) payload.consent = { accepted: consent, marketing: consent && marketing };
    if (editing) {
      Object.assign(body, {
        birthDate: orNull(form.birthDate),
        gender: orNull(form.gender),
        address: orNull(form.address),
        city: orNull(form.city),
        emergencyContactName: orNull(form.emergencyContactName),
        emergencyContactPhone: orNull(form.emergencyContactPhone),
        occupation: orNull(form.occupation),
        healthInsurance: orNull(form.healthInsurance),
        legalGuardianName: orNull(form.legalGuardianName),
        legalGuardianRun: form.legalGuardianRun.trim() ? formatRun(form.legalGuardianRun) : null,
      });
      payload.interests = interests;
    }
    try {
      const res = await fetch(editing ? `/api/patients/${patient!.id}` : "/api/patients", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setApiError(res.status === 409 ? "Ya hay un paciente con ese RUT en la sede. Búscalo en la lista." : json?.error ?? "No se pudo guardar. Prueba de nuevo.");
        return;
      }
      onSaved(json.item, json.notificationWarning ?? null);
    } catch {
      setApiError("No se pudo guardar. Revisa la conexión y prueba de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={editing ? "Editar datos del paciente" : "Agregar paciente"}
      description={editing ? "Los cambios quedan guardados al tiro para toda la sede." : "Con nombre y RUT basta. El resto lo puedes completar después."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void submit()} loading={saving}>{editing ? "Guardar cambios" : "Agregar paciente"}</Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" required error={errors.firstName}>
            <Input value={form.firstName} onChange={set("firstName")} autoComplete="off" autoFocus={!editing} />
          </Field>
          <Field label="Primer apellido" required error={errors.lastName}>
            <Input value={form.lastName} onChange={set("lastName")} autoComplete="off" />
          </Field>
        </div>
        <Field label="Segundo apellido" optional>
          <Input value={form.secondLastName} onChange={set("secondLastName")} autoComplete="off" />
        </Field>
        <Field label="RUT" required hint="Con o sin puntos; el guion y el dígito se revisan solos." error={errors.run}>
          <Input
            value={form.run}
            onChange={set("run")}
            onBlur={() => form.run && isValidRun(form.run) && setForm((f) => ({ ...f, run: formatRun(f.run) }))}
            inputMode="text"
            autoComplete="off"
            placeholder="12.345.678-5"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Teléfono" optional error={errors.phone}>
            <Input value={form.phone} onChange={set("phone")} inputMode="tel" placeholder="+56 9 1234 5678" />
          </Field>
          <Field label="Correo" optional hint="Si lo escribes, le llega la bienvenida." error={errors.email}>
            <Input value={form.email} onChange={set("email")} inputMode="email" type="email" placeholder="nombre@correo.cl" />
          </Field>
        </div>
        {editing ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fecha de nacimiento" optional>
                <DateField value={form.birthDate} onChange={(v) => setForm((prev) => ({ ...prev, birthDate: v }))} />
              </Field>
              <Field label="Sexo asignado al nacer" optional>
                <Select value={form.gender} onChange={(v) => setForm((f) => ({ ...f, gender: v }))} options={GENDERS} ariaLabel="Sexo asignado al nacer" />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Dirección" optional>
                <Input value={form.address} onChange={set("address")} />
              </Field>
              <Field label="Comuna o ciudad" optional>
                <Input value={form.city} onChange={set("city")} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contacto de emergencia" optional>
                <Input value={form.emergencyContactName} onChange={set("emergencyContactName")} />
              </Field>
              <Field label="Teléfono de emergencia" optional error={errors.emergencyContactPhone}>
                <Input value={form.emergencyContactPhone} onChange={set("emergencyContactPhone")} inputMode="tel" />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="A qué se dedica" optional>
                <Input value={form.occupation} onChange={set("occupation")} placeholder="Profesora, estudiante, jubilado…" maxLength={120} />
              </Field>
              <Field label="Previsión de salud" optional>
                <Select value={form.healthInsurance} onChange={(v) => setForm((f) => ({ ...f, healthInsurance: v }))} options={insuranceOptions(form.healthInsurance)} ariaLabel="Previsión de salud" />
              </Field>
            </div>
            {isMinor(form.birthDate) || guardian || form.legalGuardianName ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Quién responde por esta persona" optional hint="Madre, padre, tutor o apoderado.">
                  <Input value={form.legalGuardianName} onChange={set("legalGuardianName")} maxLength={120} autoFocus={guardian} />
                </Field>
                <Field label="Su RUT" optional error={errors.legalGuardianRun}>
                  <Input
                    value={form.legalGuardianRun}
                    onChange={set("legalGuardianRun")}
                    onBlur={() => form.legalGuardianRun && isValidRun(form.legalGuardianRun) && setForm((f) => ({ ...f, legalGuardianRun: formatRun(f.legalGuardianRun) }))}
                    autoComplete="off"
                    placeholder="12.345.678-5"
                  />
                </Field>
              </div>
            ) : (
              <button type="button" onClick={() => setGuardian(true)} className="self-start text-sm font-medium text-accent-strong hover:underline">
                Otra persona responde por ella
              </button>
            )}
            <fieldset>
              <legend className="text-sm font-medium text-ink">Le interesa</legend>
              <p className="mt-0.5 text-xs text-ink-3">Pregúntaselo. Sirve para invitar primero a quien le gustaría ir a un evento.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {INTERESTS.map((i) => {
                  const on = interests.includes(i.key);
                  return (
                    <button key={i.key} type="button" aria-pressed={on} onClick={() => setInterests(on ? interests.filter((k) => k !== i.key) : [...interests, i.key])} className={`h-9 rounded-full border px-3.5 text-sm font-medium ${on ? "border-accent-strong bg-accent-soft text-accent-strong" : "border-line bg-surface text-ink-2 hover:text-ink"}`}>
                      {i.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </>
        ) : null}
        <fieldset className="rounded-xl border border-line px-3.5 py-3">
          <legend className="px-1 text-sm font-medium text-ink">Consentimiento {editing ? "" : <span className="text-danger">*</span>}</legend>
          <p className="text-xs text-ink-3">
            Términos y condiciones y consentimiento informado: uso de datos para la reserva y la atención, avisos por WhatsApp y correo, encuestas y datos clínicos.{" "}
            <button type="button" onClick={() => void showConsent()} className="font-medium text-accent-strong underline underline-offset-2">
              Ver el texto
            </button>
          </p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm text-ink" role="radiogroup" aria-label="¿Acepta el consentimiento?">
            {([
              [true, "Acepta"],
              [false, "No acepta"],
            ] as const).map(([value, label]) => (
              <label key={label} className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="consent-choice"
                  className="h-4 w-4 accent-[rgb(var(--rd-accent-strong))]"
                  checked={consent === value}
                  onChange={() => {
                    setConsent(value);
                    setConsentTouched(true);
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <span className="mt-1 block text-xs text-ink-3">
            {consent === null
              ? "Todavía no se le ha preguntado. Pregúntale y marca lo que diga (Ley 19.628 y Ley 21.719)."
              : consent
                ? "Recibe avisos de sus horas por WhatsApp y correo."
                : "Solo recibirá correos necesarios para su atención (confirmaciones). Nada por WhatsApp ni publicidad."}
          </span>
          <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--rd-accent-strong))]"
              checked={consent === true && marketing}
              disabled={consent !== true}
              onChange={(e) => {
                setMarketing(e.target.checked);
                setConsentTouched(true);
              }}
            />
            <span>
              Publicidad (opcional): acepta recibir novedades y promociones.
              <span className="mt-0.5 block text-xs text-ink-3">Es una finalidad aparte: márcala solo si lo pide expresamente.</span>
            </span>
          </label>
        </fieldset>
        {apiError ? (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {apiError}
          </p>
        ) : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </SidePanel>
  );
}
