import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { MAX_ATTACHMENT_BYTES, attachFile, readAttachment } from "@/server/expenses/ExpensesService";
import { expenseFail } from "@/server/expenses/expensesHttp";
import { StorageFullError, storageFullBody } from "@/server/storage/StorageService";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** GC02 · GET: descarga el respaldo privado del gasto (solo por aquí, con sesión y permiso). */
export async function GET(_req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const file = await readAttachment(session, params.id);
    return new NextResponse(new Uint8Array(file.buffer), {
      headers: {
        "Content-Type": file.mime,
        "Content-Disposition": `inline; filename="${file.name}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return expenseFail(error, "No se pudo abrir el respaldo.");
  }
}

/** GC02 · POST (multipart, campo `file`): sube o reemplaza el respaldo (PDF o imagen, hasta 10 MB). */
export async function POST(req: Request, props: Ctx) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") return NextResponse.json({ ok: false, error: "Adjunta el archivo." }, { status: 400 });
    if (file.size > MAX_ATTACHMENT_BYTES) return NextResponse.json({ ok: false, error: "El archivo pesa más de 10 MB." }, { status: 413 });
    await attachFile(session, params.id, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageFullError) return NextResponse.json(storageFullBody(error), { status: 507 });
    return expenseFail(error, "No se pudo subir el respaldo.");
  }
}
