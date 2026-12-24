import type { Prisma } from "@prisma/client";
import { ENCOUNTER_OUTCOME_CODE } from "@/domain/consultations/entities/ConsultationCodes";

/** Atención firmada. Las de antes de guardar la fecha se reconocen porque tienen registros definitivos y ningún borrador. */
export const CLOSED_VISIT = {
  OR: [{ closedAt: { not: null } }, { observations: { some: { status: "FINAL" }, none: { status: "PRELIMINARY" } } }],
} satisfies Prisma.ClinicalVisitWhereInput;

/** Se cerró porque la persona no vino: no tiene documento. */
export const NO_SHOW_VISIT = { observations: { some: { code: ENCOUNTER_OUTCOME_CODE, valueString: "NO_SHOW" } } } satisfies Prisma.ClinicalVisitWhereInput;
