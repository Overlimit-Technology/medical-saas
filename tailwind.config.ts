import type { Config } from "tailwindcss";

/**
 * Sistema de diseño Zensya. Los colores salen de variables CSS definidas en
 * src/app/globals.css (claro por defecto, oscuro con <html data-theme="dark">).
 * Guía de uso: docs/rediseno/sistema-diseno.md
 */
const token = (name: string) => `rgb(var(--zs-${name}) / <alpha-value>)`;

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
        ink: { DEFAULT: token("ink"), 2: token("ink-2"), 3: token("ink-3") },
        accent: { DEFAULT: token("accent"), strong: token("accent-strong"), soft: token("accent-soft") },
        "on-accent": token("on-accent"),
        "on-danger": token("on-danger"),
        success: { DEFAULT: token("success"), soft: token("success-soft") },
        warning: { DEFAULT: token("warning"), soft: token("warning-soft") },
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
      },
      fontFamily: {
        sans: ["var(--font-lexend)", "system-ui", "sans-serif"],
        display: ["var(--font-syne)", "var(--font-lexend)", "system-ui", "sans-serif"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        sm: "8px",
        md: "12px",
        lg: "16px",
        xl: "20px",
        "2xl": "24px",
      },
      boxShadow: {
        card: "0 1px 2px rgb(var(--zs-shadow) / 0.05), 0 8px 24px -12px rgb(var(--zs-shadow) / 0.14)",
        pop: "0 2px 6px rgb(var(--zs-shadow) / 0.06), 0 24px 48px -16px rgb(var(--zs-shadow) / 0.28)",
        glass: "inset 0 1px 0 rgb(255 255 255 / 0.5), 0 12px 32px -16px rgb(var(--zs-shadow) / 0.22)",
        ring: "0 0 0 3px rgb(var(--zs-accent) / 0.35)",
      },
      transitionTimingFunction: {
        out: "var(--zs-ease-out)",
        spring: "var(--zs-ease-spring)",
        brand: "var(--zs-ease-brand)",
      },
      transitionDuration: {
        fast: "150ms",
        base: "200ms",
        slow: "300ms",
      },
      keyframes: {
        "zs-rise": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "zs-pop": { from: { opacity: "0", transform: "scale(0.96)" }, to: { opacity: "1", transform: "none" } },
        "zs-fade": { from: { opacity: "0" }, to: { opacity: "1" } },
        "zs-slide-in": { from: { transform: "translateX(100%)" }, to: { transform: "none" } },
        "zs-shimmer": { from: { backgroundPosition: "200% 0" }, to: { backgroundPosition: "-200% 0" } },
        "zs-draw": { to: { strokeDashoffset: "0" } },
        "zs-burst": { from: { opacity: "0.6", transform: "scale(0.6)" }, to: { opacity: "0", transform: "scale(1.8)" } },
      },
      animation: {
        rise: "zs-rise 300ms var(--zs-ease-out) both",
        pop: "zs-pop 200ms var(--zs-ease-spring) both",
        fade: "zs-fade 200ms ease-out both",
        "slide-in": "zs-slide-in 300ms var(--zs-ease-out) both",
        shimmer: "zs-shimmer 1.6s linear infinite",
        draw: "zs-draw 300ms var(--zs-ease-out) 120ms forwards",
        burst: "zs-burst 600ms var(--zs-ease-out) forwards",
      },
    },
  },
  plugins: [],
};
export default config;
