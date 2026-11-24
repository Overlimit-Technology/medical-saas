// Ejecutar: npm run test:gestion
// Mensajes de validacion en espanol, URL base de los correos y pausa de IA en el asistente simulado. Sin base de datos.
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { configuredAppBaseUrl, emailLinkBaseUrl } from "../src/lib/appBaseUrl";
import { firstIssueMessage, parseEs } from "../src/server/super-admin/gestion/errors";
import { assertSimulatedAssistantAllowed, recordSimulatedAssistantUsage } from "../src/server/chat-meta/assistant/assistantService";

const schema = z
  .object({
    name: z.string().min(2, "El nombre debe tener al menos 2 caracteres."),
    city: z.string().min(2),
    rule: z.enum(["AVISAR", "PAUSAR"]),
  })
  .strict();

function message(data: unknown) {
  const parsed = parseEs(schema, data);
  assert.equal(parsed.success, false);
  return firstIssueMessage(parsed.error!);
}

test("los mensajes por defecto de zod salen en espanol; los del esquema se respetan", () => {
  assert.equal(message({ name: "A", city: "Talca", rule: "AVISAR" }), "El nombre debe tener al menos 2 caracteres.");
  assert.equal(message({ name: "Ana", city: "T", rule: "AVISAR" }), 'Texto demasiado corto en "city".');
  assert.equal(message({ name: "Ana", city: "Talca", rule: "OTRA" }), 'Opcion no valida en "rule".');
  assert.equal(message({ name: "Ana", city: "Talca", rule: "AVISAR", extra: 1 }), "Campo no permitido: extra.");
  assert.equal(message(null), "Falta un dato obligatorio.");
  assert.equal(message({ name: 5, city: "Talca", rule: "AVISAR" }), 'Tipo de dato invalido en "name".');
  for (const bad of [{ extra: 1 }, null, { name: 1 }, { name: "Ana", city: "x", rule: "?" }]) {
    assert.doesNotMatch(message(bad), /Unrecognized|Too small|Invalid input|Invalid option|expected/);
  }
});

test("la URL de los correos sale de la configuracion, no del Host de la peticion", () => {
  const req = new Request("https://atacante.example/api/super-admin/clinics", { method: "POST" });
  assert.equal(emailLinkBaseUrl(req, { APP_BASE_URL: "https://app.zensya.cl/", NODE_ENV: "production" }), "https://app.zensya.cl");
  assert.equal(emailLinkBaseUrl(req, { APP_PUBLIC_URL: "https://app.zensya.cl", NODE_ENV: "production" }), "https://app.zensya.cl");
  // Produccion sin configurar: sin enlace (nunca el dominio de la peticion).
  assert.equal(emailLinkBaseUrl(req, { NODE_ENV: "production" }), "");
  // Desarrollo sin configurar: el origen local.
  assert.equal(emailLinkBaseUrl(new Request("http://localhost:3041/x"), { NODE_ENV: "development" }), "http://localhost:3041");
  assert.equal(configuredAppBaseUrl({ APP_BASE_URL: "javascript:alert(1)" }), null);
});

test("asistente simulado: respeta la pausa de IA de la sede y es fail-open si no se puede revisar", async () => {
  const recorded: Array<{ clinicId: string; userId: string }> = [];
  const record = async (row: { clinicId: string; userId: string }) => {
    recorded.push(row);
  };

  await assert.doesNotReject(assertSimulatedAssistantAllowed("c1", "u1", { getPolicy: async () => ({ blocked: false }), record }));
  await assert.doesNotReject(assertSimulatedAssistantAllowed("c1", "u1", { getPolicy: async () => null, record }));
  await assert.doesNotReject(
    assertSimulatedAssistantAllowed("c1", "u1", {
      getPolicy: async () => {
        throw new Error("base caida");
      },
      record,
    })
  );
  assert.equal(recorded.length, 0);

  await assert.rejects(
    assertSimulatedAssistantAllowed("c1", "u1", { getPolicy: async () => ({ blocked: true }), record }),
    (error: unknown) => (error as { code?: string; status?: number }).code === "AI_QUOTA_PAUSED" && (error as { status?: number }).status === 429
  );
  assert.deepEqual(recorded, [{ clinicId: "c1", userId: "u1" }]);

  // Si el registro del intento bloqueado falla, el usuario igual recibe el 429 (no un error generico).
  await assert.rejects(
    assertSimulatedAssistantAllowed("c1", "u1", {
      getPolicy: async () => ({ blocked: true }),
      record: async () => {
        throw new Error("base caida");
      },
    }),
    (error: unknown) => (error as { code?: string }).code === "AI_QUOTA_PAUSED"
  );
});

test("asistente simulado: si falla el registro de consumo, la respuesta igual llega", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    await assert.doesNotReject(
      recordSimulatedAssistantUsage(
        { clinicId: "c1", userId: "u1", model: "simulado", question: "hola", answer: "respuesta" },
        async () => {
          throw new Error("timeout de la base");
        }
      )
    );
  } finally {
    console.error = originalError;
  }
  const rows: unknown[] = [];
  await recordSimulatedAssistantUsage(
    { clinicId: "c1", userId: "u1", model: "simulado", question: "hola", answer: "respuesta" },
    async (row) => {
      rows.push(row);
    }
  );
  assert.equal(rows.length, 1);
});
