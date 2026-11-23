/**
 * La rejilla del panel, con el algoritmo de Parrilla (Moxen · moxen.cl/recursos): cada widget tiene su casilla
 * (x, y) y su tamaño (w, h) en una rejilla de columnas fijas. Al mover o agrandar uno, ese queda fijo y los
 * demas, ordenados por (y, x), suben cuanto pueden y, si chocan, bajan por debajo del que estorba
 * (la compactacion vertical clasica). Este archivo no sabe de metricas: solo de casillas.
 */

export type GridItem = { id: string; x: number; y: number; w: number; h: number };
export type Placement = { x: number; y: number; w: number; h: number };

/** ¿Se pisan dos widgets? */
export const choca = (a: GridItem, b: GridItem) => a.id !== b.id && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const primero = (puestos: GridItem[], it: GridItem) => puestos.find((p) => choca(it, p));

/** Filas que ocupan los widgets. */
export const filasUsadas = (items: GridItem[]) => items.reduce((m, i) => Math.max(m, i.y + i.h), 0);

/** El widget `fijoId` se queda donde esta; los demas, ordenados por (y, x), suben cuanto pueden y bajan si chocan. */
export function compacta<T extends GridItem>(items: T[], fijoId: string | null): T[] {
  const orden = items.map((i) => ({ ...i })).sort((a, b) => a.y - b.y || a.x - b.x);
  const puestos: T[] = [];
  const res = new Map<string, T>();
  if (fijoId != null) {
    const f = orden.find((i) => i.id === fijoId);
    if (f) {
      puestos.push(f);
      res.set(f.id, f);
    }
  }
  for (const it of orden) {
    if (it.id === fijoId) continue;
    const n = { ...it };
    while (n.y > 0 && !primero(puestos, { ...n, y: n.y - 1 })) n.y--;
    let c: GridItem | undefined;
    while ((c = primero(puestos, n))) n.y = c.y + c.h;
    puestos.push(n);
    res.set(n.id, n);
  }
  return items.map((i) => res.get(i.id)!);
}

/**
 * La disposicion que saldria si `mov` se pusiera donde dice. Se calcula siempre desde la misma base (la de
 * cuando empezo el arrastre), asi que es reversible: volver con el puntero deja todo como estaba.
 */
export const previa = <T extends GridItem>(base: T[], mov: T): T[] => compacta(base.filter((i) => i.id !== mov.id).concat([mov]), mov.id);

type Placeable = { id: string; w: number; h: number; x?: number | null; y?: number | null };

/**
 * Da casilla a los widgets que no la tienen (los recien creados y los de diseños viejos, que fluian en orden):
 * primero quedan los que ya tienen una y no chocan; los demas van, en orden, al primer lugar libre de
 * izquierda a derecha y de arriba abajo. No compacta: un hueco dejado a proposito se respeta.
 */
export function placeAll<T extends Placeable>(items: T[], cols: number): Array<T & Placement> {
  const puestos: GridItem[] = [];
  const out = new Map<string, T & Placement>();
  const libre = (p: GridItem) => p.x >= 0 && p.x + p.w <= cols && !primero(puestos, p);
  const toma = (it: T, p: GridItem) => {
    puestos.push(p);
    out.set(it.id, { ...it, x: p.x, y: p.y, w: p.w, h: p.h });
  };

  for (const it of items) {
    if (it.x == null || it.y == null) continue;
    const w = Math.min(it.w, cols);
    const p = { id: it.id, x: Math.min(Math.max(0, it.x), cols - w), y: Math.max(0, it.y), w, h: it.h };
    if (libre(p)) toma(it, p);
  }
  for (const it of items) {
    if (out.has(it.id)) continue;
    const w = Math.min(it.w, cols);
    for (let y = 0, puesto = false; !puesto; y++) {
      for (let x = 0; x + w <= cols; x++) {
        const p = { id: it.id, x, y, w, h: it.h };
        if (libre(p)) {
          toma(it, p);
          puesto = true;
          break;
        }
      }
    }
  }
  return items.map((i) => out.get(i.id)!);
}

/**
 * Mas angosto que la rejilla entera: cada widget ocupa media fila (los chicos, hasta `chico` columnas) o la fila
 * completa, en orden de lectura. Con `mitades` en false todos ocupan la fila completa.
 */
export function narrowLayout<T extends GridItem>(items: T[], cols: number, mitades: boolean, chico = 3): T[] {
  const orden = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const fluyen: Placeable[] = orden.map((it) => ({ id: it.id, w: mitades && it.w <= chico ? cols / 2 : cols, h: it.h, x: null, y: null }));
  const puestos = placeAll(fluyen, cols);
  const porId = new Map(puestos.map((p) => [p.id, p]));
  return items.map((i) => {
    const p = porId.get(i.id)!;
    return { ...i, x: p.x, y: p.y, w: p.w, h: p.h };
  });
}
