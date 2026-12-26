import { NextResponse } from "next/server";
import { requireAction } from "@/server/auth/requireAction";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { MAX_EQUIPMENT_FILE, MaintenanceService } from "@/server/resources/MaintenanceService";
import { resourceFail } from "@/server/resources/http";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; mid: string }> };

/** GET: el certificado de una mantención. Archivo privado: solo con sesión y permiso. */
export async function GET(_req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "BOXES");
    const file = await MaintenanceService.readFile(session.clinicId, params.id, params.mid);
    return new NextResponse(new Uint8Array(file.buffer), { headers: { "Content-Type": file.mime, "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    return resourceFail(error, "No se pudo abrir el archivo.");
  }
}

/** POST (multipart, campo `file`): sube o reemplaza el certificado de una mantención. Hasta 10 MB. */
export async function POST(req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "edit");
    requireRole(session, ["ADMIN"], "BOXES");
    const file = (await req.formData().catch(() => null))?.get("file");
    if (!file || typeof file === "string") return NextResponse.json({ ok: false, error: "Adjunta el archivo." }, { status: 400 });
    if (file.size > MAX_EQUIPMENT_FILE) return NextResponse.json({ ok: false, error: "El archivo pesa más de 10 MB." }, { status: 413 });
    await MaintenanceService.attachFile(session, params.id, params.mid, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: 507 });
    return resourceFail(error, "No se pudo subir el archivo.");
  }
}
