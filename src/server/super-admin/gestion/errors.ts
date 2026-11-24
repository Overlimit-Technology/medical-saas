import { NextResponse } from "next/server";
import type { z } from "zod";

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

// ---------------------------------------------------------------------------------------------
// Mensajes de validacion en espanol
// ---------------------------------------------------------------------------------------------
// Los mensajes por campo que define cada esquema (p. ej. .min(2, "...")) tienen prioridad; este mapa solo
// reemplaza los mensajes por defecto de zod, que vienen en ingles ("Unrecognized key", "Too small"...).

function fieldLabel(path: ReadonlyArray<PropertyKey> | undefined): string {
  const parts = (path ?? []).filter((p) => typeof p === "string" || typeof p === "number").map(String);
  return parts.length ? ` en "${parts.join(".")}"` : "";
}

/** Mapa de errores de zod en espanol de Chile (se pasa como `safeParse(data, { error: esZodErrorMap })`). */
export const esZodErrorMap: z.core.$ZodErrorMap = (issue) => {
  const where = fieldLabel(issue.path);
  switch (issue.code) {
    case "unrecognized_keys":
      return `Campo no permitido: ${issue.keys.join(", ")}.`;
    case "invalid_type":
      return issue.input === undefined || issue.input === null ? `Falta un dato obligatorio${where}.` : `Tipo de dato invalido${where}.`;
    case "too_small":
      return issue.origin === "string" ? `Texto demasiado corto${where}.` : `Valor demasiado bajo${where}.`;
    case "too_big":
      return issue.origin === "string" ? `Texto demasiado largo${where}.` : `Valor demasiado alto${where}.`;
    case "invalid_value":
      return `Opcion no valida${where}.`;
    case "invalid_format":
      return `Formato invalido${where}.`;
    case "not_multiple_of":
      return `Valor invalido${where}.`;
    default:
      return `Datos invalidos${where}.`;
  }
};

/** safeParse con mensajes en espanol. */
export function parseEs<T extends z.ZodType>(schema: T, data: unknown) {
  return schema.safeParse(data, { error: esZodErrorMap });
}

/** Primer mensaje de error legible (siempre en espanol). */
export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message || "Datos invalidos.";
}
