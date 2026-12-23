"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Borradores de los paneles laterales: si alguien cambia de pantalla a medio escribir, al volver a abrir el
 * mismo panel recupera lo que llevaba. Viven solo en la memoria de esta pestaña: no se guardan en el equipo y
 * se pierden al recargar, al salir o al cambiar de persona (que recarga la app).
 */
const drafts = new Map<string, string>();

/**
 * `load(initial)` se llama al abrir: llena el formulario con el borrador si existe, o con `initial`.
 * `clear()` se llama al guardar o cerrar a propósito.
 */
export function useDraft<T>(key: string | null, value: T, fill: (value: T) => void) {
  const [restored, setRestored] = useState(false);
  const initial = useRef("");
  // Hasta que `load` llena el formulario, los campos todavía son los del uso anterior.
  const loadedKey = useRef<string | null>(null);
  const fillRef = useRef(fill);
  fillRef.current = fill;
  const serialized = JSON.stringify(value);

  const load = useCallback(
    (first: T) => {
      initial.current = JSON.stringify(first);
      loadedKey.current = key;
      const saved = key ? drafts.get(key) : undefined;
      setRestored(Boolean(saved));
      fillRef.current(saved ? (JSON.parse(saved) as T) : first);
    },
    [key],
  );

  useEffect(() => {
    if (!key) loadedKey.current = null;
    if (!key || loadedKey.current !== key) return;
    if (serialized === initial.current) drafts.delete(key);
    else drafts.set(key, serialized);
  }, [key, serialized]);

  const clear = useCallback(() => {
    if (key) drafts.delete(key);
    setRestored(false);
  }, [key]);

  const discard = useCallback(() => {
    clear();
    fillRef.current(JSON.parse(initial.current) as T);
  }, [clear]);

  return { restored, load, clear, discard };
}
