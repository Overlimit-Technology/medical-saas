import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isReplyOverdue } from "@/domain/messaging/inboxRules";
import type { InboxConversation } from "@/domain/messaging/entities";
import type { SessionContext } from "@/server/auth/requireSession";

export async function refreshReplyAlerts(session: SessionContext, conversations: InboxConversation[]) {
  const assigned = conversations.filter((item) => item.assignedToUserId === session.userId && item.waitingReply);
  if (!assigned.length) return;
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId: session.clinicId },
    select: { crmReplyTargetMinutes: true },
  });
  const now = Date.now();
  const overdue = assigned.filter((item) => isReplyOverdue(item, settings?.crmReplyTargetMinutes ?? 60, now));
  const notices = overdue.map((item) => ({
    item,
    id: "crm-reply-" + createHash("sha256").update(JSON.stringify([
      session.clinicId, session.userId, item.id, item.lastInboundAt,
    ])).digest("hex"),
  }));
  if (!notices.length) return;
  const existing = await prisma.internalAlert.findMany({
    where: { id: { in: notices.map(({ id }) => id) }, clinicId: session.clinicId },
    select: { id: true },
  });
  const seen = new Set(existing.map(({ id }) => id));
  for (const { item, id } of notices.filter((notice) => !seen.has(notice.id)).slice(0, 5)) {
    await prisma.internalAlert.upsert({
      where: { id },
      update: {},
      create: {
        id,
        clinicId: session.clinicId,
        createdById: session.userId,
        title: "Alguien sigue esperando tu respuesta",
        message: "Una conversación a tu nombre lleva más tiempo sin respuesta que el que definió la clínica.",
        referenceType: "CRM_REPLY",
        referenceId: item.id,
        recipients: { create: { userId: session.userId, deliveryStatus: "SKIPPED" } },
      },
    });
  }
}
