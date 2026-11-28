import { z } from "zod";

/** Lo que manda el formulario de promoción. */
export const promotionInputSchema = z.object({
  title: z.string().trim().min(1, "Escribe el título de la promoción.").max(100),
  description: z.string().max(1000).optional().default(""),
  coverUrl: z.string().max(500).nullable().optional(),
  highlight: z.string().trim().max(40).nullable().optional(),
  validUntil: z.string().max(10).nullable().optional(),
  ctaUrl: z.string().trim().max(500).nullable().optional(),
  campaignId: z.string().max(60).nullable().optional(),
});
