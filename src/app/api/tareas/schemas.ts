import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
const time = z.string().regex(/^\d{2}:\d{2}$/, "Hora inválida.");
const taskType = z.enum(["CALL", "MESSAGE", "CHARGE", "CONFIRM", "RECORD", "SIGNATURE", "APPROVAL", "FOLLOW_UP", "OTHER"]);
const role = z.enum(["ADMIN", "SECRETARY", "DOCTOR"]);
const priority = z.enum(["LOW", "NORMAL", "HIGH"]);
// CRM fase 1 (Seguimiento)
const recurrence = z.enum(["DAILY", "WEEKDAYS", "WEEKLY", "MONTHLY"]);
const tags = z.array(z.string().trim().min(1).max(40)).max(10);
const ids = z.array(z.string().min(1)).max(20);
const minutes = z.number().int().min(1).max(10080);

export const createTaskSchema = z.object({
  text: z.string().trim().max(300).optional().nullable(),
  title: z.string().trim().max(200).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  type: taskType.optional().nullable(),
  dueDate: date.optional().nullable(),
  dueTime: time.optional().nullable(),
  assignedToUserId: z.string().min(1).optional().nullable(),
  assignedRole: role.optional().nullable(),
  patientId: z.string().min(1).optional().nullable(),
  appointmentId: z.string().min(1).optional().nullable(),
  leadId: z.string().min(1).optional().nullable(),
  priority: priority.optional().nullable(),
  tags: tags.optional().nullable(),
  estimatedMinutes: minutes.optional().nullable(),
  recurrence: recurrence.optional().nullable(),
  collaboratorIds: ids.optional().nullable(),
  dependsOnId: z.string().min(1).optional().nullable(),
  subtasks: z.array(z.string().trim().min(1).max(200)).max(30).optional().nullable(),
});

export const updateTaskSchema = z.object({
  title: z.string().max(200).optional(),
  notes: z.string().max(2000).optional().nullable(),
  type: taskType.optional(),
  dueDate: date.optional().nullable(),
  dueTime: time.optional().nullable(),
  assignedToUserId: z.string().min(1).optional().nullable(),
  assignedRole: role.optional().nullable(),
  status: z.enum(["OPEN", "DONE"]).optional(),
  priority: priority.optional(),
  tags: tags.optional(),
  estimatedMinutes: minutes.optional().nullable(),
  recurrence: recurrence.optional().nullable(),
  collaboratorIds: ids.optional(),
  dependsOnId: z.string().min(1).optional().nullable(),
  reviewRequested: z.boolean().optional(),
});

export const subtaskSchema = z.object({ label: z.string().trim().min(1, "Escribe la subtarea.").max(200) });
export const subtaskPatchSchema = z.object({ label: z.string().max(200).optional(), done: z.boolean().optional() });
export const commentSchema = z.object({ body: z.string().trim().min(1, "Escribe el comentario.").max(2000), mentions: ids.default([]) });
export const timerSchema = z.object({ action: z.enum(["start", "stop"]) });
export const templateSchema = z.object({
  name: z.string().trim().min(1, "Ponle un nombre a la plantilla.").max(80),
  description: z.string().max(300).optional(),
  items: z
    .array(z.object({ title: z.string().trim().min(1).max(200), type: taskType, offsetDays: z.number().int().min(0).max(365), priority: priority.default("NORMAL") }))
    .min(1, "Agrega al menos una tarea.")
    .max(20),
});
export const applyTemplateSchema = z.object({
  startDate: date,
  assignedToUserId: z.string().min(1).optional().nullable(),
  patientId: z.string().min(1).optional().nullable(),
  leadId: z.string().min(1).optional().nullable(),
});

export const createBatchSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(150),
  message: z.string().trim().min(1).max(5000),
  patientIds: z.array(z.string().min(1)).min(1).max(500),
  dueDate: date.optional().nullable(),
});

export const sendBatchSchema = z.object({ itemId: z.string().min(1).optional().nullable() });

export const setRuleSchema = z.object({ ruleKey: z.string().min(1), enabled: z.boolean() });
