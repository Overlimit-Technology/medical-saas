import { getMongoDb } from "@/lib/mongodb";
import { demoStoreKind, isCrmDemoMode } from "./crmMode";
import { isProduction } from "./metaEnv";

// Almacenes de la bandeja Meta.
//  - "real": MongoDB (o el doble en memoria con META_CHAT_STORE=memory, solo fuera de produccion).
//  - "demo": datos de ejemplo del modo prototipo. Es OTRO almacen: un doble en memoria propio o,
//    con CRM_DEMO_STORE=mongo, colecciones con prefijo "crm_demo_". Nunca comparte colecciones con "real".
// El webhook de Meta siempre escribe en "real", aunque el modo prototipo este encendido.

export type StoreKind = "real" | "demo";
export type ChatDb = { collection(name: string): unknown };

const overrides: Partial<Record<StoreKind, ChatDb | null>> = {};

// Pruebas: reemplaza un almacen por un doble en memoria.
export function setChatDbForTests(kind: StoreKind, db: ChatDb | null) {
  overrides[kind] = db;
}

// La bandeja usa el almacen de ejemplo solo cuando el modo prototipo esta encendido.
export function inboxStoreKind(): StoreKind {
  return isCrmDemoMode() ? "demo" : "real";
}

class PrefixedDb implements ChatDb {
  constructor(
    private readonly db: ChatDb,
    private readonly prefix: string
  ) {}
  collection(name: string) {
    return this.db.collection(`${this.prefix}${name}`);
  }
}

export async function getChatDb(kind: StoreKind): Promise<ChatDb> {
  const override = overrides[kind];
  if (override) return override;

  if (kind === "demo") {
    if (demoStoreKind() === "mongo") {
      return new PrefixedDb((await getMongoDb()) as unknown as ChatDb, "crm_demo_");
    }
    const { getInMemoryChatDb } = await import("./testing/inMemoryMongo");
    return getInMemoryChatDb("demo");
  }

  if (process.env.META_CHAT_STORE === "memory" && !isProduction()) {
    const { getInMemoryChatDb } = await import("./testing/inMemoryMongo");
    return getInMemoryChatDb("real");
  }
  return (await getMongoDb()) as unknown as ChatDb;
}
