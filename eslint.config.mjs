import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Las ventanas nativas del navegador están prohibidas: usa los diálogos propios (ver docs/UI-DIALOGOS.md).
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-alert": "error",
      "no-restricted-globals": [
        "error",
        { name: "alert", message: "Usa useAlert()/useToast() de @/presentation/common/dialogs (ver docs/UI-DIALOGOS.md)." },
        { name: "confirm", message: "Usa useConfirm() de @/presentation/common/dialogs (ver docs/UI-DIALOGOS.md)." },
        { name: "prompt", message: "Usa usePrompt() de @/presentation/common/dialogs (ver docs/UI-DIALOGOS.md)." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "alert", message: "Alertas nativas prohibidas: usa los hooks de @/presentation/common/dialogs." },
        { object: "window", property: "confirm", message: "Alertas nativas prohibidas: usa useConfirm()." },
        { object: "window", property: "prompt", message: "Alertas nativas prohibidas: usa usePrompt()." },
        { object: "globalThis", property: "alert", message: "Alertas nativas prohibidas." },
        { object: "globalThis", property: "confirm", message: "Alertas nativas prohibidas." },
        { object: "globalThis", property: "prompt", message: "Alertas nativas prohibidas." },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
