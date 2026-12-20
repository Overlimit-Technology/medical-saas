import { prisma } from "@/lib/prisma";
import { WHATSAPP_EXTRA_MESSAGE_CLP } from "@/lib/plans/catalog";
import { formatCLPNet } from "@/lib/format/clp";
import { crossedThresholds, includedMessages, overageCount, quotaDecision, quotaPeriod, usageLabel } from "@/lib/messaging/whatsappQuota";
import { loadSubscription } from "@/server/plans/EntitlementsService";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";

/** 2.4 · Contador de WhatsApp por sede y mes. Reemplazable en pruebas (setWhatsAppQuotaForTests). */
export type QuotaStatus = { period: string; sent: number; included: number; overage: number; overageEnabled: boolean; allowed: boolean };

export type QuotaImpl = {
  status(clinicId: string, now?: Date): Promise<QuotaStatus>;
  /** Registra un mensaje enviado (despues de que Meta lo acepta). */
  record(clinicId: string, now?: Date): Promise<QuotaStatus>;
};

async function facts(clinicId: string, now: Date) {
  const period = quotaPeriod(now);
  const [sub, settings, row] = await Promise.all([
    loadSubscription(clinicId).catch(() => null),
    prisma.clinicSettings.findUnique({ where: { clinicId }, select: { whatsappOverageEnabled: true } }),
    prisma.whatsAppUsage.findUnique({ where: { clinicId_period: { clinicId, period } } }),
  ]);
  return { period, included: includedMessages(sub?.planKey ?? null), overageEnabled: settings?.whatsappOverageEnabled ?? true, sent: row?.sent ?? 0 };
}

const toStatus = (f: { period: string; sent: number; included: number; overageEnabled: boolean }): QuotaStatus => ({
  period: f.period,
  sent: f.sent,
  included: f.included,
  overage: overageCount(f.sent, f.included),
  overageEnabled: f.overageEnabled,
  allowed: quotaDecision(f).allowed,
});

async function alert(clinicId: string, period: string, threshold: 80 | 100, sent: number, included: number, overageEnabled: boolean) {
  const column = threshold === 80 ? "alert80At" : "alert100At";
  // Una sola vez por mes y umbral, aunque haya envios en paralelo.
  const claimed = await prisma.whatsAppUsage.updateMany({ where: { clinicId, period, [column]: null }, data: { [column]: new Date() } });
  if (!claimed.count) return;
  const label = usageLabel(sent, included);
  const message =
    threshold === 80
      ? `Llevas ${label} (80 % del cupo de tu plan).`
      : overageEnabled
        ? `Llegaste al cupo de WhatsApp de tu plan (${label}). Los mensajes siguen saliendo y cada mensaje extra suma ${formatCLPNet(WHATSAPP_EXTRA_MESSAGE_CLP)} a tu próxima cuota.`
        : `Llegaste al cupo de WhatsApp de tu plan (${label}). Los avisos automáticos saldrán solo por correo y la bandeja no enviará WhatsApp hasta el próximo mes o hasta que actives el cobro por mensaje extra.`;
  await notifyClinicAdmins({
    clinicId,
    title: threshold === 80 ? "WhatsApp: 80 % del cupo del mes" : "WhatsApp: cupo del mes completo",
    message,
    dedupeKey: `whatsapp-quota:${period}:${threshold}`,
    href: "/configuracion/plan",
    email: true,
  });
}

const realImpl: QuotaImpl = {
  async status(clinicId, now = new Date()) {
    return toStatus(await facts(clinicId, now));
  },
  async record(clinicId, now = new Date()) {
    const f = await facts(clinicId, now);
    const row = await prisma.whatsAppUsage.upsert({
      where: { clinicId_period: { clinicId, period: f.period } },
      create: { clinicId, period: f.period, sent: 1, included: f.included },
      update: { sent: { increment: 1 }, included: f.included },
    });
    for (const threshold of crossedThresholds(row.sent - 1, row.sent, f.included)) {
      await alert(clinicId, f.period, threshold, row.sent, f.included, f.overageEnabled).catch((error) =>
        console.error("[whatsapp-quota] aviso", error instanceof Error ? error.message : error)
      );
    }
    return toStatus({ ...f, sent: row.sent });
  },
};

let impl: QuotaImpl = realImpl;
/** Solo pruebas. */
export function setWhatsAppQuotaForTests(next: QuotaImpl | null) {
  impl = next ?? realImpl;
}

export const WhatsAppQuota = {
  status: (clinicId: string, now?: Date) => impl.status(clinicId, now),
  /** Nunca rompe un envio ya hecho: si no se pudo contar, queda en el log. */
  async record(clinicId: string, now?: Date) {
    try {
      return await impl.record(clinicId, now);
    } catch (error) {
      console.error("[whatsapp-quota] no se pudo contar el mensaje", error instanceof Error ? error.message : error);
      return null;
    }
  },
};

/** Contador en memoria para pruebas (mismas reglas que el real). */
export function memoryQuota(input: { included: number; overageEnabled: boolean }) {
  const sent = new Map<string, number>();
  const alerts: Array<{ clinicId: string; period: string; threshold: 80 | 100 }> = [];
  const state = { ...input };
  const statusOf = (clinicId: string, now: Date) => {
    const period = quotaPeriod(now);
    return toStatus({ period, sent: sent.get(`${clinicId}:${period}`) ?? 0, included: state.included, overageEnabled: state.overageEnabled });
  };
  const memory: QuotaImpl & { alerts: typeof alerts; state: typeof state } = {
    alerts,
    state,
    async status(clinicId, now = new Date()) {
      return statusOf(clinicId, now);
    },
    async record(clinicId, now = new Date()) {
      const period = quotaPeriod(now);
      const key = `${clinicId}:${period}`;
      const before = sent.get(key) ?? 0;
      sent.set(key, before + 1);
      for (const threshold of crossedThresholds(before, before + 1, state.included)) alerts.push({ clinicId, period, threshold });
      return statusOf(clinicId, now);
    },
  };
  return memory;
}
