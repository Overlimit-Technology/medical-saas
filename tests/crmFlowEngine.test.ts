// Automatizaciones del CRM (F-098): el motor de flujos contra la base, sin el servidor.
// Corre con los datos de `npm run seed:test` (usa la sede Centro y su administrador). Crea sus propias
// etapas, interesados y flujos, y los borra al terminar. Ejecutar: npm run test:crm:flow-engine
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { FlowEngine } from "../src/server/crm/flows/FlowEngine";

const CENTRO = "seed_cm_clinic_centro";
const TAG = `flujo-prueba-${Date.now()}`;

let adminId = "";
let colA = "";
let colB = "";
const flows: string[] = [];
const leads: string[] = [];

before(async () => {
  const admin = await prisma.user.findFirstOrThrow({
    where: { role: "ADMIN", status: "ACTIVE", clinicMemberships: { some: { clinicId: CENTRO, status: "ACTIVE" } } },
    select: { id: true },
  });
  adminId = admin.id;
  colA = (await prisma.leadColumn.create({ data: { clinicId: CENTRO, name: "Prueba flujos A", position: 900 }, select: { id: true } })).id;
  colB = (await prisma.leadColumn.create({ data: { clinicId: CENTRO, name: "Prueba flujos B", position: 901 }, select: { id: true } })).id;
});

after(async () => {
  await prisma.crmFlow.deleteMany({ where: { id: { in: flows } } }); // las inscripciones se borran en cascada
  await prisma.crmLeadActivity.deleteMany({ where: { leadId: { in: leads } } });
  await prisma.crmLead.deleteMany({ where: { id: { in: leads } } });
  await prisma.leadColumn.deleteMany({ where: { id: { in: [colA, colB] } } });
});

async function lead(name: string, extra: Record<string, unknown> = {}) {
  const l = await prisma.crmLead.create({
    data: { clinicId: CENTRO, columnId: colA, name, channel: "web", tags: [TAG], ...extra } as never,
    select: { id: true },
  });
  leads.push(l.id);
  return l.id;
}

async function flow(data: { trigger: unknown; steps?: unknown[]; graph?: unknown; status?: string; allowReentry?: boolean }) {
  const f = await prisma.crmFlow.create({
    data: {
      clinicId: CENTRO,
      name: "Prueba",
      status: data.status ?? "active",
      trigger: data.trigger as never,
      steps: (data.steps ?? []) as never,
      graph: (data.graph ?? undefined) as never,
      allowReentry: data.allowReentry ?? false,
      updatedBy: adminId,
    },
    select: { id: true },
  });
  flows.push(f.id);
  return f.id;
}

/** Deja la espera vencida, como si hubiera pasado el tiempo, y corre el cron. */
async function timePasses(runId: string) {
  await prisma.crmFlowRun.update({ where: { id: runId }, data: { nextAt: new Date(Date.now() - 1000) } });
  await FlowEngine.runDue();
}

/** Solo los flujos de esta prueba: los demás activos de la sede quedan en pausa mientras corre. */
async function onlyOurFlows<T>(fn: () => Promise<T>) {
  const others = await prisma.crmFlow.findMany({ where: { clinicId: CENTRO, status: "active", id: { notIn: flows } }, select: { id: true } });
  await prisma.crmFlow.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "paused" } });
  try {
    return await fn();
  } finally {
    await prisma.crmFlow.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "active" } });
  }
}

test("interesado nuevo: etiqueta, espera, y al vencer la espera lo mueve y sube la prioridad", async () => {
  await onlyOurFlows(async () => {
    const f = await flow({
      trigger: { type: "lead_created", channel: "web" },
      steps: [
        { type: "tag", tag: "bienvenida" },
        { type: "wait", amount: 1, unit: "hours" },
        { type: "move", columnId: colB },
        { type: "priority", priority: "high" },
      ],
    });
    const id = await lead("Ana Prueba");
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "web" }, id);

    let run = await prisma.crmFlowRun.findFirstOrThrow({ where: { flowId: f, leadId: id } });
    assert.equal(run.status, "waiting");
    assert.ok(run.nextAt && run.nextAt.getTime() > Date.now() + 50 * 60_000, "espera cerca de una hora");
    const l = await prisma.crmLead.findUniqueOrThrow({ where: { id }, select: { tags: true, columnId: true } });
    assert.ok((l.tags as string[]).includes("bienvenida"));
    assert.equal(l.columnId, colA, "todavía no se mueve");

    await timePasses(run.id);
    run = await prisma.crmFlowRun.findFirstOrThrow({ where: { id: run.id } });
    assert.equal(run.status, "done");
    const moved = await prisma.crmLead.findUniqueOrThrow({ where: { id }, select: { columnId: true, priority: true } });
    assert.equal(moved.columnId, colB);
    assert.equal(moved.priority, "high");
    const stats = await prisma.crmFlow.findUniqueOrThrow({ where: { id: f }, select: { enrolled: true, completed: true, failed: true } });
    assert.deepEqual(stats, { enrolled: 1, completed: 1, failed: 0 });

    // El mismo evento no lo vuelve a inscribir (sin reingreso).
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "web" }, id);
    assert.equal(await prisma.crmFlowRun.count({ where: { flowId: f, leadId: id } }), 1);

    // Otro canal no coincide con el disparador.
    const otro = await lead("Bruno Prueba", { channel: "instagram" });
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "instagram" }, otro);
    assert.equal(await prisma.crmFlowRun.count({ where: { flowId: f, leadId: otro } }), 0);
  });
});

test("condición en el lienzo: sigue por Sí o por No según la etiqueta", async () => {
  await onlyOurFlows(async () => {
    const f = await flow({
      trigger: { type: "tag_added", tag: "evaluar" },
      graph: {
        nodes: [
          { id: "trigger", kind: "trigger", x: 0, y: 0 },
          { id: "c1", kind: "condition", x: 0, y: 150, cond: { field: "tag", op: "is", value: "vip" } },
          { id: "si", kind: "step", x: -150, y: 300, step: { type: "priority", priority: "urgent" } },
          { id: "no", kind: "step", x: 150, y: 300, step: { type: "priority", priority: "low" } },
        ],
        edges: [
          { id: "e1", source: "trigger", target: "c1", port: "next" },
          { id: "e2", source: "c1", target: "si", port: "yes" },
          { id: "e3", source: "c1", target: "no", port: "no" },
        ],
      },
    });
    const vip = await lead("Carla Vip", { tags: [TAG, "vip"] });
    const normal = await lead("Diego Normal");
    await FlowEngine.emit(CENTRO, { type: "tag_added", tag: "Evaluar" }, vip);
    await FlowEngine.emit(CENTRO, { type: "tag_added", tag: "evaluar" }, normal);
    assert.equal((await prisma.crmLead.findUniqueOrThrow({ where: { id: vip }, select: { priority: true } })).priority, "urgent");
    assert.equal((await prisma.crmLead.findUniqueOrThrow({ where: { id: normal }, select: { priority: true } })).priority, "low");
    assert.equal(await prisma.crmFlowRun.count({ where: { flowId: f, status: "done" } }), 2);
  });
});

test("un webhook a la red interna no se llama: el paso falla y queda en el historial", async () => {
  await onlyOurFlows(async () => {
    const f = await flow({ trigger: { type: "lead_created" }, steps: [{ type: "webhook", url: "https://127.0.0.1/hook" }] });
    const id = await lead("Elena Prueba");
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "web" }, id);
    const run = await prisma.crmFlowRun.findFirstOrThrow({ where: { flowId: f, leadId: id } });
    assert.equal(run.status, "failed");
    const log = run.log as Array<{ ok: boolean; note: string }>;
    assert.equal(log.at(-1)?.ok, false);
    assert.equal((await prisma.crmFlow.findUniqueOrThrow({ where: { id: f }, select: { failed: true } })).failed, 1);
  });
});

test("si el interesado se vuelve paciente mientras espera, el flujo termina sin hacer lo que faltaba", async () => {
  await onlyOurFlows(async () => {
    const f = await flow({ trigger: { type: "lead_created" }, steps: [{ type: "wait", amount: 2, unit: "days" }, { type: "priority", priority: "urgent" }] });
    const id = await lead("Fernanda Prueba");
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "web" }, id);
    const run = await prisma.crmFlowRun.findFirstOrThrow({ where: { flowId: f, leadId: id } });
    await prisma.crmLead.update({ where: { id }, data: { converted: true } });
    await timePasses(run.id);
    assert.equal((await prisma.crmFlowRun.findUniqueOrThrow({ where: { id: run.id } })).status, "cancelled");
    assert.notEqual((await prisma.crmLead.findUniqueOrThrow({ where: { id }, select: { priority: true } })).priority, "urgent");
  });
});

test("en pausa no avanza; detenidos: el cron inscribe una sola vez a quien lleva días sin movimiento", async () => {
  await onlyOurFlows(async () => {
    const pausado = await flow({ trigger: { type: "lead_created" }, steps: [{ type: "wait", amount: 1, unit: "hours" }, { type: "priority", priority: "urgent" }] });
    const id = await lead("Gabriel Prueba");
    await FlowEngine.emit(CENTRO, { type: "lead_created", channel: "web" }, id);
    const run = await prisma.crmFlowRun.findFirstOrThrow({ where: { flowId: pausado, leadId: id } });
    await prisma.crmFlow.update({ where: { id: pausado }, data: { status: "paused" } });
    await timePasses(run.id);
    const paused = await prisma.crmFlowRun.findUniqueOrThrow({ where: { id: run.id } });
    assert.equal(paused.status, "waiting");
    assert.ok(paused.nextAt && paused.nextAt.getTime() > Date.now() + 50 * 60_000, "se revisa de nuevo en una hora");

    // El disparador recorre todos los interesados de la sede: la condición deja actuar solo sobre los de
    // esta prueba (a los demás los inscribe y termina sin hacer nada; esas inscripciones se borran al final).
    const detenidos = await flow({
      trigger: { type: "lead_idle", days: 7 },
      graph: {
        nodes: [
          { id: "trigger", kind: "trigger", x: 0, y: 0 },
          { id: "c1", kind: "condition", x: 0, y: 150, cond: { field: "tag", op: "is", value: TAG } },
          { id: "t1", kind: "step", x: 0, y: 300, step: { type: "tag", tag: "reactivar" } },
        ],
        edges: [
          { id: "e1", source: "trigger", target: "c1", port: "next" },
          { id: "e2", source: "c1", target: "t1", port: "yes" },
        ],
      },
    });
    const quieto = await lead("Hilda Quieta");
    await prisma.$executeRaw`UPDATE "CrmLead" SET "updatedAt" = now() - interval '10 days' WHERE id = ${quieto}`;
    // Los demás interesados de prueba se movieron recién: no cuentan como detenidos.
    // El cron avanza de a 50 inscripciones: se corre hasta que la del interesado de prueba termine.
    for (let i = 0; i < 10; i += 1) {
      await FlowEngine.runDue();
      const mine = await prisma.crmFlowRun.findFirst({ where: { flowId: detenidos, leadId: quieto }, select: { status: true } });
      if (mine && mine.status !== "waiting") break;
    }
    await FlowEngine.runDue(); // una corrida más no lo vuelve a inscribir
    const runs = await prisma.crmFlowRun.findMany({ where: { flowId: detenidos, leadId: { in: leads } }, select: { leadId: true, status: true } });
    assert.deepEqual(runs.map((r) => [r.leadId, r.status]), [[quieto, "done"]]);
    const tags = (await prisma.crmLead.findUniqueOrThrow({ where: { id: quieto }, select: { tags: true } })).tags as string[];
    assert.ok(tags.includes("reactivar"));
  });
});
