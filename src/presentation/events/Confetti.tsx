"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { prefersReducedMotion } from "@/presentation/ui/cn";

type Piece = { id: string; left: number; delay: number; duration: number; drift: number; spin: number; color: string; w: number; h: number; round: boolean };

const COLORS = ["rgb(var(--rd-accent))", "rgb(var(--rd-accent-2))", "#f6b73c", "#ef6f8c", "#7c6cf2", "#3ecf8e", "#ffffff"];

/** Lluvia de confeti al crear un evento, como en Discord. `burst` cambia para lanzar otra. */
export default function Confetti({ burst }: { burst: number }) {
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    if (!burst || prefersReducedMotion()) return;
    setPieces(
      Array.from({ length: 80 }, (_, i) => ({
        id: `${burst}-${i}`,
        left: Math.random() * 100,
        delay: Math.random() * 0.35,
        duration: 1.8 + Math.random() * 1.4,
        drift: (Math.random() - 0.5) * 220,
        spin: 360 + Math.random() * 540,
        color: COLORS[i % COLORS.length],
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 10,
        round: Math.random() > 0.72,
      }))
    );
    const timer = window.setTimeout(() => setPieces([]), 3600);
    return () => window.clearTimeout(timer);
  }, [burst]);

  if (!pieces.length || typeof document === "undefined") return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[80] overflow-hidden" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="zs-confetti"
          style={
            {
              left: `${p.left}%`,
              width: p.w,
              height: p.h,
              background: p.color,
              borderRadius: p.round ? 999 : 2,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              "--drift": `${p.drift}px`,
              "--spin": `${p.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>,
    document.body
  );
}
