import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
const time = z.string().regex(/^\d{2}:\d{2}$/, "Hora inválida.");
const taskType = z.enum(["CALL", "MESSAGE", "CHARGE", "CONFIRM", "RECORD", "SIGNATURE", "APPROVAL", "FOLLOW_UP", "OTHER"]);
const role = z.enum(["ADMIN", "SECRETARY", "DOCTOR"]);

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
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).optional(),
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
