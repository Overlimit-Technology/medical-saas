/* eslint-disable @typescript-eslint/no-explicit-any */
// Doble en memoria de la parte de MongoDB que usa la bandeja Meta. Solo para pruebas y desarrollo
// local sin Mongo (META_CHAT_STORE=memory, ignorado en produccion). No es un Mongo completo:
// soporta igualdad, $in, $nin, $ne, $type, $gte, $gt, $lte, $lt, $exists, $or, rutas con punto,
// indices unicos (parciales) y los operadores $set, $setOnInsert, $unset, $inc, $max y $push.
// Tambien lo usa el modo prototipo (CRM_DEMO_MODE) como almacen propio, separado del real.
import { ObjectId } from "mongodb";

type Doc = Record<string, any>;
type Filter = Record<string, any>;

// structuredClone pierde el prototipo de ObjectId: clon propio que lo conserva.
function clone<T>(value: T): T {
  if (value instanceof ObjectId) return new ObjectId(value.toHexString()) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)])) as T;
  }
  return value;
}

function getPath(doc: Doc, path: string): any {
  return path.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), doc);
}

function setPath(doc: Doc, path: string, value: unknown) {
  const keys = path.split(".");
  let cursor = doc;
  keys.slice(0, -1).forEach((key) => {
    if (typeof cursor[key] !== "object" || cursor[key] === null) cursor[key] = {};
    cursor = cursor[key];
  });
  cursor[keys[keys.length - 1]] = value;
}

function equal(a: any, b: any) {
  if (a instanceof ObjectId && b instanceof ObjectId) return a.equals(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function typeOf(value: any) {
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  return value === null ? "null" : typeof value;
}

function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([path, cond]) => {
    if (path === "$or") return (cond as Filter[]).some((sub) => matches(doc, sub));
    const value = getPath(doc, path);
    if (cond && typeof cond === "object" && !(cond instanceof ObjectId) && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, arg]: [string, any]) => {
        if (op === "$in") return (arg as any[]).some((item) => equal(item, value));
        if (op === "$nin") return !(arg as any[]).some((item) => equal(item, value));
        if (op === "$ne") return !equal(value, arg);
        if (op === "$gt") return value > arg;
        if (op === "$lte") return value <= arg;
        if (op === "$type") return typeOf(value) === arg;
        if (op === "$gte") return value >= arg;
        if (op === "$lt") return value < arg;
        if (op === "$exists") return (value !== undefined) === arg;
        throw new Error(`Operador no soportado por el doble: ${op}`);
      });
    }
    return equal(value, cond);
  });
}

type IndexDef = { keys: string[]; unique: boolean; partial: Filter | null };

class MemoryCursor {
  constructor(private rows: Doc[]) {}
  sort(spec: Record<string, 1 | -1>) {
    const [[field, dir]] = Object.entries(spec);
    this.rows = [...this.rows].sort((a, b) => {
      const x = getPath(a, field);
      const y = getPath(b, field);
      return (x > y ? 1 : x < y ? -1 : 0) * dir;
    });
    return this;
  }
  limit(n: number) {
    this.rows = this.rows.slice(0, n);
    return this;
  }
  async toArray() {
    return this.rows.map((row) => clone(row));
  }
}

class MemoryCollection {
  private docs: Doc[] = [];
  private indexes: IndexDef[] = [];

  async createIndex(spec: Record<string, 1 | -1>, options: { unique?: boolean; partialFilterExpression?: Filter } = {}) {
    this.indexes.push({
      keys: Object.keys(spec),
      unique: options.unique === true,
      partial: options.partialFilterExpression ?? null,
    });
    return "ok";
  }

  private assertUnique(doc: Doc, ignore?: Doc) {
    for (const index of this.indexes) {
      if (!index.unique) continue;
      if (index.partial && !matches(doc, index.partial)) continue;
      const clash = this.docs.find(
        (other) => other !== ignore && index.keys.every((key) => equal(getPath(other, key), getPath(doc, key)))
      );
      if (clash) throw Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
    }
  }

  async findOne(filter: Filter, options: { sort?: Record<string, 1 | -1>; projection?: Doc } = {}) {
    let rows = this.docs.filter((doc) => matches(doc, filter));
    if (options.sort) rows = (await new MemoryCursor(rows).sort(options.sort).toArray()) as Doc[];
    const found = rows[0];
    return found ? clone(found) : null;
  }

  find(filter: Filter) {
    return new MemoryCursor(this.docs.filter((doc) => matches(doc, filter)));
  }

  async insertOne(doc: Doc) {
    const copy = clone(doc);
    if (!copy._id) copy._id = new ObjectId();
    this.assertUnique(copy);
    this.docs.push(copy);
    return { insertedId: copy._id };
  }

  async updateOne(filter: Filter, update: Doc, options: { upsert?: boolean } = {}) {
    let target = this.docs.find((doc) => matches(doc, filter));
    let inserted = false;
    if (!target) {
      if (!options.upsert) return { matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
      target = { _id: new ObjectId() };
      for (const [path, value] of Object.entries(filter)) {
        if (!value || typeof value !== "object" || value instanceof ObjectId || value instanceof Date) setPath(target, path, value);
      }
      for (const [path, value] of Object.entries(update.$setOnInsert ?? {})) setPath(target, path, value);
      inserted = true;
    }
    const draft = clone(target);
    draft._id = target._id;
    for (const [path, value] of Object.entries(update.$set ?? {})) setPath(draft, path, value);
    for (const path of Object.keys(update.$unset ?? {})) {
      const keys = path.split(".");
      const parent = keys.length > 1 ? getPath(draft, keys.slice(0, -1).join(".")) : draft;
      if (parent && typeof parent === "object") delete parent[keys[keys.length - 1]];
    }
    for (const [path, value] of Object.entries(update.$push ?? {})) {
      const current = getPath(draft, path);
      setPath(draft, path, [...(Array.isArray(current) ? current : []), value]);
    }
    for (const [path, value] of Object.entries(update.$inc ?? {})) setPath(draft, path, (getPath(draft, path) ?? 0) + (value as number));
    for (const [path, value] of Object.entries(update.$max ?? {})) {
      const current = getPath(draft, path);
      if (current == null || (value as any) > current) setPath(draft, path, value);
    }
    this.assertUnique(draft, inserted ? undefined : target);
    if (inserted) this.docs.push(draft);
    else {
      const current = target;
      Object.keys(current).forEach((key) => delete current[key]);
      Object.assign(current, draft);
    }
    return { matchedCount: inserted ? 0 : 1, modifiedCount: 1, upsertedCount: inserted ? 1 : 0 };
  }

  async updateMany(filter: Filter, update: Doc) {
    const targets = this.docs.filter((doc) => matches(doc, filter));
    for (const target of targets) {
      await this.updateOne({ _id: target._id }, update);
    }
    return { matchedCount: targets.length, modifiedCount: targets.length };
  }

  async countDocuments(filter: Filter = {}) {
    return this.docs.filter((doc) => matches(doc, filter)).length;
  }

  async deleteOne(filter: Filter) {
    const index = this.docs.findIndex((doc) => matches(doc, filter));
    if (index >= 0) this.docs.splice(index, 1);
    return { deletedCount: index >= 0 ? 1 : 0 };
  }

  async deleteMany(filter: Filter) {
    const before = this.docs.length;
    this.docs = this.docs.filter((doc) => !matches(doc, filter));
    return { deletedCount: before - this.docs.length };
  }
}

export class InMemoryChatDb {
  private collections = new Map<string, MemoryCollection>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new MemoryCollection());
    return this.collections.get(name) as unknown;
  }
}

// Un doble por almacen: "real" (META_CHAT_STORE=memory) y "demo" (modo prototipo) nunca se mezclan.
const globalForMemory = globalThis as unknown as { __metaChatMemoryDbs?: Record<string, InMemoryChatDb> };

export function getInMemoryChatDb(scope: "real" | "demo" = "real") {
  globalForMemory.__metaChatMemoryDbs ??= {};
  globalForMemory.__metaChatMemoryDbs[scope] ??= new InMemoryChatDb();
  return globalForMemory.__metaChatMemoryDbs[scope];
}
