import type { AiAudioInput, AiJsonRequest, AiJsonResponse, AiProvider } from "../types";

/**
 * Proveedor simulado para desarrollar sin clave. No interpreta el texto ni el audio:
 * devuelve un borrador de ejemplo para probar la pantalla y la validacion.
 */
export class MockProvider implements AiProvider {
  async generateJson(request: AiJsonRequest): Promise<AiJsonResponse> {
    return this.sample("", request);
  }

  async generateJsonFromAudio(request: AiJsonRequest & { audio: AiAudioInput }): Promise<AiJsonResponse> {
    return this.sample("Transcripcion simulada: configura GEMINI_API_KEY para transcribir de verdad.", request);
  }

  private sample(transcripcion: string, request: AiJsonRequest): AiJsonResponse {
    const json = JSON.stringify({
      transcripcion,
      motivoConsulta: "Respuesta simulada: configura GEMINI_API_KEY para usar el modelo real.",
      anamnesis: "Texto de ejemplo generado sin modelo.",
      examenClinico: "",
      diagnosticoPresuntivo: "",
      indicaciones: "",
      camposFaltantes: ["examenClinico", "diagnosticoPresuntivo", "indicaciones"],
    });
    // Uso estimado (caracteres / 4): se registra como simulado y no cuenta para cuota ni costo.
    const promptTokens = Math.ceil(((request.system?.length ?? 0) + (request.prompt?.length ?? 0)) / 4);
    const outputTokens = Math.ceil(json.length / 4);
    return {
      json,
      provider: "mock",
      model: "mock",
      simulated: true,
      usage: { promptTokens, outputTokens, thoughtsTokens: 0, totalTokens: promptTokens + outputTokens },
    };
  }
}
