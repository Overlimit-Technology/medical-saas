import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { assertClinicWritable, requireClinicSession, requireRole } from "@/server/auth/requireSession";
import MessagingInbox from "@/presentation/messaging/MessagingInbox";
import ReplyTargetMenu from "@/presentation/messaging/ConversationSettings";

export const metadata: Metadata = { title: "Conversaciones · CRM · Zensya" };

async function saveTarget(value: number) {
  "use server";
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  await assertClinicWritable(session.clinicId);
  if (!Number.isInteger(value) || value < 5 || value > 1440) throw new Error("Plazo inválido.");
  await prisma.clinicSettings.upsert({
    where: { clinicId: session.clinicId },
    create: { clinicId: session.clinicId, crmReplyTargetMinutes: value },
    update: { crmReplyTargetMinutes: value },
  });
}

export default async function ConversacionesPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "CHAT_META", session.isSuperAdmin)) redirect("/sin-acceso");
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId: session.clinicId },
    select: { crmReplyTargetMinutes: true },
  });
  const minutes = settings?.crmReplyTargetMinutes ?? 60;
  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[560px] flex-col">
      <div className="min-h-0 flex-1">
        <MessagingInbox replyTargetMinutes={minutes} headerTools={session.role === "ADMIN" ? <ReplyTargetMenu minutes={minutes} saveAction={saveTarget} /> : undefined} />
      </div>
    </div>
  );
}
