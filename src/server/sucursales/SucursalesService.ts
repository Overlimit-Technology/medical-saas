import { prisma } from "@/lib/prisma";
import { describeWeek, weekOf } from "@/lib/clinic/hours";
import { addDaysToDateString } from "@/lib/chileTime";
import { alertsOf, leadersOf, totalsOf, type BranchKpis, type BranchRow } from "@/lib/sucursales/compare";
import { getReportes, type Periodo } from "@/server/reportes/ReportesService";
import { dayRange, todayString } from "@/server/shell/ShellService";

/**
 * Gestión de sucursales: el Administrador ve juntas todas las sedes donde tiene acceso, compara sus
 * indicadores (los mismos de Reportes) y ve quién trabaja en cada una. Sin datos clínicos ni de pacientes.
 * Solo se incluyen sedes con membresía activa de la persona: nunca otra sede por URL.
 */

const MAX_BRANCHES = 20;

const ROLE_LABEL: Record<string, string> = { ADMIN: "Administración", DOCTOR: "Profesional", SECRETARY: "Recepción" };

export type BranchCard = {
  clinicId: string;
  name: string;
  city: string;
  address: string | null;
  phone: string | null;
  hours: string | null;
  boxes: number;
  team: number;
  patients: number;
  upcoming7d: number;
  active: boolean;
};

export type TeamRow = { userId: string; name: string; role: string; clinicIds: string[] };

export async function adminClinicIds(userId: string) {
  const rows = await prisma.clinicMembership.findMany({
    where: { userId, status: "ACTIVE", clinic: { isActive: true } },
    select: { clinicId: true },
    orderBy: { createdAt: "asc" },
    take: MAX_BRANCHES,
  });
  return rows.map((r) => r.clinicId);
}

export async function getSucursales(userId: string, activeClinicId: string, periodo: Periodo, now = new Date()) {
  // La sede actual va primero.
  const clinicIds = [activeClinicId, ...(await adminClinicIds(userId)).filter((id) => id !== activeClinicId)];

  const today = todayString(now);
  const in7 = dayRange(addDaysToDateString(today, 7)).end;

  const [clinics, reports, boxes, team, patients, upcoming] = await Promise.all([
    prisma.clinic.findMany({
      where: { id: { in: clinicIds } },
      select: { id: true, name: true, city: true, address: true, phone: true, openingTime: true, closingTime: true, weeklyHours: true },
    }),
    Promise.all(clinicIds.map((id) => getReportes(id, periodo, now))),
    prisma.box.groupBy({ by: ["clinicId"], where: { clinicId: { in: clinicIds }, isActive: true }, _count: { _all: true } }),
    prisma.clinicMembership.findMany({
      where: { clinicId: { in: clinicIds }, status: "ACTIVE", user: { status: "ACTIVE", isSuperAdmin: false } },
      select: { clinicId: true, user: { select: { id: true, email: true, role: true, profile: { select: { firstName: true, lastName: true } } } } },
    }),
    prisma.patient.groupBy({ by: ["clinicId"], where: { clinicId: { in: clinicIds }, isActive: true }, _count: { _all: true } }),
    prisma.appointment.groupBy({
      by: ["clinicId"],
      where: { clinicId: { in: clinicIds }, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { gte: now, lt: in7 } },
      _count: { _all: true },
    }),
  ]);

  const byId = new Map(clinics.map((c) => [c.id, c]));
  const countIn = (rows: Array<{ clinicId: string; _count: { _all: number } }>, id: string) => rows.find((r) => r.clinicId === id)?._count._all ?? 0;

  const rows: BranchRow[] = [];
  const cards: BranchCard[] = [];
  clinicIds.forEach((id, i) => {
    const c = byId.get(id);
    if (!c) return;
    const r = reports[i];
    const { income, expense, net, completed, noShow, cancelled, noShowRate, occupancy, newPatients } = r.kpis;
    const prev = r.prev;
    const kpis: BranchKpis = { income, expense, net, completed, noShow, cancelled, noShowRate, occupancy, newPatients };
    const prevKpis: BranchKpis = {
      income: prev.income, expense: prev.expense, net: prev.net, completed: prev.completed, noShow: prev.noShow,
      cancelled: prev.cancelled, noShowRate: prev.noShowRate, occupancy: prev.occupancy, newPatients: prev.newPatients,
    };
    rows.push({ clinicId: id, name: c.name, kpis, prev: prevKpis });
    cards.push({
      clinicId: id,
      name: c.name,
      city: c.city,
      address: c.address,
      phone: c.phone,
      hours: c.openingTime && c.closingTime ? describeWeek(weekOf(c)) : null,
      boxes: countIn(boxes, id),
      team: team.filter((m) => m.clinicId === id).length,
      patients: countIn(patients, id),
      upcoming7d: countIn(upcoming, id),
      active: id === activeClinicId,
    });
  });

  // Equipo: cada persona una vez, con las sedes donde trabaja (solo nombre y cargo).
  const people = new Map<string, TeamRow>();
  for (const m of team) {
    const u = m.user;
    const name = `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email;
    const row = people.get(u.id) ?? { userId: u.id, name, role: ROLE_LABEL[u.role] ?? u.role, clinicIds: [] };
    row.clinicIds.push(m.clinicId);
    people.set(u.id, row);
  }
  const teamRows = Array.from(people.values()).sort((a, b) => b.clinicIds.length - a.clinicIds.length || a.name.localeCompare(b.name, "es"));

  const first = reports[0];
  return {
    periodo,
    current: first?.current ?? null,
    previous: first?.previous ?? null,
    rows,
    totals: totalsOf(rows.map((r) => r.kpis)),
    totalsPrev: totalsOf(rows.map((r) => r.prev)),
    leaders: leadersOf(rows),
    alerts: alertsOf(rows),
    cards,
    team: teamRows,
  };
}

export type SucursalesData = Awaited<ReturnType<typeof getSucursales>>;
