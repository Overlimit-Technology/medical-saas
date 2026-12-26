"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/presentation/common/dialogs/useFocusTrap";
import { usePortalTarget, usePresence } from "@/presentation/common/dialogs/usePortalTarget";
import { IconButton } from "./Button";
import { cn } from "./cn";

/** Paneles abiertos, el último arriba: Escape cierra solo ese. */
const stack: symbol[] = [];

/** Muestra el último aviso del formulario si quedó fuera de la vista. */
function revealAlert(body: HTMLElement | null) {
  const alerts = body?.querySelectorAll('[role="alert"]');
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  alerts?.[alerts.length - 1]?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
}

/** En el celular el panel ocupa toda la pantalla: ahí no hay nada detrás que se pueda usar. */
function useFullScreen() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 639px)");
    const update = () => setFull(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return full;
}

/**
 * Panel lateral: se abre sobre la pantalla actual sin sacar a la persona de donde está
 * (detalle de una cita, cobrar, ficha rápida). En celular ocupa todo el ancho.
 * No bloquea: el resto de la app se sigue usando y un clic afuera no lo cierra, así no se pierde lo escrito.
 * Se cierra con la X o con Escape. `modal` lo vuelve exclusivo, para lo que no se puede dejar a medias.
 */
export function SidePanel({
  open,
  onClose,
  title,
  description,
  footer,
  notice,
  width = 480,
  modal = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Botones al pie (acción principal a la derecha). */
  footer?: React.ReactNode;
  /** Lo que falta o salió mal: queda pegado a los botones, siempre a la vista aunque el formulario sea largo. */
  notice?: React.ReactNode;
  width?: number;
  /** Oscurece y bloquea el resto hasta cerrar. */
  modal?: boolean;
  children: React.ReactNode;
}) {
  const target = usePortalTarget();
  const { mounted, visible } = usePresence(open, 260);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const blocking = useFullScreen() || modal;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useFocusTrap(panelRef, mounted && open && blocking);

  // Sin bloqueo: el foco entra al abrir y vuelve al cerrar, pero se puede salir con Tab o con el mouse.
  const free = mounted && open && !blocking;
  useEffect(() => {
    if (!free) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = panelRef.current;
    if (!node?.contains(previous)) (node?.querySelector<HTMLElement>("[autofocus],input:not([disabled]):not([type=hidden]),textarea:not([disabled])") ?? node)?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (previous && document.contains(previous) && (!now || now === document.body || node?.contains(now))) previous.focus({ preventScroll: true });
    };
  }, [free]);

  useEffect(() => {
    if (!open) return;
    const id = Symbol("panel");
    stack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || stack[stack.length - 1] !== id) return;
      // Sin bloqueo, Escape en otra parte de la pantalla es de esa parte (un menú, un diálogo).
      const at = document.activeElement;
      if (!blocking && at && at !== document.body && !panelRef.current?.contains(at)) return;
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(id), 1);
    };
  }, [open, blocking]);

  useEffect(() => {
    if (!open || !blocking) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, blocking]);

  // Al guardar, si lo que falta se avisa más abajo o más arriba, el panel se desplaza hasta mostrarlo.
  const bodyRef = useRef<HTMLDivElement>(null);
  const pressedAt = useRef(0);
  useEffect(() => {
    const body = bodyRef.current;
    if (!open || !mounted || !body) return;
    const isAlert = (n: Node) => n instanceof Element && (n.matches('[role="alert"]') || n.querySelector('[role="alert"]') !== null);
    const watch = new MutationObserver((changes) => {
      if (Date.now() - pressedAt.current < 20_000 && changes.some((c) => Array.from(c.addedNodes).some(isAlert))) revealAlert(body);
    });
    watch.observe(body, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [open, mounted, target]);
  const pressed = () => {
    pressedAt.current = Date.now();
    requestAnimationFrame(() => revealAlert(bodyRef.current));
  };

  if (!target || !mounted) return null;
  return createPortal(
    <div className={cn("fixed inset-0 z-[9000]", !blocking && "pointer-events-none")}>
      {blocking ? (
        <div
          className={cn("absolute inset-0 bg-[#0d1b2a]/30 backdrop-blur-[2px] transition-opacity duration-slow", visible ? "opacity-100" : "opacity-0")}
          onMouseDown={onClose}
          aria-hidden
        />
      ) : null}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={blocking ? "true" : undefined}
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ maxWidth: width }}
        className={cn(
          "zs-glass-strong pointer-events-auto absolute inset-y-3 right-[calc(0.75rem+var(--zs-dock,0px))] flex w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-[28px] outline-none max-sm:inset-y-0 max-sm:right-0 max-sm:w-full max-sm:rounded-none",
          "transition-transform duration-slow ease-out",
          visible ? "translate-x-0" : "translate-x-[calc(100%+1rem)]",
        )}
      >
        <header className="flex items-start gap-3 border-b border-white/70 px-5 py-4">
          <div className="min-w-0 flex-1 pt-1.5">
            <h2 id={titleId} className="font-display text-lg font-bold text-ink">{title}</h2>
            {description ? <p className="mt-0.5 text-sm text-ink-2">{description}</p> : null}
          </div>
          <IconButton icon={X} label="Cerrar" onClick={onClose} />
        </header>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {notice ? <div className="border-t border-white/70 px-5 pt-4">{notice}</div> : null}
        {footer ? <footer onClick={pressed} className={cn("flex flex-col-reverse gap-2 px-5 py-4 sm:flex-row sm:justify-end", !notice && "border-t border-white/70")}>{footer}</footer> : null}
      </div>
    </div>,
    target,
  );
}

/** Aviso al reabrir un panel con lo que quedó a medio escribir. */
export function DraftNotice({ show, onDiscard }: { show: boolean; onDiscard: () => void }) {
  if (!show) return null;
  return (
    <p role="status" className="flex items-center justify-between gap-3 rounded-xl bg-accent-soft px-3.5 py-2.5 text-sm text-ink">
      Recuperamos lo que estabas escribiendo.
      <button type="button" onClick={onDiscard} className="shrink-0 font-semibold text-accent-strong hover:underline">Empezar de cero</button>
    </p>
  );
}
