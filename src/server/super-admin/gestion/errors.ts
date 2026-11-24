import { NextResponse } from "next/server";

/** Error de negocio de la gestion del super admin, con el codigo HTTP que corresponde. */
export class GestionError extends Error {
  constructor(
    message: string,
    readonly status: number = 400
  ) {
    super(message);
    this.name = "GestionError";
  }
}

/** Respuesta de error para las rutas de gestion: GestionError con su codigo; lo demas, 500 generico. */
export function gestionErrorResponse(error: unknown, fallback: string, tag: string) {
  if (error instanceof GestionError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  }
  console.error(`[super-admin/gestion] ${tag}`, error);
  return NextResponse.json({ ok: false, error: fallback }, { status: 500 });
}

/** Lee el cuerpo JSON sin lanzar (null si no es JSON valido). */
export async function readJson(req: Request): Promise<unknown> {
  return req.json().catch(() => null);
}
