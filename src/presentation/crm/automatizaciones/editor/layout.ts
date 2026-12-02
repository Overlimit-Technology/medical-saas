import { PORTS_OF, type FlowGraph } from "@/lib/crm/flows";

/**
 * «Ordenar»: acomoda el lienzo en capas desde el disparador hacia abajo. Las ramas (Sí/No, A/B) se
 * abren a los lados y cada subárbol toma el ancho que necesita. Los nodos sueltos quedan a la derecha.
 */
const W = 320;
const H = 170;

export function tidy(g: FlowGraph): FlowGraph {
  const children = new Map<string, string[]>();
  for (const n of g.nodes) {
    const ordered = PORTS_OF[n.kind].map((p) => g.edges.find((e) => e.source === n.id && e.port === p)?.target).filter((t): t is string => Boolean(t));
    children.set(n.id, ordered);
  }
  const pos = new Map<string, { x: number; y: number }>();
  const width = new Map<string, number>();
  const seen = new Set<string>();
  const measure = (id: string): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const kids = (children.get(id) ?? []).filter((k) => !seen.has(k));
    const w = kids.length ? kids.reduce((a, k) => a + Math.max(1, measure(k)), 0) : 1;
    width.set(id, w);
    return w;
  };
  const place = (id: string, left: number, depth: number) => {
    if (pos.has(id)) return;
    const w = width.get(id) ?? 1;
    pos.set(id, { x: (left + w / 2) * W, y: depth * H });
    let cursor = left;
    for (const k of children.get(id) ?? []) {
      if (pos.has(k)) continue;
      place(k, cursor, depth + 1);
      cursor += width.get(k) ?? 1;
    }
  };
  const trigger = g.nodes.find((n) => n.kind === "trigger");
  let maxRight = 0;
  if (trigger) {
    measure(trigger.id);
    place(trigger.id, 0, 0);
    maxRight = width.get(trigger.id) ?? 1;
  }
  for (const n of g.nodes) {
    if (pos.has(n.id)) continue;
    measure(n.id);
    place(n.id, maxRight + 0.5, 0);
    maxRight += (width.get(n.id) ?? 1) + 0.5;
  }
  const origin = pos.get(trigger?.id ?? "") ?? { x: 0, y: 0 };
  return { ...g, nodes: g.nodes.map((n) => ({ ...n, x: Math.round((pos.get(n.id)?.x ?? 0) - origin.x), y: Math.round(pos.get(n.id)?.y ?? 0) })) };
}
