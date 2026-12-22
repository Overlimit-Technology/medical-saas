"use client";

import { usePrivateMode } from "@/presentation/crm/PrivateMode";
import { Switch } from "@/presentation/crm/ui";
import { zs } from "@/presentation/ui/zs";

/** Modo privado: solo afecta a este navegador, por eso vive en Mi cuenta y no en Configuración. */
export default function PrivateModeCard() {
  const [on, setOn] = usePrivateMode();
  return (
    <section className={`${zs.card} max-w-2xl`}>
      <label className="flex items-center gap-3 text-[15px] font-semibold text-slate-900">
        <Switch checked={on} onChange={setOn} label="Modo privado" />
        Difuminar los datos de contactos en el CRM
      </label>
      <p className="mt-2 text-[13px] leading-relaxed text-slate-500">Úsalo al compartir pantalla: oculta nombres, teléfonos, correos y mensajes. Pasa el cursor para ver uno. También con Ctrl+Alt+P. Vale solo en este navegador.</p>
      <p data-pii className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700">Ejemplo: María José Pérez · +56 9 1234 5678</p>
    </section>
  );
}
