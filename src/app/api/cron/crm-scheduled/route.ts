import { MassSendService } from "@/server/mass/MassSendService";
import { NextResponse } from "next/server";
import { decryptField } from "@/server/security/fieldCrypto";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import { isCrmDemoMode } from "@/server/chat-meta/crmMode";
import { assertCronAuth } from "@/server/cron/cronAuth";
import { runJob } from "@/server/cron/JobRunner";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;
  if (!process.env.CLINICAL_DATA_KEY) return NextResponse.json({ ok: false }, { status: 503 });
  if (isCrmDemoMode()) return NextResponse.json({ ok: false }, { status: 409 });

  const run = await runJob("crm-scheduled", processScheduled, { lockMs: 5 * 60_000 });
  if (run.status === "FAILED") return NextResponse.json({ ok: false, runId: run.runId }, { status: 500 });
  if (run.status === "SKIPPED") return NextResponse.json({ ok: true, skipped: true, runId: run.runId });
  return NextResponse.json({ ok: true, sent: run.result.processed, failed: run.result.failed ?? 0, runId: run.runId });
}

/** Mensajes programados de la bandeja y lotes de envío masivo que ya tocan. */
async function processScheduled() {
  const now = new Date();
  // Un proceso cortado puede haber alcanzado a enviar. Nunca se vuelve a enviar automáticamente.
  await prisma.crmScheduledMessage.updateMany({
    where: { status: "SENDING", updatedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "UNKNOWN", text: "" },
  });
  const earliest = new Date(now.getTime() - 30 * 60_000);
  await prisma.crmScheduledMessage.updateMany({
    where: { status: "PENDING", sendAt: { lt: earliest } },
    data: { status: "FAILED", text: "" },
  });
  const due = await prisma.crmScheduledMessage.findMany({
    where: { status: "PENDING", sendAt: { gte: earliest, lte: now } },
    orderBy: { sendAt: "asc" },
    take: 15,
  });
  let sent = 0;
  let failed = 0;
  for (const job of due) {
    const claim = await prisma.crmScheduledMessage.updateMany({
      where: { id: job.id, status: "PENDING" },
      data: { status: "SENDING" },
    });
    if (!claim.count) continue;
    let delivered = false;
    try {
      const member = await prisma.clinicMembership.findFirst({
        where: { userId: job.userId, clinicId: job.clinicId, status: "ACTIVE", clinic: { isActive: true }, user: { status: "ACTIVE" } },
        select: { user: { select: { role: true, permissions: true, isSuperAdmin: true } } },
      });
      if (!member || !hasPermission(member.user.role, member.user.permissions, "CHAT_META", member.user.isSuperAdmin)) {
        throw new Error("Permiso revocado");
      }
      const text = decryptField(job.text);
      if (!text) throw new Error("Contenido no disponible");
      const message = await MetaChatService.sendMessage({
        clinicId: job.clinicId,
        userId: job.userId,
        conversationId: job.conversationId,
        text,
        clientMessageId: `scheduled-${job.id}`,
      });
      delivered = message.status === "SENT" || message.status === "DELIVERED" || message.status === "READ";
    } catch {
      // La bandeja aplica las ventanas del canal también al ejecutar un envío programado.
    }
    await prisma.crmScheduledMessage.update({
      where: { id: job.id },
      data: { status: delivered ? "SENT" : "FAILED", text: "" },
    });
    if (delivered) sent += 1;
    else failed += 1;
  }
  const origin = configuredAppOrigin();
  if (origin) {
    const batches = await prisma.massSend.findMany({
      where: { status: "SENDING", scheduledAt: { lte: now } },
      select: {
        id: true, clinicId: true, createdById: true,
        clinic: { select: { isActive: true, settings: { select: { massMessagingEnabled: true } } } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 3,
    });
    for (const batch of batches) {
      const member = await prisma.clinicMembership.findFirst({
        where: { clinicId: batch.clinicId, userId: batch.createdById, status: "ACTIVE", user: { status: "ACTIVE" } },
        select: { user: { select: { role: true, isSuperAdmin: true, permissions: true, actions: true } } },
      });
      if (!batch.clinic.isActive || !batch.clinic.settings?.massMessagingEnabled || member?.user.role !== "ADMIN") {
        await prisma.massSend.updateMany({ where: { id: batch.id, status: "SENDING" }, data: { status: "CANCELLED", finishedAt: now } });
        continue;
      }
      await MassSendService.processBatch({ ...member.user, clinicId: batch.clinicId, userId: batch.createdById }, batch.id, origin)
        .catch(() => console.error("[crm] No se pudo procesar un lote de correo programado."));
    }
  }
  return { processed: sent, failed };
}
