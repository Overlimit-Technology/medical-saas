import { NextResponse } from "next/server";
import { z } from "zod";
import { InventoryError } from "@/lib/inventory/inventory";
import { apiError } from "@/server/http/apiError";

/** InventoryError → su código (400, 404 o 409) con el mensaje para mostrar; el resto como cualquier error de la API. */
export function inventoryFail(error: unknown, fallback: string) {
  if (error instanceof InventoryError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? "Datos no válidos." }, { status: 400 });
  return apiError(error, fallback);
}
