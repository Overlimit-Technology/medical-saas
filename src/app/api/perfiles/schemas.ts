import { z } from "zod";

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(300).optional().nullable(),
  baseRole: z.enum(["SECRETARY", "DOCTOR"]),
  permissions: z.array(z.string()).max(30),
  actions: z.record(z.string(), z.array(z.string()).max(5)).optional().nullable(),
  homeVariant: z.string().max(30),
  hiddenModules: z.array(z.string()).max(30).optional(),
  template: z.string().max(30).optional().nullable(),
  answers: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const assignSchema = z.object({ userId: z.string().min(1), profileId: z.string().min(1).nullable() });

export const personAccessSchema = z.object({
  userId: z.string().min(1),
  permissions: z.array(z.string()).max(30),
  actions: z.record(z.string(), z.array(z.string()).max(5)).optional().nullable(),
});
