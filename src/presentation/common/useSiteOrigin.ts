"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Dirección del sitio (https://…) para mostrar enlaces completos. En el servidor y en el primer dibujo va vacía, y
 * enseguida toma la real. Leer `window` al dibujar hace que el texto no calce con el que mandó el servidor (error 418 de React).
 */
export const useSiteOrigin = () => useSyncExternalStore(subscribe, () => window.location.origin, () => "");
