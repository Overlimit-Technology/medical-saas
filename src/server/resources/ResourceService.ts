import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { MaintenanceService } from "@/server/resources/MaintenanceService";

/**
 * PA11 · Recursos reservables de la sede: boxes (un espejo por cada Box), salas y equipos.
 * - Un tratamiento declara qué recursos necesita; filas con el mismo `slot` son alternativas
 *   («cualquiera de estas salas»): al agendar se toma la primera libre.
 * - La cita guarda en `AppointmentResource` las salas y equipos que reservó (el box sigue en `boxId`).
 * - Un recurso en mantención no se reserva (tampoco un box en mantención).
 */

export type ResourceKind = "BOX" | "ROOM" | "EQUIPMENT";
export type ResourceStatus = "ACTIVE" | "MAINTENANCE";
export const RESOURCE_KIND_LABEL: Record<ResourceKind, string> = { BOX: "Box", ROOM: "Sala", EQUIPMENT: "Equipo" };

/** Estados de cita que ocupan un recurso (igual que los choques de profesional y box). */
const BUSY_STATUSES = ["SCHEDULED", "CONFIRMED"] as const;

type Db = Prisma.TransactionClient | typeof prisma;

export class ResourceError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "ResourceError";
  }
}

const hm = (d: Date) => new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(d);

/** Lista en español: «A», «A y B», «A, B y C». */
const joinEs = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`);

export type ResourceSlot = { slot: number; resourceIds: string[] };
/** Salas y equipos que necesita una cita: `required` admite alternativas, `explicit` son esos y no otros. */
export type ResourceNeed = { required: ResourceSlot[]; explicit?: string[] };

/** Agrupa los requisitos de los tratamientos por (tratamiento, slot): cada grupo pide uno de sus recursos. */
export function groupRequirements(rows: { treatmentId: string; resourceId: string; slot: number }[]): ResourceSlot[] {
  const map = new Map<string, ResourceSlot>();
  for (const r of rows) {
    const key = `${r.treatmentId}:${r.slot}`;
    const cur = map.get(key) ?? { slot: r.slot, resourceIds: [] };
    if (!cur.resourceIds.includes(r.resourceId)) cur.resourceIds.push(r.resourceId);
    map.set(key, cur);
  }
  return Array.from(map.values());
}

/**
 * Elige un recurso por requisito: el primero libre y disponible de sus alternativas, sin repetir
 * un recurso entre requisitos. Devuelve los elegidos o el requisito que no se pudo cubrir.
 */
export function pickResources(
  slots: ResourceSlot[],
  isFree: (resourceId: string) => boolean,
): { ok: true; resourceIds: string[] } | { ok: false; failed: ResourceSlot } {
  const chosen: string[] = [];
  // Primero los requisitos con menos alternativas, así una sala «comodín» no le quita la única a otro.
  const ordered = [...slots].sort((a, b) => a.resourceIds.length - b.resourceIds.length);
  for (const s of ordered) {
    const pick = s.resourceIds.find((id) => !chosen.includes(id) && isFree(id));
    if (!pick) return { ok: false, failed: s };
    chosen.push(pick);
  }
  return { ok: true, resourceIds: chosen };
}

/**
 * F-011 · Uso máximo simultáneo de un recurso dentro de [startAt, endAt): las citas que no se solapan entre sí no
 * suman (una de 9:00 a 10:00 y otra de 10:00 a 11:00 usan una sola unidad entre 9:30 y 10:30).
 */
export function peakUsage(usages: { startAt: Date; endAt: Date }[], startAt: Date, endAt: Date): number {
  const points: [number, number][] = [];
  for (const u of usages) {
    const s = Math.max(u.startAt.getTime(), startAt.getTime());
    const e = Math.min(u.endAt.getTime(), endAt.getTime());
    if (s < e) points.push([s, 1], [e, -1]);
  }
  // A la misma hora, primero las que terminan: terminar a las 10:00 y empezar a las 10:00 no se solapan.
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  let peak = 0;
  for (const [, d] of points) {
    cur += d;
    peak = Math.max(peak, cur);
  }
  return peak;
}

/** F-011 · ¿Queda una unidad libre? (con 1 unidad, cualquier cita que se cruce lo ocupa, como antes). */
export function hasFreeUnit(units: number, usages: { startAt: Date; endAt: Date }[], startAt: Date, endAt: Date) {
  return peakUsage(usages, startAt, endAt) < Math.max(1, units);
}

export class ResourceService {
  /**
   * Crea el recurso espejo de cada Box que todavía no lo tenga y sincroniza nombre y activo.
   * Un box admite un solo recurso (`boxId` es único): si ya lo ocupa un equipo o una sala, ese recurso lo
   * representa y no se toca. `skipDuplicates` cubre dos pantallas que sincronizan a la vez.
   */
  static async syncBoxes(clinicId: string, db: Db = prisma) {
    const [boxes, linked] = await Promise.all([
      db.box.findMany({ where: { clinicId }, select: { id: true, name: true, isActive: true } }),
      db.resource.findMany({ where: { clinicId, boxId: { not: null } }, select: { id: true, boxId: true, kind: true, name: true, isActive: true } }),
    ]);
    for (const b of boxes) {
      const m = linked.find((x) => x.boxId === b.id);
      if (!m) {
        const taken = await db.resource.findFirst({ where: { clinicId, name: b.name }, select: { id: true } });
        await db.resource.createMany({ data: [{ clinicId, boxId: b.id, kind: "BOX", name: taken ? `${b.name} (box)` : b.name, isActive: b.isActive }], skipDuplicates: true });
      } else if (m.kind === "BOX" && (m.isActive !== b.isActive || (m.name !== b.name && m.name !== `${b.name} (box)`))) {
        const taken = await db.resource.findFirst({ where: { clinicId, name: b.name, id: { not: m.id } }, select: { id: true } });
        await db.resource.update({ where: { id: m.id }, data: { isActive: b.isActive, name: taken ? `${b.name} (box)` : b.name } });
      }
    }
  }

  static async list(clinicId: string) {
    await this.syncBoxes(clinicId);
    const rows = await prisma.resource.findMany({
      where: { clinicId, isActive: true },
      select: { id: true, name: true, kind: true, status: true, notes: true, boxId: true, units: true, _count: { select: { treatments: true } } },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
    });
    // F-029: próxima mantención de cada recurso con intervalo.
    const schedule = new Map((await MaintenanceService.schedule(clinicId)).map((x) => [x.id, x]));
    return rows.map(({ _count, ...r }) => ({
      ...r,
      kind: r.kind as ResourceKind,
      status: r.status as ResourceStatus,
      treatments: _count.treatments,
      nextMaintenance: schedule.get(r.id)?.due ?? null,
      maintenanceState: schedule.get(r.id)?.state ?? null,
    }));
  }

  static async create(clinicId: string, input: { name: string; kind: "ROOM" | "EQUIPMENT"; notes?: string | null }, actorId: string) {
    const name = input.name.trim();
    if (!name) throw new ResourceError("Escribe un nombre.");
    const dup = await prisma.resource.findFirst({ where: { clinicId, name }, select: { id: true, isActive: true } });
    if (dup?.isActive) throw new ResourceError("Ya tienes uno con ese nombre.", 409);
    const r = dup
      ? await prisma.resource.update({ where: { id: dup.id }, data: { isActive: true, kind: input.kind, status: "ACTIVE", notes: input.notes?.trim() || null } })
      : await prisma.resource.create({ data: { clinicId, name, kind: input.kind, notes: input.notes?.trim() || null } });
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "resource_created", entityType: "resource", entityId: r.id, summary: `Creó el recurso «${name}» (${RESOURCE_KIND_LABEL[input.kind]})` });
    return r;
  }

  static async update(
    clinicId: string,
    id: string,
    input: {
      name?: string;
      status?: ResourceStatus;
      notes?: string | null;
      // F-029: ficha del equipo.
      brand?: string | null;
      model?: string | null;
      serialNumber?: string | null;
      maintenanceEveryDays?: number | null;
      /** F-011: unidades iguales (1 a 50). */
      units?: number;
    },
    actorId: string,
  ) {
    const cur = await prisma.resource.findFirst({ where: { id, clinicId, isActive: true } });
    if (!cur) throw new ResourceError("No encontramos ese equipo.", 404);
    const data: Prisma.ResourceUpdateInput = {};
    if (input.name !== undefined && input.name.trim() !== cur.name) {
      if (cur.kind === "BOX") throw new ResourceError("El nombre de un box se cambia en Configuración › Boxes y salas.");
      const name = input.name.trim();
      if (!name) throw new ResourceError("Escribe un nombre.");
      if (await prisma.resource.findFirst({ where: { clinicId, name, id: { not: id } }, select: { id: true } })) throw new ResourceError("Ya tienes uno con ese nombre.", 409);
      data.name = name;
    }
    if (input.status !== undefined) data.status = input.status;
    if (input.notes !== undefined) data.notes = input.notes?.trim() || null;
    if (input.brand !== undefined) data.brand = input.brand?.trim() || null;
    if (input.model !== undefined) data.model = input.model?.trim() || null;
    if (input.serialNumber !== undefined) data.serialNumber = input.serialNumber?.trim() || null;
    if (input.maintenanceEveryDays !== undefined) data.maintenanceEveryDays = input.maintenanceEveryDays;
    if (input.units !== undefined && input.units !== cur.units) {
      if (cur.kind === "BOX") throw new ResourceError("Un box es siempre uno solo.");
      if (!Number.isInteger(input.units) || input.units < 1 || input.units > 50) throw new ResourceError("Puede haber entre 1 y 50 iguales.");
      data.units = input.units;
    }
    const r = await prisma.resource.update({ where: { id }, data });
    const what =
      input.status && input.status !== cur.status
        ? input.status === "MAINTENANCE"
          ? `Puso en mantención «${r.name}»`
          : `Sacó de mantención «${r.name}»`
        : `Editó el recurso «${r.name}»`;
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "resource_updated", entityType: "resource", entityId: id, summary: what });
    return r;
  }

  /** Quitar: si tiene citas futuras queda inactivo y no se ofrece; los boxes se quitan desde Boxes. */
  static async remove(clinicId: string, id: string, actorId: string) {
    const cur = await prisma.resource.findFirst({ where: { id, clinicId, isActive: true } });
    if (!cur) throw new ResourceError("No encontramos ese equipo.", 404);
    if (cur.kind === "BOX") throw new ResourceError("Los boxes se quitan en Configuración › Boxes y salas.");
    const future = await prisma.appointmentResource.count({ where: { resourceId: id, appointment: { startAt: { gt: new Date() }, status: { in: [...BUSY_STATUSES] } } } });
    if (future > 0) throw new ResourceError(`${future === 1 ? "Queda 1 cita" : `Quedan ${future} citas`} con «${cur.name}». Muévelas o elígeles otro antes de quitarlo.`, 409);
    await prisma.$transaction([
      prisma.treatmentResource.deleteMany({ where: { resourceId: id } }),
      prisma.resource.update({ where: { id }, data: { isActive: false } }),
    ]);
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "resource_removed", entityType: "resource", entityId: id, summary: `Quitó el recurso «${cur.name}»` });
  }

  /** Tratamientos de la sede con los recursos que pide cada uno (agrupados por alternativa). */
  static async treatmentRequirements(clinicId: string) {
    const treatments = await prisma.treatment.findMany({
      where: { clinicId, isActive: true },
      select: { id: true, name: true, resources: { select: { slot: true, resourceId: true, resource: { select: { name: true, isActive: true } } }, orderBy: { slot: "asc" } } },
      orderBy: { name: "asc" },
    });
    return treatments.map((t) => {
      const slots = new Map<number, { resourceId: string; name: string }[]>();
      for (const r of t.resources) {
        if (!r.resource.isActive) continue;
        slots.set(r.slot, [...(slots.get(r.slot) ?? []), { resourceId: r.resourceId, name: r.resource.name }]);
      }
      return { id: t.id, name: t.name, requirements: Array.from(slots.entries()).map(([slot, options]) => ({ slot, options })) };
    });
  }

  /** Reemplaza lo que pide un tratamiento: cada elemento es un requisito con sus alternativas. */
  static async setTreatmentRequirements(clinicId: string, treatmentId: string, requirements: string[][], actorId: string) {
    const t = await prisma.treatment.findFirst({ where: { id: treatmentId, clinicId }, select: { id: true, name: true } });
    if (!t) throw new ResourceError("No encontramos ese tratamiento.", 404);
    const clean = requirements.map((ids) => Array.from(new Set(ids.filter(Boolean)))).filter((ids) => ids.length > 0);
    const all = Array.from(new Set(clean.flat()));
    const valid = await prisma.resource.findMany({ where: { id: { in: all }, clinicId, isActive: true }, select: { id: true, kind: true, name: true } });
    if (valid.length !== all.length) throw new ResourceError("Uno de los equipos ya no existe.");
    if (valid.some((r) => r.kind === "BOX")) throw new ResourceError("El box se elige al agendar: aquí van salas y equipos.");
    // Un recurso puede estar en un solo requisito del tratamiento (la tabla es única por tratamiento y recurso).
    if (clean.flat().length !== all.length) throw new ResourceError("El mismo equipo no puede ir dos veces.");
    await prisma.$transaction([
      prisma.treatmentResource.deleteMany({ where: { treatmentId } }),
      prisma.treatmentResource.createMany({ data: clean.flatMap((ids, i) => ids.map((resourceId) => ({ treatmentId, resourceId, slot: i + 1 }))) }),
    ]);
    const label = clean.map((ids) => ids.map((id) => valid.find((v) => v.id === id)?.name ?? "").join(" o ")).join(", ");
    await AuditService.record({ clinicId, actorId, module: "configuracion", action: "treatment_resources", entityType: "treatment", entityId: treatmentId, summary: label ? `«${t.name}» ahora ocupa: ${label}` : `«${t.name}» ya no ocupa ningún equipo ni sala` });
  }

  /** Requisitos de un conjunto de tratamientos (para una sesión de plan). */
  static async requirementsFor(db: Db, treatmentIds: string[]): Promise<ResourceSlot[]> {
    if (treatmentIds.length === 0) return [];
    const rows = await db.treatmentResource.findMany({ where: { treatmentId: { in: treatmentIds }, resource: { isActive: true } }, select: { treatmentId: true, resourceId: true, slot: true } });
    return groupRequirements(rows);
  }

  /** Citas activas que ya usan estos recursos en el horario (excluye la cita que se edita). */
  static async busyIn(db: Db, clinicId: string, resourceIds: string[], startAt: Date, endAt: Date, excludeAppointmentId?: string | null) {
    if (resourceIds.length === 0) return [];
    return db.appointmentResource.findMany({
      where: {
        resourceId: { in: resourceIds },
        appointment: {
          clinicId,
          status: { in: [...BUSY_STATUSES] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
          ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
        },
      },
      select: { resourceId: true, appointment: { select: { startAt: true, endAt: true } } },
    });
  }

  /**
   * Revisa que las salas y equipos estén libres y disponibles; devuelve el mensaje del choque o null.
   * `required`: requisitos con alternativas (de los tratamientos); `explicit`: los que se eligieron a mano.
   */
  static async resolve(
    db: Db,
    input: { clinicId: string; startAt: Date; endAt: Date; required?: ResourceSlot[]; explicit?: string[]; excludeAppointmentId?: string | null },
  ): Promise<{ ok: true; resourceIds: string[] } | { ok: false; message: string }> {
    const explicit = Array.from(new Set(input.explicit ?? []));
    const required = input.required ?? [];
    const ids = Array.from(new Set([...explicit, ...required.flatMap((s) => s.resourceIds)]));
    if (ids.length === 0) return { ok: true, resourceIds: [] };
    const [resources, busy] = await Promise.all([
      db.resource.findMany({ where: { id: { in: ids }, clinicId: input.clinicId }, select: { id: true, name: true, status: true, isActive: true, kind: true, units: true } }),
      this.busyIn(db, input.clinicId, ids, input.startAt, input.endAt, input.excludeAppointmentId),
    ]);
    const byId = new Map(resources.map((r) => [r.id, r]));
    const why = (id: string) => {
      const r = byId.get(id);
      if (!r || !r.isActive || r.kind === "BOX") return `${r?.name ?? "Un recurso"} no está disponible en esta sede.`;
      if (r.status === "MAINTENANCE") return `${r.name} está en mantención.`;
      const uses = busy.filter((x) => x.resourceId === id).map((x) => x.appointment);
      if (hasFreeUnit(r.units, uses, input.startAt, input.endAt)) return null;
      // F-011: con varias unidades, el aviso dice que están todas tomadas.
      if (r.units > 1) return `las ${r.units} unidades de ${r.name} están ocupadas en ese horario.`;
      return `${r.name} está ocupado de ${hm(uses[0].startAt)} a ${hm(uses[0].endAt)}.`;
    };
    for (const id of explicit) {
      const reason = why(id);
      if (reason) return { ok: false, message: `Conflicto de agenda: ${reason}` };
    }
    // Un requisito ya cubierto por un recurso elegido a mano no pide otro.
    const pending = required.filter((s) => !s.resourceIds.some((id) => explicit.includes(id)));
    const picked = pickResources(pending, (id) => !explicit.includes(id) && why(id) === null);
    if (!picked.ok) {
      const opts = picked.failed.resourceIds;
      if (opts.length === 1) return { ok: false, message: `Conflicto de agenda: ${why(opts[0]) ?? `${byId.get(opts[0])?.name ?? "El recurso"} ya está tomado en esta cita.`}` };
      const names = opts.map((id) => byId.get(id)?.name ?? "").filter(Boolean);
      return { ok: false, message: `Conflicto de agenda: no hay ninguno libre entre ${joinEs(names)} en ese horario.` };
    }
    return { ok: true, resourceIds: Array.from(new Set([...explicit, ...picked.resourceIds])) };
  }

  /**
   * Para revisar muchas horas de una vez (reserva por internet): lee el uso del rango y después responde sin volver a
   * la base. Devuelve las salas y equipos que tomaría la cita a esa hora, o null si no alcanzan.
   */
  static async planner(db: Db, clinicId: string, needs: ResourceNeed[], from: Date, to: Date, excludeAppointmentId?: string | null) {
    const ids = Array.from(new Set(needs.flatMap((n) => [...(n.explicit ?? []), ...n.required.flatMap((s) => s.resourceIds)])));
    const [resources, busy] = ids.length
      ? await Promise.all([
          db.resource.findMany({ where: { id: { in: ids }, clinicId, isActive: true, status: "ACTIVE", kind: { not: "BOX" } }, select: { id: true, units: true } }),
          this.busyIn(db, clinicId, ids, from, to, excludeAppointmentId),
        ])
      : [[], []];
    const units = new Map(resources.map((r) => [r.id, r.units]));
    const uses = new Map<string, { startAt: Date; endAt: Date }[]>();
    for (const b of busy) uses.set(b.resourceId, [...(uses.get(b.resourceId) ?? []), b.appointment]);
    return (need: ResourceNeed, startAt: Date, endAt: Date): string[] | null => {
      const free = (id: string) => units.has(id) && hasFreeUnit(units.get(id)!, uses.get(id) ?? [], startAt, endAt);
      const explicit = need.explicit ?? [];
      if (!explicit.every(free)) return null;
      const pending = need.required.filter((s) => !s.resourceIds.some((id) => explicit.includes(id)));
      const picked = pickResources(pending, (id) => !explicit.includes(id) && free(id));
      return picked.ok ? [...explicit, ...picked.resourceIds] : null;
    };
  }

  /** Lo que pide cada tratamiento activo de la sede (solo los que piden algo). */
  static async needsByTreatment(db: Db, clinicId: string): Promise<Map<string, ResourceNeed>> {
    const rows = await db.treatmentResource.findMany({ where: { treatment: { clinicId, isActive: true }, resource: { isActive: true } }, select: { treatmentId: true, resourceId: true, slot: true } });
    return new Map(Array.from(new Set(rows.map((r) => r.treatmentId))).map((id) => [id, { required: groupRequirements(rows.filter((r) => r.treatmentId === id)) }]));
  }

  /**
   * Lo que necesita una cita al cambiar de hora: lo de su tratamiento, donde sirve cualquiera de las alternativas, más
   * lo que se le agregó a mano.
   */
  static async needOf(db: Db, appointment: { id: string; treatmentId: string | null }): Promise<ResourceNeed> {
    const [required, rows] = await Promise.all([
      this.requirementsFor(db, appointment.treatmentId ? [appointment.treatmentId] : []),
      db.appointmentResource.findMany({ where: { appointmentId: appointment.id }, select: { resourceId: true } }),
    ]);
    return { required, explicit: rows.map((r) => r.resourceId).filter((id) => !required.some((s) => s.resourceIds.includes(id))) };
  }

  /** ¿El box está en mantención? (su recurso espejo). */
  static async boxInMaintenance(db: Db, boxId: string) {
    const r = await db.resource.findFirst({ where: { boxId, status: "MAINTENANCE" }, select: { name: true } });
    return r?.name ?? null;
  }

  /** Recursos que reserva la cita (salas y equipos) para la agenda y el panel. */
  static async forAppointments(appointmentIds: string[]) {
    if (appointmentIds.length === 0) return new Map<string, { id: string; name: string; kind: ResourceKind }[]>();
    const rows = await prisma.appointmentResource.findMany({
      where: { appointmentId: { in: appointmentIds } },
      select: { appointmentId: true, resource: { select: { id: true, name: true, kind: true } } },
    });
    const map = new Map<string, { id: string; name: string; kind: ResourceKind }[]>();
    for (const r of rows) map.set(r.appointmentId, [...(map.get(r.appointmentId) ?? []), { ...r.resource, kind: r.resource.kind as ResourceKind }]);
    return map;
  }

  /** Reemplaza los recursos de una cita (ya revisados con `resolve`). */
  static async setForAppointment(db: Db, appointmentId: string, resourceIds: string[]) {
    await db.appointmentResource.deleteMany({ where: { appointmentId, resourceId: { notIn: resourceIds } } });
    if (resourceIds.length) await db.appointmentResource.createMany({ data: resourceIds.map((resourceId) => ({ appointmentId, resourceId })), skipDuplicates: true });
  }

  /**
   * Ocupación por recurso en un rango: minutos de citas activas o atendidas sobre la capacidad
   * (los minutos que atiende la sede en el rango). Los boxes cuentan sus citas por `boxId`.
   */
  static async occupancy(clinicId: string, start: Date, end: Date, capacityMinutes: number) {
    await this.syncBoxes(clinicId);
    const statuses = ["SCHEDULED", "CONFIRMED", "COMPLETED"] as const;
    const [resources, byBox, byResource] = await Promise.all([
      prisma.resource.findMany({ where: { clinicId, isActive: true }, select: { id: true, name: true, kind: true, status: true, boxId: true }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
      prisma.appointment.findMany({ where: { clinicId, startAt: { gte: start, lt: end }, status: { in: [...statuses] } }, select: { boxId: true, startAt: true, endAt: true } }),
      prisma.appointmentResource.findMany({
        where: { resource: { clinicId }, appointment: { startAt: { gte: start, lt: end }, status: { in: [...statuses] } } },
        select: { resourceId: true, appointment: { select: { startAt: true, endAt: true } } },
      }),
    ]);
    const mins = (a: { startAt: Date; endAt: Date }) => Math.max(0, (a.endAt.getTime() - a.startAt.getTime()) / 60000);
    return resources.map((r) => {
      const booked = r.boxId
        ? byBox.filter((a) => a.boxId === r.boxId).reduce((s, a) => s + mins(a), 0)
        : byResource.filter((x) => x.resourceId === r.id).reduce((s, x) => s + mins(x.appointment), 0);
      const count = r.boxId ? byBox.filter((a) => a.boxId === r.boxId).length : byResource.filter((x) => x.resourceId === r.id).length;
      return {
        id: r.id,
        name: r.name,
        kind: r.kind as ResourceKind,
        status: r.status as ResourceStatus,
        appointments: count,
        bookedMinutes: Math.round(booked),
        occupancy: capacityMinutes > 0 ? Math.min(100, Math.round((booked / capacityMinutes) * 100)) : null,
      };
    });
  }
}
