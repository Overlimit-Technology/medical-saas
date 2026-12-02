"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ClockIcon } from "./icons";

const PRESETS = [15, 30, 60, 120, 240, 1440];
const label = (m: number) => (m < 60 ? `${m} min` : m === 1440 ? "1 día" : `${m / 60} h`);

/**
 * Plazo de respuesta (solo administración): botón de reloj en la cabecera de «Mensajes» con un
 * menú de plazos frecuentes y uno a medida. Las conversaciones que lo superan quedan «Fuera de plazo».
 */
export default function ReplyTargetMenu({ minutes, saveAction }: { minutes: number; saveAction: (value: number) => Promise<void> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(PRESETS.includes(minutes) ? "" : String(minutes));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const ref = useRef<HTMLDivElement | null>(null);
  // El panel de la lista recorta lo que sobresale: el menú se fija a la pantalla, bajo el botón.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  async function save(value: number) {
    if (!Number.isInteger(value) || value < 5 || value > 1440) {
      setNotice("Usa entre 5 y 1440 minutos.");
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      await saveAction(value);
      router.refresh();
      setOpen(false);
    } catch {
      setNotice("No se pudo guardar el plazo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="menu-w" ref={ref}>
      <button type="button" className="btn icon-b" aria-haspopup="menu" aria-expanded={open} onClick={(event) => {
          const r = event.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 278)) });
          setOpen((v) => !v);
        }}
        aria-label={`Plazo de respuesta: ${label(minutes)}. Cambiar`} title={`Plazo de respuesta: ${label(minutes)}`}>
        <ClockIcon size={16} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Plazo de respuesta" style={pos ? { position: "fixed", top: pos.top, left: pos.left, right: "auto", maxHeight: "none" } : undefined}>
          <span className="menu-t">Plazo de respuesta</span>
          <span className="hint" style={{ padding: "0 10px 6px" }}>Pasado este tiempo sin responder, la conversación queda «Fuera de plazo».</span>
          {PRESETS.map((m) => (
            <button key={m} type="button" role="menuitemradio" aria-checked={m === minutes} disabled={saving} onClick={() => void save(m)}>
              {label(m)}
            </button>
          ))}
          <form className="comp-row" style={{ padding: "6px 6px 2px", alignItems: "center" }} onSubmit={(event) => {
            event.preventDefault();
            void save(Number(custom));
          }}>
            <label className="field" style={{ flex: 1 }}>
              <span className="sr">Otro plazo en minutos</span>
              <input type="number" min={5} max={1440} placeholder="Otro (min)" value={custom} onChange={(e) => setCustom(e.target.value)} disabled={saving} />
            </label>
            <button className="btn btn-p" disabled={saving || !custom}>Guardar</button>
          </form>
          {notice && <span role="status" className="hint" style={{ padding: "4px 10px", color: "var(--danger-fg)" }}>{notice}</span>}
        </div>
      )}
    </div>
  );
}
