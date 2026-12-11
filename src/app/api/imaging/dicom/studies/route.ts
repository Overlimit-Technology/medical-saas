import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DicomService, startSchema } from "@/server/imaging/DicomService";
import { actorOf, dicomError, dicomWriter } from "@/server/imaging/dicomRoute";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PA18 · Empieza una importación: verifica al paciente, reserva el espacio y crea (o reutiliza) el estudio. */
export async function POST(req: Request) {
  try {
    const session = await dicomWriter();
    const input = startSchema.parse(await req.json());
    const me = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } });
    const name = `${me?.profile?.firstName ?? ""} ${me?.profile?.lastName ?? ""}`.trim() || me?.email || "Equipo";
    const result = await DicomService.start(actorOf(session), input, name);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return dicomError(error, "No se pudo empezar la importación del estudio.");
  }
}
