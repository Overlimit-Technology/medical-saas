"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Clock, Link2, MoreHorizontal, Pencil, Share2, Sparkles } from "lucide-react";
import { longDateLabel } from "@/lib/events/format";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import type { PromotionItem } from "./types";

type PreviewFields = Pick<PromotionItem, "title" | "description" | "coverUrl" | "highlight" | "validUntil" | "archived" | "expired">;

/** La tarjeta de una promoción sin acciones (lista y vista previa del asistente). */
export function PromotionPreview({ promotion }: { promotion: PreviewFields }) {
  const status = promotion.archived
    ? "Archivada"
    : promotion.expired
      ? "Terminó"
      : promotion.validUntil
        ? `Vigente hasta el ${longDateLabel(new Date(promotion.validUntil))}`
        : "Sin fecha de término";
  return (
    <>
      {promotion.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={promotion.coverUrl} alt="" className="aspect-[5/2] w-full rounded-t-[inherit] object-cover" />
      ) : null}
      <div className="flex flex-col gap-2 p-5 max-sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          {promotion.highlight ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[12.5px] font-bold text-on-accent">
              <Sparkles className="h-3.5 w-3.5" /> {promotion.highlight}
            </span>
          ) : null}
          <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-semibold", promotion.archived || promotion.expired ? "text-slate-500" : "text-accent-strong")}>
            <Clock className="h-3.5 w-3.5" /> {status}
          </span>
        </div>
        <h3 className="font-display text-[18px] font-bold leading-snug tracking-[-0.3px] text-slate-900">{promotion.title || "Tu promoción"}</h3>
        {promotion.description ? <p className="line-clamp-2 whitespace-pre-line text-[13.5px] leading-relaxed text-slate-600">{promotion.description}</p> : null}
      </div>
    </>
  );
}

export default function PromotionCard({
  promotion,
  onShare,
  onEdit,
  onArchive,
  onCopyLink,
}: {
  promotion: PromotionItem;
  onShare: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onCopyLink: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <article className={cn("zs-glass zs-lift relative flex cursor-pointer flex-col rounded-[24px] text-left", (promotion.archived || promotion.expired) && "opacity-80")} onClick={onShare}>
      <PromotionPreview promotion={promotion} />
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-900/[0.06] px-4 py-3">
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={stop(() => setMenu((v) => !v))}
            className="grid h-9 w-9 place-items-center rounded-full text-slate-500 transition hover:bg-slate-900/[0.06] hover:text-slate-900"
            aria-label={`Más opciones de ${promotion.title}`}
            aria-haspopup="menu"
            aria-expanded={menu}
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
          {menu ? (
            <div role="menu" className="zs-glass-strong zs-menu-in absolute bottom-11 left-0 z-20 w-56 rounded-[18px] p-1.5 [transform-origin:bottom_left]" onClick={(e) => e.stopPropagation()}>
              {promotion.can.manage && !promotion.archived ? (
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onEdit(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-white/70">
                  <Pencil className="h-4 w-4" /> Editar promoción
                </button>
              ) : null}
              <button type="button" role="menuitem" onClick={() => { setMenu(false); onCopyLink(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-white/70">
                <Link2 className="h-4 w-4" /> Copiar enlace
              </button>
              {promotion.can.manage ? (
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onArchive(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-white/70">
                  {promotion.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  {promotion.archived ? "Sacar del archivo" : "Archivar"}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {!promotion.archived ? (
          <button type="button" onClick={stop(onShare)} className={btnClass("ghost", "sm", "px-3.5")}>
            <Share2 className="h-4 w-4" /> Compartir
          </button>
        ) : null}
      </div>
    </article>
  );
}
