import { z } from "zod";
import { CALL_OUTCOMES, LIFECYCLE_ORDER } from "@/lib/crm/contacts";

const key = z.string().regex(/^(lead|patient):[A-Za-z0-9_-]{1,64}$/, "Contacto inválido.");
const tag = z.string().trim().min(1).max(40);

export const contactFiltersSchema = z
  .object({
    q: z.string().max(120).optional(),
    kind: z.enum(["", "lead", "patient"]).optional(),
    lifecycle: z.array(z.enum(LIFECYCLE_ORDER as [string, ...string[]])).max(5).optional(),
    tiers: z.array(z.enum(["caliente", "tibia", "fresca", "fria"])).max(4).optional(),
    tags: z.array(tag).max(10).optional(),
    consent: z.enum(["", "yes", "no", "unknown"]).optional(),
    channel: z.string().max(40).optional(),
    idleDays: z.number().int().min(1).max(3650).nullable().optional(),
    createdWithinDays: z.number().int().min(1).max(3650).nullable().optional(),
    duplicates: z.boolean().optional(),
    hasPhone: z.boolean().optional(),
    // Segmentación de pacientes (D-211).
    ageMin: z.number().int().min(0).max(130).nullable().optional(),
    ageMax: z.number().int().min(0).max(130).nullable().optional(),
    sex: z.enum(["", "F", "M", "O"]).optional(),
    city: z.string().max(80).optional(),
    birthdayMonth: z.number().int().min(0).max(12).nullable().optional(),
    minVisits: z.number().int().min(1).max(1000).nullable().optional(),
    minNoShows: z.number().int().min(1).max(1000).nullable().optional(),
    minPaid: z.number().int().min(1).max(1_000_000_000).nullable().optional(),
    upcoming: z.enum(["", "yes", "no"]).optional(),
  })
  .strict();

export const tagsSchema = z.object({
  keys: z.array(key).min(1, "Elige al menos un contacto.").max(500, "Máximo 500 contactos a la vez."),
  add: z.array(tag).max(10).default([]),
  remove: z.array(tag).max(10).default([]),
});

export const consentSchema = z.object({ key, consent: z.boolean().nullable() });
export const channelConsentSchema = z.object({ key, channel: z.enum(["email", "whatsapp", "sms", "llamada"]), granted: z.boolean() });

export const exportSchema = z.object({ count: z.number().int().min(0).max(100000), list: z.string().max(80).default("") });

export const importSchema = z.object({
  rows: z
    .array(
      z.object({
        name: z.string().max(200),
        phone: z.string().max(60).optional(),
        email: z.string().max(200).optional(),
        channel: z.string().max(40).optional(),
        tags: z.array(z.string().max(60)).max(20).optional(),
      }),
    )
    .min(1, "El archivo no trae filas.")
    .max(1000, "Máximo 1.000 filas por importación."),
});

export const callSchema = z.object({
  key,
  outcome: z.enum(CALL_OUTCOMES.map((o) => o.key) as [string, ...string[]]),
  note: z.string().max(500).nullable().optional(),
  callbackDays: z.number().int().min(1).max(60).nullable().optional(),
});

export const listSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre a la lista.").max(60, "El nombre es muy largo (máximo 60 caracteres)."),
  filters: contactFiltersSchema,
});

export const listPatchSchema = z
  .object({ name: listSchema.shape.name.optional(), filters: contactFiltersSchema.optional() })
  .refine((d) => d.name !== undefined || d.filters !== undefined, "No hay nada que cambiar.");
