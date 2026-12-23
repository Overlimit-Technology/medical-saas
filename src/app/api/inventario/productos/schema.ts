import { z } from "zod";

export const productSchema = z.object({
  name: z.string().max(200),
  sku: z.string().max(80).nullable().optional(),
  category: z.string().max(80).nullable().optional(),
  unit: z.string().max(20).optional(),
  minStock: z.number().int().optional(),
  tracking: z.enum(["DAILY", "CONTROLLED"]).optional(),
  supplierId: z.string().max(60).nullable().optional(),
});
