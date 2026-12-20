import { prisma } from "@/lib/prisma";
import { chileDayKey } from "@/lib/payments/dates";

/**
 * 3.1 · Caja «Pagos en línea»: los pagos en línea no los recibe una persona, así que entran a una caja
 * automática de la sede, con un turno por día que se cierra solo (lo esperado = lo contado).
 */
export const ONLINE_REGISTER_NAME = "Pagos en línea";
export const SYSTEM_USER = "system";

export async function onlineShift(clinicId: string) {
  const register =
    (await prisma.cashRegister.findFirst({ where: { clinicId, kind: "ONLINE" } })) ??
    (await prisma.cashRegister.upsert({
      where: { clinicId_name: { clinicId, name: ONLINE_REGISTER_NAME } },
      create: { clinicId, name: ONLINE_REGISTER_NAME, kind: "ONLINE" },
      update: { kind: "ONLINE", active: true },
    }));
  const today = chileDayKey(new Date());
  const open = await prisma.cashShift.findFirst({ where: { registerId: register.id, status: "OPEN" }, orderBy: { openedAt: "desc" } });
  if (open && chileDayKey(open.openedAt) === today) return open;
  if (open) {
    const [payments, refunds] = await Promise.all([
      prisma.salePayment.aggregate({ where: { shiftId: open.id, status: "APPROVED" }, _sum: { amount: true } }),
      prisma.refund.aggregate({ where: { shiftId: open.id }, _sum: { amount: true } }),
    ]);
    const total = (payments._sum.amount ?? 0) - (refunds._sum.amount ?? 0);
    await prisma.cashShift.updateMany({
      where: { id: open.id, status: "OPEN" },
      data: { status: "CLOSED", closedAt: new Date(), closedById: SYSTEM_USER, expectedTotal: total, countedTotal: total, difference: 0, closeComment: "Cierre automático de pagos en línea." },
    });
  }
  return prisma.cashShift.create({ data: { clinicId, registerId: register.id, openedById: SYSTEM_USER, holderId: SYSTEM_USER, openingAmount: 0 } });
}
