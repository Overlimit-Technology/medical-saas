import type { EventFrequency } from "@/lib/events/recurrence";

/** Un evento tal como lo devuelve /api/events (ver EventsService.serialize). */
export type EventItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverUrl: string | null;
  location: "CLINIC" | "OTHER";
  boxId: string | null;
  boxName: string | null;
  locationText: string | null;
  locationLabel: string;
  startAt: string;
  endAt: string;
  frequency: EventFrequency;
  frequencyLabel: string;
  hostId: string | null;
  hostName: string | null;
  createdById: string;
  createdByName: string;
  capacity: number | null;
  status: "SCHEDULED" | "CANCELLED";
  next: { startAt: string; endAt: string } | null;
  live: boolean;
  taken: number;
  waitlist: number;
  can: { manage: boolean; registrations: boolean };
};

export type EventOptions = {
  boxes: { id: string; name: string }[];
  hosts: { id: string; name: string; role: string }[];
};

export type RegistrationStatus = "REGISTERED" | "WAITLIST" | "CANCELLED" | "ATTENDED" | "NO_SHOW";

export type Registration = {
  id: string;
  occurrenceAt: string;
  status: RegistrationStatus;
  firstName: string;
  lastName: string;
  run: string;
  email: string | null;
  phone: string | null;
  patientId: string | null;
  leadId: string | null;
  source: string | null;
  createdAt: string;
};

export const eventUrl = (slug: string) => (typeof window === "undefined" ? `/e/${slug}` : `${window.location.origin}/e/${slug}`);
