import type { Metadata } from "next";
import Link from "next/link";
import { btnClass } from "@/presentation/ui/zs";

export const metadata: Metadata = { title: "No encontramos esta página", robots: { index: false, follow: false } };

/** Enlace cortado, vencido o mal escrito. La ve tanto un paciente como alguien del equipo. */
export default function NotFound() {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-canvas px-5 py-10 text-ink">
      <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-7 text-center shadow-card">
        <h1 className="font-display text-2xl font-bold">No encontramos esta página</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">El enlace puede estar cortado o ya no servir. Si te lo mandó tu clínica, pídele uno nuevo.</p>
        <p className="mt-6 text-sm text-ink-3">¿Trabajas en una clínica que usa Zensya?</p>
        <Link href="/inicio" className={btnClass("primary", "md", "mt-2 w-full justify-center")}>
          Entrar a Zensya
        </Link>
      </div>
    </main>
  );
}
