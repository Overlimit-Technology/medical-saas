import { prisma } from "@/lib/prisma";
import { chileLocalToDate } from "@/lib/chileTime";
import { hasPermission } from "@/lib/permissions";
import type { SessionContext } from "@/server/auth/requireSession";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { inboxStoreKind } from "./chatStore";
import type { DemoPatientProfile } from "./inboxTypes";
import { MetaChatService } from "./MetaChatService";
import { InboxError } from "./transport";

// Ficha lateral de la bandeja: paciente vinculado, sus citas, "Agendar cita" y busqueda para vincular.
// En modo prototipo todo sale de los pacientes ficticios del almacen de ejemplo; en modo real, de Postgres
// (siempre filtrado por la sede de la sesion).

export type ContactCard = {
  linked: boolean;
  patient: { id: string; fullName: string; email: string | null; phone: string | null; age: string | null; insurance: string | null } | null;
  appointments: Array<{ id: string; startAt: string; specialty: string; professional: string; status: string }>;
  recordUrl: string | null;
  canBook: boolean;
  canSearchPatients: boolean;
  demo: boolean;
};

const APPOINTMENT_STATUS: Record<string, string> = {
  SCHEDULED: "Agendada",
  CONFIRMED: "Confirmada",
  COMPLETED: "Atendida",
  CANCELLED: "Cancelada",
  NO_SHOW: "No asistió",
};

function ageFrom(birthDate: Date | null) {
  if (!birthDate) return null;
  const now = new Date();
  let age = now.getFullYear() - birthDate.getFullYear();
  const beforeBirthday = now.getMonth() < birthDate.getMonth() || (now.getMonth() === birthDate.getMonth() && now.getDate() < birthDate.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 && age < 130 ? `${age} años` : null;
}

function can(session: SessionContext, permission: "AGENDA" | "PATIENTS") {
  return hasPermission(session.role, session.permissions, permission, session.isSuperAdmin);
}

async function demoPatientList() {
  const { demoPatients } = await import("./demo/demoSeed");
  return demoPatients(new Date());
}

export async function getContactCard(session: SessionContext, conversationId: string): Promise<ContactCard> {
  const { conversation, demoProfile, store } = await MetaChatService.getConversation(session.clinicId, session.userId, conversationId);
  if (store === "demo") {
    const profile = demoProfile;
    return {
      linked: Boolean(conversation.patientId && profile),
      patient: profile && conversation.patientId
        ? { id: conversation.patientId, fullName: profile.fullName, email: profile.email, phone: conversation.contact.phone, age: profile.age, insurance: profile.insurance }
        : null,
      appointments: (profile?.appointments ?? [])
        .map((item, index) => ({ id: `demo-${index}`, startAt: item.startAt, specialty: item.specialty, professional: item.professional, status: item.status }))
        .sort((a, b) => b.startAt.localeCompare(a.startAt)),
      recordUrl: null,
      canBook: true,
      canSearchPatients: true,
      demo: true,
    };
  }

  const base = { canBook: can(session, "AGENDA"), canSearchPatients: can(session, "PATIENTS"), demo: false };
  if (!conversation.patientId) return { linked: false, patient: null, appointments: [], recordUrl: null, ...base };

  const patient = await prisma.patient.findFirst({
    where: { id: conversation.patientId, clinicId: session.clinicId },
    select: { id: true, firstName: true, lastName: true, secondLastName: true, email: true, phone: true, birthDate: true },
  });
  if (!patient) return { linked: false, patient: null, appointments: [], recordUrl: null, ...base };

  const appointments = can(session, "AGENDA")
    ? await prisma.appointment.findMany({
        where: { clinicId: session.clinicId, patientId: patient.id },
        orderBy: { startAt: "desc" },
        take: 5,
        select: {
          id: true,
          startAt: true,
          status: true,
          doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } }, doctorProfile: { select: { specialty: true } } } },
        },
      })
    : [];

  return {
    linked: true,
    patient: {
      id: patient.id,
      fullName: [patient.firstName, patient.lastName, patient.secondLastName].filter(Boolean).join(" "),
      email: patient.email,
      phone: patient.phone,
      age: ageFrom(patient.birthDate),
      insurance: null,
    },
    appointments: appointments.map((item) => ({
      id: item.id,
      startAt: item.startAt.toISOString(),
      specialty: item.doctor.doctorProfile?.specialty ?? "Consulta",
      professional: `${item.doctor.profile?.firstName ?? ""} ${item.doctor.profile?.lastName ?? ""}`.trim() || item.doctor.email,
      status: APPOINTMENT_STATUS[item.status] ?? item.status,
    })),
    recordUrl: can(session, "PATIENTS") ? `/patients/${patient.id}` : null,
    ...base,
  };
}

export type PatientHit = { id: string; fullName: string; detail: string };

export async function searchPatients(session: SessionContext, query: string): Promise<PatientHit[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 60);
  if (inboxStoreKind() === "demo") {
    const folded = q.toLowerCase();
    return (await demoPatientList())
      .filter((item) => !folded || item.fullName.toLowerCase().includes(folded))
      .slice(0, 8)
      .map((item) => ({ id: item.id, fullName: item.fullName, detail: `${item.age} · ${item.insurance} (ficticio)` }));
  }
  if (!can(session, "PATIENTS")) throw new InboxError("No tienes permiso para buscar pacientes.", 403, "FORBIDDEN");
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, "");
  const rows = await prisma.patient.findMany({
    where: {
      clinicId: session.clinicId,
      isActive: true,
      OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 4 ? [{ runNormalized: { contains: digits } }, { phone: { contains: digits } }] : []),
      ],
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 8,
    select: { id: true, firstName: true, lastName: true, run: true },
  });
  return rows.map((row) => ({ id: row.id, fullName: `${row.firstName} ${row.lastName}`.trim(), detail: `RUN ${row.run}` }));
}

export async function linkPatient(session: SessionContext, conversationId: string, patientId: string | null) {
  if (inboxStoreKind() === "demo") {
    let demoProfile: DemoPatientProfile | null = null;
    if (patientId) {
      const found = (await demoPatientList()).find((item) => item.id === patientId);
      if (!found) throw new InboxError("Paciente no encontrado.", 404, "NOT_FOUND");
      demoProfile = { fullName: found.fullName, email: found.email, age: found.age, insurance: found.insurance, appointments: found.appointments };
    }
    return MetaChatService.updateConversation({ clinicId: session.clinicId, userId: session.userId, conversationId, patient: { id: patientId, demoProfile } });
  }
  if (patientId) {
    if (!can(session, "PATIENTS")) throw new InboxError("No tienes permiso para vincular pacientes.", 403, "FORBIDDEN");
    const exists = await prisma.patient.findFirst({ where: { id: patientId, clinicId: session.clinicId }, select: { id: true } });
    if (!exists) throw new InboxError("Paciente no encontrado en esta sede.", 404, "NOT_FOUND");
  }
  return MetaChatService.updateConversation({ clinicId: session.clinicId, userId: session.userId, conversationId, patient: { id: patientId } });
}

export type BookingOptions = {
  professionals: Array<{ id: string; label: string }>;
  boxes: Array<{ id: string; label: string }>;
  durations: number[];
  demo: boolean;
};

const DEMO_PROFESSIONALS = [
  { id: "demo_prof_1", label: "Dr. Tomás Fuentes · Traumatología" },
  { id: "demo_prof_2", label: "Dra. Valentina Soto · Dermatología" },
  { id: "demo_prof_3", label: "Felipe Araya · Kinesiología" },
  { id: "demo_prof_4", label: "Dra. Paula Contreras · Medicina general" },
];

export async function getBookingOptions(session: SessionContext): Promise<BookingOptions> {
  if (inboxStoreKind() === "demo") {
    return { professionals: DEMO_PROFESSIONALS, boxes: [{ id: "demo_box_1", label: "Box 1" }], durations: [30, 45, 60], demo: true };
  }
  if (!can(session, "AGENDA")) throw new InboxError("No tienes permiso para agendar.", 403, "FORBIDDEN");
  const [doctors, boxes] = await Promise.all([
    prisma.user.findMany({
      where: { role: "DOCTOR", status: "ACTIVE", clinicMemberships: { some: { clinicId: session.clinicId, status: "ACTIVE" } } },
      select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } }, doctorProfile: { select: { specialty: true } } },
      take: 100,
    }),
    prisma.box.findMany({ where: { clinicId: session.clinicId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    professionals: doctors
      .map((doctor) => {
        const name = `${doctor.profile?.firstName ?? ""} ${doctor.profile?.lastName ?? ""}`.trim() || doctor.email;
        return { id: doctor.id, label: doctor.doctorProfile?.specialty ? `${name} · ${doctor.doctorProfile.specialty}` : name };
      })
      .sort((a, b) => a.label.localeCompare(b.label, "es")),
    boxes: boxes.map((box) => ({ id: box.id, label: box.name })),
    durations: [30, 45, 60],
    demo: false,
  };
}

export async function bookAppointment(
  session: SessionContext,
  conversationId: string,
  input: { professionalId: string; boxId: string | null; date: string; time: string; durationMin: number }
) {
  const startAt = chileLocalToDate(input.date, input.time);
  if (Number.isNaN(startAt.getTime())) throw new InboxError("Fecha u hora no válida.", 400, "INVALID_DATE");
  if (startAt.getTime() < Date.now() - 5 * 60_000) throw new InboxError("La hora elegida ya pasó.", 400, "PAST_DATE");
  const endAt = new Date(startAt.getTime() + input.durationMin * 60_000);
  const label = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(startAt);

  if (inboxStoreKind() === "demo") {
    const professional = DEMO_PROFESSIONALS.find((item) => item.id === input.professionalId);
    if (!professional) throw new InboxError("Profesional no encontrado.", 400, "INVALID_PROFESSIONAL");
    const { conversation, demoProfile } = await MetaChatService.getConversation(session.clinicId, session.userId, conversationId);
    if (!conversation.patientId || !demoProfile) throw new InboxError("Vincula el contacto a un paciente antes de agendar.", 409, "NOT_LINKED");
    const [name, specialty] = professional.label.split(" · ");
    const updated: DemoPatientProfile = {
      ...demoProfile,
      appointments: [{ startAt: startAt.toISOString(), specialty, professional: name, status: "Agendada" }, ...demoProfile.appointments],
    };
    await MetaChatService.updateConversation({
      clinicId: session.clinicId,
      userId: session.userId,
      conversationId,
      patient: { id: conversation.patientId, demoProfile: updated },
    });
    await MetaChatService.addSystemNote(session.clinicId, session.userId, conversationId, `Cita agendada: ${specialty} con ${name}, ${label}`);
    return { label };
  }

  if (!can(session, "AGENDA")) throw new InboxError("No tienes permiso para agendar.", 403, "FORBIDDEN");
  const { conversation } = await MetaChatService.getConversation(session.clinicId, session.userId, conversationId);
  if (!conversation.patientId) throw new InboxError("Vincula el contacto a un paciente antes de agendar.", 409, "NOT_LINKED");
  if (!input.boxId) throw new InboxError("Elige un box.", 400, "INVALID_BOX");
  try {
    await AppointmentsService.create({
      clinicId: session.clinicId,
      patientId: conversation.patientId,
      doctorId: input.professionalId,
      boxId: input.boxId,
      startAt,
      endAt,
      createdBy: session.userId,
      notes: "Agendada desde la bandeja de mensajes",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo agendar.";
    throw new InboxError(/conflict/i.test(message) ? "Ese horario ya está ocupado para el profesional o el box." : message, 409, "BOOKING_FAILED");
  }
  await MetaChatService.addSystemNote(session.clinicId, session.userId, conversationId, `Cita agendada: ${label}`);
  return { label };
}
