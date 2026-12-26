import Link from "next/link";
import { SearchX } from "lucide-react";
import { btnClass } from "@/presentation/ui/zs";

/** Dentro de la app el menú sigue a la vista: basta con decir qué pasó y dejar volver. */
export default function AppNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <SearchX className="h-8 w-8 text-ink-3" aria-hidden />
      <h1 className="text-lg font-semibold text-ink">No encontramos lo que buscas</h1>
      <p className="text-sm text-ink-2">Puede que alguien lo haya borrado o que el enlace esté cortado. Búscalo desde el menú o con el buscador.</p>
      <Link href="/inicio" className={btnClass("primary", "md")}>Volver al inicio</Link>
    </div>
  );
}
