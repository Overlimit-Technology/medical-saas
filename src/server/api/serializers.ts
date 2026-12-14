import type { Prisma } from "@prisma/client";

/** F-062 · Lo que la API entrega de cada registro. Nada clínico, sin notas ni campos internos del CRM. */

export const PATIENT_SELECT = {
  id: true,
  run: true,
  firstName: true,
  lastName: true,
  secondLastName: true,
  email: true,
  phone: true,
  birthDate: true,
  gender: true,
  city: true,
  isActive: true,
  communicationsConsent: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PatientSelect;

type PatientRow = Prisma.PatientGetPayload<{ select: typeof PATIENT_SELECT }>;

export const toApiPatient = (p: PatientRow) => ({
  id: p.id,
  run: p.run,
  firstName: p.firstName,
  lastName: p.lastName,
  secondLastName: p.secondLastName,
  email: p.email,
  phone: p.phone,
  birthDate: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : null,
  gender: p.gender,
  city: p.city,
  active: p.isActive,
  communicationsConsent: p.communicationsConsent,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

export const APPOINTMENT_SELECT = {
  id: true,
  patientId: true,
  doctorId: true,
  boxId: true,
  startAt: true,
  endAt: true,
  status: true,
  paymentStatus: true,
  confirmedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AppointmentSelect;

type AppointmentRow = Prisma.AppointmentGetPayload<{ select: typeof APPOINTMENT_SELECT }>;

export const toApiAppointment = (a: AppointmentRow) => ({
  id: a.id,
  patientId: a.patientId,
  professionalId: a.doctorId,
  boxId: a.boxId,
  startAt: a.startAt.toISOString(),
  endAt: a.endAt.toISOString(),
  status: a.status,
  paymentStatus: a.paymentStatus,
  confirmedAt: a.confirmedAt?.toISOString() ?? null,
  cancelledAt: a.cancelledAt?.toISOString() ?? null,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});
