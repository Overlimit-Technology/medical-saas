import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AI_POLICY_PROPAGATION_NOTICE, invalidateClinicAiPolicy } from "@/server/ai/usage";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { getClientAiQuota } from "@/server/super-admin/gestion/aiQuery";
import { recordSuperAdminAction } from "@/server/super-admin/gestion/audit";
import { gestionErrorResponse, readJson, parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const RULE_LABELS = { AVISAR: "Avisar", PAUSAR: "Pausar", COBRAR_EXCESO: "Cobrar exceso" } as const;

const schema = z
  .object({
    quotaOverride: z.number().int().min(0, "La cuota no puede ser negativa.").max(2_000_000_000).nullable().optional(),
    rule: z.enum(["AVISAR", "PAUSAR", "COBRAR_EXCESO"]).nullable().optional(),
    paused: z.boolean().optional(),
    note: z.string().trim().max(500, "La nota admite hasta 500 caracteres.").optional(),
  })
  .strict()
  .refine((v) => v.quotaOverride !== undefined || v.rule !== undefined || v.paused !== undefined, {
    message: "Indica la cuota, la regla o la pausa.",
  });

// "Ajustar/Ampliar cuota", regla propia y "Pausar IA de este cliente". Bloquear la IA exige esta accion explicita.
export async function PATCH(req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(schema, await readJson(req));
  if (!parsed.success) return jsonError(firstIssueMessage(parsed.error), 400);
  const d = parsed.data;
  try {
    const before = await prisma.clinic.findUnique({
      where: { id: context.params.clinicId },
      select: { id: true, name: true, aiTokenQuotaOverride: true, aiQuotaRule: true, aiPaused: true },
    });
    if (!before) return jsonError("Cliente no encontrado.", 404);

    const parts: string[] = [];
    if (d.quotaOverride !== undefined) {
      parts.push(d.quotaOverride === null ? "cuota del plan" : `cuota ${d.quotaOverride.toLocaleString("es-CL")} tokens`);
    }
    if (d.rule !== undefined) parts.push(d.rule === null ? "regla global" : `regla ${RULE_LABELS[d.rule]}`);
    if (d.paused !== undefined) parts.push(d.paused ? "IA pausada" : "IA reanudada");

    await prisma.$transaction(async (tx) => {
      const after = await tx.clinic.update({
        where: { id: before.id },
        data: {
          ...(d.quotaOverride !== undefined ? { aiTokenQuotaOverride: d.quotaOverride } : {}),
          ...(d.rule !== undefined ? { aiQuotaRule: d.rule } : {}),
          ...(d.paused !== undefined ? { aiPaused: d.paused } : {}),
        },
        select: { aiTokenQuotaOverride: true, aiQuotaRule: true, aiPaused: true },
      });
      await recordSuperAdminAction(tx, {
        actor: g.actor,
        clinicId: before.id,
        action: "CLINIC_AI_SETTINGS",
        summary: `IA de ${before.name}: ${parts.join(", ")}.`,
        before: { aiTokenQuotaOverride: before.aiTokenQuotaOverride, aiQuotaRule: before.aiQuotaRule, aiPaused: before.aiPaused },
        after,
        note: d.note ?? null,
      });
    });
    invalidateClinicAiPolicy(before.id);
    return NextResponse.json({ ok: true, ai: await getClientAiQuota(before.id), notice: AI_POLICY_PROPAGATION_NOTICE });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo actualizar la IA del cliente.", "clinics/[id]/ai PATCH");
  }
}
