import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { InventoryError } from "@/lib/inventory/inventory";
import { countIsDue, countMonth, escalationDay } from "@/lib/inventory/monthly";
import { hasPermission } from "@/lib/permissions";
import type { SessionContext } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { supplyStates } from "./supplyStates";

/**
 * Rediseño fase 5 · Avisos de insumos. Uno abierto por producto: lo abre Zensya (alcanza para una semana o menos) o
 * cualquiera del equipo con «Se está acabando». Llega a la persona encargada y, a los 3 días sin resolver, a Administración.
 */

const activeMember = (clinicId: string) => ({ status: "ACTIVE" as const, clinicMemberships: { some: { clinicId, status: "ACTIVE" as const } } });

/** Persona encargada vigente (si dejó la sede, vuelve a Administración). */
export async function inventoryOwner(clinicId: string) {
  const s = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { inventoryOwnerId: true, inventoryCountDay: true } });
  const owner = s?.inventoryOwnerId ? await prisma.user.findFirst({ where: { id: s.inventoryOwnerId, ...activeMember(clinicId) }, select: { id: true, name: true } }) : null;
  return { owner, day: s?.inventoryCountDay ?? 1 };
}

const adminIds = async (clinicId: string) => (await prisma.user.findMany({ where: { role: "ADMIN", ...activeMember(clinicId) }, select: { id: true } })).map((u) => u.id);

async function bell(clinicId: string, to: string[], title: string, message: string, productId: string, by?: string) {
  if (!to.length) return;
  await prisma.internalAlert.create({
    data: {
      clinicId, createdById: by ?? to[0], eventType: "CUSTOM", title, message, referenceType: "INVENTORY", referenceId: productId,
      recipients: { create: to.map((userId) => ({ userId, deliveryStatus: "SKIPPED" as const, deliveryError: "Aviso de insumos: solo en la campana." })) },
    },
  });
}

/** Abre el aviso si no hay otro abierto. El índice único de la base evita que dos personas lo dupliquen. */
async function openNotice(clinicId: string, productId: string, reportedById: string | null) {
  try {
    return await prisma.inventoryNotice.create({ data: { clinicId, productId, source: reportedById ? "PERSON" : "AUTO", reportedById } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  }
}

/** Pone al día los avisos de la sede y devuelve los abiertos, para crear sus tareas. */
export async function syncNotices(clinicId: string, now = new Date()) {
  const [states, { owner }, admins] = await Promise.all([supplyStates(clinicId, now), inventoryOwner(clinicId), adminIds(clinicId)]);
  const to = owner ? [owner.id] : admins;
  const today = chileDateString(now);
  const open: Array<{ id: string; productId: string; name: string; text: string }> = [];
  for (const s of states) {
    const low = s.loaded && s.state.level !== "ok";
    let n = s.notice as { id: string; source: string; createdAt: Date; escalatedAt: Date | null } | null;
    if (n && !low) {
      // Lo que avisó una persona se cierra cuando entra stock o se vuelve a contar; lo automático, cuando alcanza.
      const handled = n.source === "AUTO" || (await prisma.inventoryMovement.count({ where: { productId: s.id, kind: "IN", createdAt: { gt: n.createdAt } } })) > 0 || (await prisma.inventoryCountLine.count({ where: { productId: s.id, updatedAt: { gt: n.createdAt } } })) > 0;
      if (handled) {
        await prisma.inventoryNotice.updateMany({ where: { id: n.id, resolvedAt: null }, data: { resolvedAt: now } });
        continue;
      }
    }
    if (!n && low) {
      n = await openNotice(clinicId, s.id, null);
      if (n) await bell(clinicId, to, `Se acaba ${s.name}`, `${s.state.text}. Revisa el pedido en Inventario.`, s.id);
    }
    if (!n) continue;
    // Con un pedido en camino ya está atendido: no se escala.
    if (owner && !n.escalatedAt && s.coming === 0 && today >= escalationDay(n.createdAt)) {
      const claimed = await prisma.inventoryNotice.updateMany({ where: { id: n.id, escalatedAt: null, resolvedAt: null }, data: { escalatedAt: now } });
      const others = admins.filter((id) => id !== owner.id);
      if (claimed.count) await bell(clinicId, others, `Sigue faltando ${s.name}`, `${owner.name ?? "La persona encargada"} tiene el aviso hace 3 días y todavía no hay un pedido. ${s.state.text}.`, s.id);
    }
    open.push({ id: n.id, productId: s.id, name: s.name, text: low ? s.state.text.toLowerCase() : "avisaron que se acaba" });
  }
  // Un producto archivado ya no se pide.
  await prisma.inventoryNotice.updateMany({ where: { clinicId, resolvedAt: null, product: { archived: true } }, data: { resolvedAt: now } });
  return { owner: owner?.id ?? null, open };
}

/** «Se está acabando»: lo puede apretar cualquiera del equipo, sin permiso de inventario. */
export async function reportLow(session: SessionContext, productId: string) {
  await requireFeature(session.clinicId, "inventory");
  const p = await prisma.inventoryProduct.findFirst({ where: { id: productId, clinicId: session.clinicId, archived: false }, select: { id: true, name: true } });
  if (!p) throw new InventoryError("No encontramos ese insumo.", 404);
  const n = await openNotice(session.clinicId, p.id, session.userId);
  if (!n) return { already: true, name: p.name };
  const [{ owner }, me] = await Promise.all([inventoryOwner(session.clinicId), prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } })]);
  const to = owner ? [owner.id] : await adminIds(session.clinicId);
  await bell(session.clinicId, to, `Se está acabando ${p.name}`, `${me?.name ?? "Alguien del equipo"} avisó que queda poco. Revisa el pedido en Inventario.`, p.id, session.userId);
  return { already: false, name: p.name };
}

/** Lista corta para elegir qué se acaba (solo nombres, sin cantidades ni costos). */
export async function reportable(session: SessionContext) {
  await requireFeature(session.clinicId, "inventory");
  const rows = await prisma.inventoryProduct.findMany({ where: { clinicId: session.clinicId, archived: false }, orderBy: { name: "asc" }, select: { id: true, name: true, notices: { where: { resolvedAt: null }, select: { id: true } } } });
  return rows.map((r) => ({ id: r.id, name: r.name, reported: r.notices.length > 0 }));
}

/** Cerrar un aviso a mano («todavía queda»). */
export async function dismissNotice(session: SessionContext, productId: string) {
  const r = await prisma.inventoryNotice.updateMany({ where: { clinicId: session.clinicId, productId, resolvedAt: null, source: "PERSON" }, data: { resolvedAt: new Date() } });
  if (!r.count) throw new InventoryError("Ese aviso se cierra solo cuando llega el pedido o vuelves a contar.", 409);
}

export async function countDue(clinicId: string, now = new Date()) {
  const { owner, day } = await inventoryOwner(clinicId);
  if (!countIsDue(now, day)) return null;
  const month = countMonth(now);
  const [daily, done] = await Promise.all([
    prisma.inventoryProduct.count({ where: { clinicId, archived: false, tracking: "DAILY" } }),
    prisma.inventoryCount.count({ where: { clinicId, month, status: "DONE" } }),
  ]);
  return daily && !done ? { month, owner: owner?.id ?? null } : null;
}

/** Quiénes pueden quedar a cargo: el equipo activo con permiso de Inventario. */
export async function ownerOptions(clinicId: string) {
  const rows = await prisma.user.findMany({ where: activeMember(clinicId), select: { id: true, name: true, role: true, permissions: true, isSuperAdmin: true } });
  return rows.filter((u) => hasPermission(u.role, u.permissions, "INVENTARIO", u.isSuperAdmin === true)).map((u) => ({ id: u.id, name: u.name ?? "Sin nombre" })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}
