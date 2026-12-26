import type { Config } from "tailwindcss";

/**
 * Sistema de diseño Zensya. Los colores salen de variables CSS definidas en
 * src/app/globals.css (claro por defecto, oscuro con <html data-theme="dark">).
 * Guía de uso: docs/rediseno/sistema-diseno.md
 */
const token = (name: string) => `rgb(var(--rd-${name}) / <alpha-value>)`;

// La app del equipo usa el sistema visual del portal del paciente (src/presentation/portal/portal.css):
// fondo #f4f7f9, texto #0d1b2a, gris #4a5c6d, bordes #dce3e8, turquesa #50c9d5, Syne + Lexend,
// esquinas redondeadas (tarjetas 24px) y sombras casi imperceptibles.
const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/presentation/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        canvas: token("canvas"),
        surface: { DEFAULT: token("surface"), 2: token("surface-2") },
        line: token("line"),
        // Borde de los campos: 3:1 sobre blanco, para que se vea dónde se escribe.
        field: token("field"),
        ink: { DEFAULT: token("ink"), 2: token("ink-2"), 3: token("ink-3") },
        accent: {
          DEFAULT: token("accent"),
          strong: token("accent-strong"),
          soft: token("accent-soft"),
          2: token("accent-2"),
          tint: token("accent-tint"),
          mist: token("accent-mist"),
          mid: token("accent-mid"),
          deep: token("accent-deep"),
          ink: token("accent-ink"),
        },
        "on-accent": token("on-accent"),
        "on-danger": token("on-danger"),
        success: { DEFAULT: token("success"), soft: token("success-soft") },
        warning: { DEFAULT: token("warning"), soft: token("warning-soft") },
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
        // Grises azulados del portal en lugar del slate de Tailwind.
        // Grises como variables (rgb sin alfa en globals.css): el tema "Liquido" los invierte para
        // que el texto quede claro sobre el vidrio ahumado. Los valores claros son los del portal.
        slate: {
          50: "rgb(var(--slate-50) / <alpha-value>)",
          100: "rgb(var(--slate-100) / <alpha-value>)",
          200: "rgb(var(--slate-200) / <alpha-value>)",
          300: "rgb(var(--slate-300) / <alpha-value>)",
          400: "rgb(var(--slate-400) / <alpha-value>)",
          500: "rgb(var(--slate-500) / <alpha-value>)",
          600: "rgb(var(--slate-600) / <alpha-value>)",
          700: "rgb(var(--slate-700) / <alpha-value>)",
          800: "rgb(var(--slate-800) / <alpha-value>)",
          900: "rgb(var(--slate-900) / <alpha-value>)",
          950: "rgb(var(--slate-950) / <alpha-value>)",
        },
        zs: {
          accent: token("accent"),
          "accent-2": token("accent-2"),
          "accent-text": token("accent-strong"),
          ink: "#080b04",
          soft: token("accent-mist"),
          line: "#dce3e8",
        },
      },
      fontFamily: {
        sans: ["var(--zs-font-body)", "Lexend", "Segoe UI", "system-ui", "sans-serif"],
        display: ["var(--zs-font-display)", "Syne", "Segoe UI", "system-ui", "sans-serif"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        md: "0.625rem",
        lg: "0.75rem",
        xl: "0.875rem",
        "2xl": "1.5rem",
        "3xl": "2rem",
      },
      boxShadow: {
        sm: "0 1px 2px rgba(13, 27, 42, .04), 0 10px 30px rgba(13, 27, 42, .06)",
        DEFAULT: "0 1px 2px rgba(13, 27, 42, .04), 0 10px 30px rgba(13, 27, 42, .06)",
        md: "0 1px 2px rgba(13, 27, 42, .04), 0 14px 34px rgba(13, 27, 42, .08)",
        lg: "0 18px 40px rgba(13, 27, 42, .10)",
        xl: "0 24px 60px rgba(13, 27, 42, .12)",
        "2xl": "0 30px 80px rgba(13, 27, 42, .12)",
        card: "0 1px 2px rgb(var(--rd-shadow) / 0.05), 0 8px 24px -12px rgb(var(--rd-shadow) / 0.14)",
        pop: "0 2px 6px rgb(var(--rd-shadow) / 0.06), 0 24px 48px -16px rgb(var(--rd-shadow) / 0.28)",
        glass: "inset 0 1px 0 rgb(255 255 255 / 0.5), 0 12px 32px -16px rgb(var(--rd-shadow) / 0.22)",
        ring: "0 0 0 3px rgb(var(--rd-accent) / 0.35)",
      },
      transitionTimingFunction: {
        out: "var(--rd-ease-out)",
        spring: "var(--rd-ease-spring)",
        brand: "var(--rd-ease-brand)",
      },
      transitionDuration: {
        fast: "150ms",
        base: "200ms",
        slow: "300ms",
      },
      keyframes: {
        "rd-rise": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "rd-pop": { from: { opacity: "0", transform: "scale(0.96)" }, to: { opacity: "1", transform: "none" } },
        "rd-fade": { from: { opacity: "0" }, to: { opacity: "1" } },
        "rd-slide-in": { from: { transform: "translateX(100%)" }, to: { transform: "none" } },
        "rd-shimmer": { from: { backgroundPosition: "200% 0" }, to: { backgroundPosition: "-200% 0" } },
        "rd-draw": { to: { strokeDashoffset: "0" } },
        "rd-burst": { from: { opacity: "0.6", transform: "scale(0.6)" }, to: { opacity: "0", transform: "scale(1.8)" } },
      },
      animation: {
        rise: "rd-rise 300ms var(--rd-ease-out) both",
        pop: "rd-pop 200ms var(--rd-ease-spring) both",
        fade: "rd-fade 200ms ease-out both",
        "slide-in": "rd-slide-in 300ms var(--rd-ease-out) both",
        shimmer: "rd-shimmer 1.6s linear infinite",
        draw: "rd-draw 300ms var(--rd-ease-out) 120ms forwards",
        burst: "rd-burst 600ms var(--rd-ease-out) forwards",
      },
    },
  },
  plugins: [],
};
export default config;
