"use client";

/**
 * Cifra que rueda como un odómetro (referencia Moxen «Tesorería»): cada dígito es una columna con una
 * tira del 0 al 9 y para cambiarlo solo se corre la tira. Al montarse rueda desde cero; si el valor
 * cambia (un interesado pasa de etapa), cada dígito gira hasta el nuevo, los del final primero.
 *
 * Recibe el texto ya formateado ("$1.250.000", "32 %", "48"): signos y separadores quedan quietos.
 * Con "reducir movimiento" el CSS quita la transición y se ve el valor final de inmediato.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { cn } from "./cn";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function Odometer({ value, className }: { value: string | number; className?: string }) {
  const text = String(value);
  // Primer cuadro con todos los dígitos en 0: así la entrada también rueda.
  const [shown, setShown] = useState(() => text.replace(/\d/g, "0"));
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(text));
    return () => cancelAnimationFrame(id);
  }, [text]);

  const chars = Array.from(shown);
  return (
    <span className={cn("zs-odo", className)}>
      <span className="sr-only">{text}</span>
      {chars.map((ch, i) => {
        // La clave cuenta desde la derecha: si la cifra gana un dígito, las columnas de siempre siguen siendo las mismas.
        const fromRight = chars.length - 1 - i;
        if (/\d/.test(ch)) {
          return (
            <span key={`d${fromRight}`} className="zs-odo-col" aria-hidden="true">
              <span className="zs-odo-strip" style={{ "--d": ch, "--i": fromRight } as CSSProperties}>
                {DIGITS.map((digit) => (
                  <span key={digit} className="block">
                    {digit}
                  </span>
                ))}
              </span>
            </span>
          );
        }
        return (
          <span key={`s${fromRight}${ch}`} className="zs-odo-sep" aria-hidden="true">
            {ch === " " ? " " : ch}
          </span>
        );
      })}
    </span>
  );
}
