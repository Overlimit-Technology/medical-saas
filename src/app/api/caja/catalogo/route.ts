import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canUseCaja } from "@/lib/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listCategories, listPresets } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";
import { PagosService } from "@/server/caja/PagosService";
import { pendingChargesToday } from "@/server/shell/ShellService";
import { listTerminals } from "@/server/pos/PosService";

export const dynamic = "force-dynamic";

/** GET /api/caja/catalogo -> lo que la pantalla de caja necesita para cobrar: prestaciones, categorías, descuentos, terminales, equipo y citas por cobrar. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    const [treatments, categories, presets, terminals, members, pending, externalMachines] = await Promise.all([
      PagosService.listTreatments(session.clinicId),
      listCategories(session),
      listPresets(session),
      listTerminals(session),
      prisma.clinicMembership.findMany({ where: { clinicId: session.clinicId, status: "ACTIVE", user: { status: "ACTIVE" } }, select: { user: { select: { id: true, role: true, permissions: true, email: true, profile: { select: { firstName: true, lastName: true } } } } } }),
      pendingChargesToday(session.clinicId),
      prisma.externalCardMachine.findMany({ where: { clinicId: session.clinicId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    const nameOf = (u: { email: string; profile: { firstName: string; lastName: string } | null }) => (u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : u.email);
    return NextResponse.json({
      ok: true,
      data: {
        treatments: treatments.map((t) => ({ id: t.id, name: t.name, price: Math.round(Number(t.price)) })),
        categories,
        presets,
        terminals,
        // 3.4: máquinas de bancos sin convenio («Tarjeta en máquina externa»).
        externalMachines,
        doctors: members.filter((m) => m.user.role === "DOCTOR").map((m) => ({ id: m.user.id, name: nameOf(m.user) })),
        cashiers: members.filter((m) => m.user.id !== session.userId && canUseCaja({ role: m.user.role, permissions: m.user.permissions })).map((m) => ({ id: m.user.id, name: nameOf(m.user) })),
        pending: pending.map((p) => ({ id: p.id, startAt: p.startAt.toISOString(), patientId: p.patient.id, patientName: `${p.patient.firstName} ${p.patient.lastName}`.trim(), doctorId: (p.doctor as { id?: string }).id ?? null, doctorName: p.doctor.profile ? `${p.doctor.profile.firstName} ${p.doctor.profile.lastName}`.trim() : p.doctor.email })),
        isAdmin: session.role === "ADMIN" || session.isSuperAdmin === true,
      },
    });
  } catch (error) {
    return cashError(error, "No se pudo cargar la caja.");
  }
}
