import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AI_POLICY_PROPAGATION_NOTICE, getPlatformAiSettings, invalidatePlatformAiSettings } from "@/server/ai/usage";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { settingsToDto } from "@/server/super-admin/gestion/aiQuery";
import { recordSuperAdminAction } from "@/server/super-admin/gestion/audit";
import { gestionErrorResponse, readJson, parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const price = z.number().min(0, "El precio no puede ser negativo.").max(10_000, "El precio es demasiado alto.").nullable().optional();

const schema = z
  .object({
    inputUsdPerMillion: price,
    outputUsdPerMillion: price,
    defaultRule: z.enum(["AVISAR", "PAUSAR", "COBRAR_EXCESO"]).optional(),
    warnThresholdPct: z.number().int().min(50, "El aviso debe estar entre 50 % y 99 %.").max(99, "El aviso debe estar entre 50 % y 99 %.").optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "No hay cambios." });

// Configuracion global de la IA: precios por millon de tokens (sin valores inventados) y regla por defecto (AVISAR).
export async function GET() {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    return NextResponse.json({ ok: true, ...settingsToDto(await getPlatformAiSettings({ fresh: true })) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar la configuracion de IA.", "ai-usage/settings GET");
  }
}

export async function PATCH(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = parseEs(schema, await readJson(req));
  if (!parsed.success) return jsonError(firstIssueMessage(parsed.error), 400);
  const d = parsed.data;
  try {
    const before = settingsToDto(await getPlatformAiSettings({ fresh: true }));
    const dec = (v: number | null) => (v === null ? null : new Prisma.Decimal(v));
    const data = {
      ...(d.inputUsdPerMillion !== undefined ? { aiInputUsdPerMillion: dec(d.inputUsdPerMillion) } : {}),
      ...(d.outputUsdPerMillion !== undefined ? { aiOutputUsdPerMillion: dec(d.outputUsdPerMillion) } : {}),
      ...(d.defaultRule !== undefined ? { aiDefaultQuotaRule: d.defaultRule } : {}),
      ...(d.warnThresholdPct !== undefined ? { aiWarnThresholdPct: d.warnThresholdPct } : {}),
      updatedByEmail: g.actor.email,
    };
    await prisma.$transaction(async (tx) => {
      await tx.platformSettings.upsert({ where: { id: "default" }, update: data, create: { id: "default", ...data } });
      await recordSuperAdminAction(tx, {
        actor: g.actor,
        clinicId: null,
        action: "AI_SETTINGS_UPDATE",
        summary: "Se actualizó la configuración global de IA.",
        before,
        after: d,
      });
    });
    invalidatePlatformAiSettings();
    return NextResponse.json({ ok: true, ...settingsToDto(await getPlatformAiSettings({ fresh: true })), notice: AI_POLICY_PROPAGATION_NOTICE });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo guardar la configuracion de IA.", "ai-usage/settings PATCH");
  }
}
