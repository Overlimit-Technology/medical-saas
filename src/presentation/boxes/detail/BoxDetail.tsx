"use client";

import Link from "next/link";
import { useBoxDetailViewModel } from "./BoxDetailViewModel";

export default function BoxDetail({ boxId }: { boxId: string }) {
  const { state } = useBoxDetailViewModel(boxId);
  const { box, loading } = state;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-ink-2">Detalle box</p>
          <h1 className="text-2xl font-semibold text-ink">
            {box ? box.name : "Cargando"}
          </h1>
        </div>
        <Link
          href="/configuracion/boxes"
          className="rounded-full border border-line px-4 py-2 text-sm text-ink-2 hover:bg-surface-2"
        >
          Volver
        </Link>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
        {loading && <p className="text-sm text-ink-3">Cargando...</p>}
        {!loading && !box && <p className="text-sm text-ink-3">No encontrado</p>}
        {box && (
          <div className="grid gap-3 text-sm text-ink-2">
            <p>
              <span className="font-medium text-ink">Estado:</span>{" "}
              {box.isActive ? "Activo" : "Inactivo"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
