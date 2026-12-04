import Image from "next/image";
import type { ReactNode } from "react";
import { Card } from "@/presentation/ui";

/** Marco de las pantallas sueltas de acceso (cambiar, recuperar y restablecer contraseña). */
export default function AuthCardShell({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Image
            src="/images/branding/Zensya.png"
            alt="Zensya"
            width={280}
            height={80}
            className="h-16 w-auto object-contain dark:brightness-0 dark:invert"
            priority
          />
        </div>
        <Card className="flex flex-col gap-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
            {lead ? <p className="mt-1 text-sm text-ink-2">{lead}</p> : null}
          </div>
          {children}
        </Card>
        <p className="mt-6 text-center text-xs text-ink-3">© {new Date().getFullYear()} Zensya</p>
      </div>
    </div>
  );
}
