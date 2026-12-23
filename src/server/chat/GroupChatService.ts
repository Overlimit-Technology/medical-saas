import { prisma } from "@/lib/prisma";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { attachmentLine, isAudioTooBig } from "@/lib/chat/audio";
import { canManageGroup, cleanGroupName, GROUP_MAX_MEMBERS, isAllowedAttachmentUrl, memberDiff, mentionedIds, systemLine } from "@/lib/chat/groups";

/**
 * F-032 · Grupos del chat del equipo. Solo ven un grupo sus integrantes; el texto se guarda cifrado.
 * Los avisos de sistema (creó, agregó, salió, cambió el nombre) quedan como mensajes «system».
 */

export class GroupChatError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Actor = { clinicId: string; userId: string; role: string };

const CHAT_ROLES = ["ADMIN", "DOCTOR", "SECRETARY"] as const;

async function names(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
  return new Map(rows.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
}

/** Solo personas activas de la sede con acceso al chat. */
async function validMembers(clinicId: string, ids: string[]) {
  const unique = Array.from(new Set(ids));
  const rows = await prisma.user.findMany({
    where: { id: { in: unique }, status: "ACTIVE", role: { in: [...CHAT_ROLES] }, clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
    select: { id: true },
  });
  if (rows.length !== unique.length) throw new GroupChatError(400, "Alguna de las personas elegidas ya no está activa en la sede.");
  return unique;
}

async function loadGroup(actor: Actor, groupId: string) {
  const g = await prisma.teamChatGroup.findFirst({
    where: { id: groupId, clinicId: actor.clinicId, archivedAt: null },
    select: { id: true, name: true, createdById: true, members: { select: { userId: true, lastReadAt: true } } },
  });
  const me = g?.members.find((m) => m.userId === actor.userId);
  if (!g || !me) throw new GroupChatError(404, "No encontramos ese grupo o ya no estás en él.");
  return { ...g, me, canManage: canManageGroup({ isMember: true, isCreator: g.createdById === actor.userId, role: actor.role }) };
}

const readText = (enc: string) => {
  try {
    return decryptField(enc);
  } catch {
    return "[No se pudo leer el mensaje]";
  }
};

export const GroupChatService = {
  async list(actor: Actor) {
    const groups = await prisma.teamChatGroup.findMany({
      where: { clinicId: actor.clinicId, archivedAt: null, members: { some: { userId: actor.userId } } },
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 50,
      select: { id: true, name: true, createdById: true, lastMessageAt: true, createdAt: true, members: { select: { userId: true, lastReadAt: true } } },
    });
    const items = await Promise.all(
      groups.map(async (g) => {
        const me = g.members.find((m) => m.userId === actor.userId)!;
        const [last, unread] = await Promise.all([
          prisma.teamChatGroupMessage.findFirst({ where: { groupId: g.id }, orderBy: { createdAt: "desc" }, select: { textEnc: true, senderId: true, kind: true, attachmentName: true, attachmentType: true } }),
          prisma.teamChatGroupMessage.count({ where: { groupId: g.id, createdAt: { gt: me.lastReadAt }, senderId: { not: actor.userId }, kind: "text" } }),
        ]);
        return { g, last, unread };
      }),
    );
    const who = await names(Array.from(new Set(items.flatMap(({ g, last }) => [...g.members.map((m) => m.userId), ...(last ? [last.senderId] : [])]))));
    return items.map(({ g, last, unread }) => ({
      id: g.id,
      name: g.name,
      memberIds: g.members.map((m) => m.userId),
      memberNames: g.members.map((m) => who.get(m.userId) ?? "Alguien"),
      canManage: canManageGroup({ isMember: true, isCreator: g.createdById === actor.userId, role: actor.role }),
      lastMessageAt: (g.lastMessageAt ?? g.createdAt).toISOString(),
      lastMessageText: last
        ? last.kind === "system"
          ? readText(last.textEnc)
          : `${last.senderId === actor.userId ? "Tú" : who.get(last.senderId) ?? "Alguien"}: ${readText(last.textEnc) || attachmentLine(last.attachmentType, last.attachmentName)}`
        : null,
      unread,
    }));
  },

  async create(actor: Actor, input: { name: string; memberIds: string[] }) {
    const name = cleanGroupName(input.name);
    if (!name) throw new GroupChatError(400, "Ponle un nombre al grupo (hasta 60 caracteres).");
    const ids = await validMembers(actor.clinicId, [actor.userId, ...input.memberIds]);
    if (ids.length < 2) throw new GroupChatError(400, "Elige al menos una persona más.");
    if (ids.length > GROUP_MAX_MEMBERS) throw new GroupChatError(400, `Máximo ${GROUP_MAX_MEMBERS} personas por grupo.`);
    const who = await names([actor.userId]);
    const now = new Date();
    const g = await prisma.teamChatGroup.create({
      data: {
        clinicId: actor.clinicId,
        name,
        createdById: actor.userId,
        lastMessageAt: now,
        members: { create: ids.map((userId) => ({ userId, lastReadAt: now })) },
        messages: { create: { senderId: actor.userId, kind: "system", textEnc: encryptField(systemLine("created", who.get(actor.userId) ?? "Alguien")), createdAt: now } },
      },
      select: { id: true },
    });
    return { id: g.id };
  },

  async update(actor: Actor, groupId: string, input: { name?: string; memberIds?: string[]; archive?: boolean }) {
    const g = await loadGroup(actor, groupId);
    if (!g.canManage) throw new GroupChatError(403, "Solo quien creó el grupo o un administrador puede cambiarlo.");
    const who = await names([actor.userId]);
    const actorName = who.get(actor.userId) ?? "Alguien";
    const lines: string[] = [];
    const ops = [];
    if (input.archive) {
      await prisma.teamChatGroup.update({ where: { id: g.id }, data: { archivedAt: new Date() } });
      return;
    }
    if (input.name !== undefined) {
      const name = cleanGroupName(input.name);
      if (!name) throw new GroupChatError(400, "Ponle un nombre al grupo (hasta 60 caracteres).");
      if (name !== g.name) {
        ops.push(prisma.teamChatGroup.update({ where: { id: g.id }, data: { name } }));
        lines.push(systemLine("renamed", actorName, name));
      }
    }
    if (input.memberIds) {
      const diff = memberDiff(g.members.map((m) => m.userId), input.memberIds, actor.userId);
      if (diff.total < 2) throw new GroupChatError(400, "El grupo necesita al menos dos personas.");
      if (diff.total > GROUP_MAX_MEMBERS) throw new GroupChatError(400, `Máximo ${GROUP_MAX_MEMBERS} personas por grupo.`);
      if (diff.add.length) await validMembers(actor.clinicId, diff.add);
      const changed = await names([...diff.add, ...diff.remove]);
      const list = (ids: string[]) => ids.map((id) => changed.get(id) ?? "alguien").join(", ");
      if (diff.add.length) {
        ops.push(prisma.teamChatGroupMember.createMany({ data: diff.add.map((userId) => ({ groupId: g.id, userId })), skipDuplicates: true }));
        lines.push(systemLine("added", actorName, list(diff.add)));
      }
      if (diff.remove.length) {
        ops.push(prisma.teamChatGroupMember.deleteMany({ where: { groupId: g.id, userId: { in: diff.remove } } }));
        lines.push(systemLine("removed", actorName, list(diff.remove)));
      }
    }
    if (!ops.length) return;
    const now = new Date();
    await prisma.$transaction([
      ...ops,
      prisma.teamChatGroupMessage.createMany({ data: lines.map((l, i) => ({ groupId: g.id, senderId: actor.userId, kind: "system", textEnc: encryptField(l), createdAt: new Date(now.getTime() + i) })) }),
      prisma.teamChatGroup.update({ where: { id: g.id }, data: { lastMessageAt: now } }),
    ]);
  },

  async leave(actor: Actor, groupId: string) {
    const g = await loadGroup(actor, groupId);
    const who = await names([actor.userId]);
    const remaining = g.members.length - 1;
    const now = new Date();
    await prisma.$transaction([
      prisma.teamChatGroupMember.delete({ where: { groupId_userId: { groupId: g.id, userId: actor.userId } } }),
      prisma.teamChatGroupMessage.create({ data: { groupId: g.id, senderId: actor.userId, kind: "system", textEnc: encryptField(systemLine("left", who.get(actor.userId) ?? "Alguien")), createdAt: now } }),
      // Si no queda nadie, se archiva.
      prisma.teamChatGroup.update({ where: { id: g.id }, data: remaining > 0 ? { lastMessageAt: now } : { lastMessageAt: now, archivedAt: now } }),
    ]);
  },

  async messages(actor: Actor, groupId: string) {
    const g = await loadGroup(actor, groupId);
    const rows = await prisma.teamChatGroupMessage.findMany({
      where: { groupId: g.id },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, senderId: true, kind: true, textEnc: true, attachmentUrl: true, attachmentName: true, attachmentType: true, attachmentSize: true, createdAt: true },
    });
    rows.reverse();
    const newest = rows[rows.length - 1]?.createdAt;
    // Marca como leído solo si hay algo nuevo (la pantalla consulta cada 3 s).
    if (newest && newest > g.me.lastReadAt) {
      await prisma.teamChatGroupMember.update({ where: { groupId_userId: { groupId: g.id, userId: actor.userId } }, data: { lastReadAt: newest } });
    }
    const who = await names(Array.from(new Set(rows.map((r) => r.senderId))));
    return rows.map((r) => ({
      id: r.id,
      conversationId: g.id,
      senderId: r.senderId,
      senderName: who.get(r.senderId) ?? "Alguien",
      recipientId: g.id,
      system: r.kind === "system",
      text: readText(r.textEnc),
      createdAt: r.createdAt.toISOString(),
      ...(r.attachmentUrl ? { attachmentUrl: r.attachmentUrl, attachmentName: r.attachmentName ?? "archivo", attachmentType: r.attachmentType ?? "", attachmentSize: r.attachmentSize ?? undefined } : {}),
    }));
  },

  async send(actor: Actor, groupId: string, input: { text: string; attachment?: { url: string; fileName: string; fileType: string; fileSize: number } }) {
    const g = await loadGroup(actor, groupId);
    const text = input.text.trim();
    if (!text && !input.attachment) throw new GroupChatError(400, "Debes enviar un mensaje o un archivo.");
    if (text.length > 4000) throw new GroupChatError(400, "El mensaje es demasiado largo (máximo 4.000 caracteres).");
    if (isAudioTooBig(input.attachment)) throw new GroupChatError(400, "El audio es demasiado largo. El máximo son 3 minutos.");
    if (input.attachment && !isAllowedAttachmentUrl(input.attachment.url, process.env.CLOUDINARY_CLOUD_NAME)) throw new GroupChatError(400, "El archivo adjunto no es válido.");
    const now = new Date();
    const [m] = await prisma.$transaction([
      prisma.teamChatGroupMessage.create({
        data: {
          groupId: g.id,
          senderId: actor.userId,
          textEnc: encryptField(text),
          attachmentUrl: input.attachment?.url,
          attachmentName: input.attachment?.fileName.slice(0, 200),
          attachmentType: input.attachment?.fileType.slice(0, 100),
          attachmentSize: input.attachment?.fileSize,
          createdAt: now,
        },
        select: { id: true },
      }),
      prisma.teamChatGroup.update({ where: { id: g.id }, data: { lastMessageAt: now } }),
      prisma.teamChatGroupMember.update({ where: { groupId_userId: { groupId: g.id, userId: actor.userId } }, data: { lastReadAt: now } }),
    ]);
    const who = await names(g.members.map((x) => x.userId));
    const senderName = who.get(actor.userId) ?? "";
    // Menciones: aviso en la campana a cada integrante nombrado con @ (o @todos). El aviso no lleva el texto.
    const mentions = text ? mentionedIds(text, g.members.map((x) => ({ id: x.userId, name: who.get(x.userId) ?? "" })), actor.userId) : [];
    if (mentions.length) {
      await prisma.internalAlert
        .create({
          data: {
            clinicId: actor.clinicId,
            createdById: actor.userId,
            eventType: "CUSTOM",
            title: "Te mencionaron en el chat del equipo",
            message: `${senderName || "Alguien del equipo"} te mencionó en el grupo «${g.name.slice(0, 60)}».`,
            referenceType: "CHAT_GROUP",
            referenceId: g.id,
            recipients: { create: mentions.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const, deliveryError: "Mención en el chat del equipo: solo aviso en la campana." })) },
          },
        })
        // El mensaje ya quedó guardado; si el aviso falla, no se pierde el envío.
        .catch((e) => console.error("[chat] aviso de mención", e instanceof Error ? e.message : e));
    }
    return {
      id: m.id,
      conversationId: g.id,
      senderId: actor.userId,
      senderName,
      recipientId: g.id,
      system: false,
      text,
      mentions,
      createdAt: now.toISOString(),
      ...(input.attachment ? { attachmentUrl: input.attachment.url, attachmentName: input.attachment.fileName, attachmentType: input.attachment.fileType, attachmentSize: input.attachment.fileSize } : {}),
    };
  },
};
