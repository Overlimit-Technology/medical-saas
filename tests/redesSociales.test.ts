/** F-047 con la base local: permisos, otra sede, recordatorio en Tareas y «Ya la publiqué». */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chileDateString } from "../src/lib/chileTime";
import { prisma } from "../src/lib/prisma";
import type { SessionContext } from "../src/server/auth/requireSession";
import { SocialPostsService as S } from "../src/server/crm/SocialPostsService";

const tag = `prueba-redes-${Date.now()}`;
let admin: SessionContext;
let other: SessionContext;
const today = chileDateString(new Date());
const post = (extra: object = {}) => ({ text: `${tag} hola`, networks: ["instagram"], imageUrl: null, when: `${today}T10:00`, ...extra });
const tasks = (id: string) => prisma.task.findMany({ where: { dedupeKey: { startsWith: `REDES:${id}:` } }, orderBy: { createdAt: "asc" } });

before(async () => {
  const members = await prisma.clinicMembership.findMany({ where: { status: "ACTIVE", user: { email: "admin@medigest.cl" } }, select: { clinicId: true, userId: true }, orderBy: { clinicId: "asc" } });
  assert.ok(members.length >= 2, "hacen falta dos sedes locales");
  const make = (m: (typeof members)[number]) => ({ userId: m.userId, clinicId: m.clinicId, role: "ADMIN", permissions: [], isSuperAdmin: false }) as unknown as SessionContext;
  admin = make(members[0]);
  other = make(members[1]);
});
after(async () => {
  const mine = await prisma.socialPost.findMany({ where: { text: { startsWith: tag } }, select: { id: true } });
  for (const { id } of mine) await prisma.task.deleteMany({ where: { dedupeKey: { startsWith: `REDES:${id}:` } } });
  await prisma.socialPost.deleteMany({ where: { text: { startsWith: tag } } });
  await prisma.$disconnect();
});

test("lo de hoy crea una tarea para quien lo preparó y se cierra al publicar", async () => {
  const p = await S.create(admin, post());
  let t = await tasks(p.id);
  assert.equal(t.length, 1);
  assert.equal(t[0].status, "OPEN");
  assert.equal(t[0].assignedToUserId, admin.userId);
  assert.match(t[0].title, /^Publicar en Instagram · /);
  assert.ok((await S.setPublished(admin, p.id, true)).publishedAt);
  t = await tasks(p.id);
  assert.equal(t[0].status, "DONE");
  await assert.rejects(S.update(admin, p.id, post()), /Ya está publicada/);
});

test("cambiarla de día cierra la tarea; una idea sin fecha no crea ninguna", async () => {
  const p = await S.create(admin, post());
  await S.update(admin, p.id, post({ when: "2035-01-10T10:00" }));
  assert.deepEqual((await tasks(p.id)).map((t) => t.status), ["DONE"]);
  const idea = await S.create(admin, post({ when: null }));
  assert.equal((await tasks(idea.id)).length, 0);
});

test("otra sede no la ve ni la cambia, y sin permiso no se prepara nada", async () => {
  const p = await S.create(admin, post({ when: null }));
  assert.ok((await S.list(admin)).some((x) => x.id === p.id));
  assert.ok(!(await S.list(other)).some((x) => x.id === p.id));
  await assert.rejects(S.remove(other, p.id), /ya no existe/);
  await assert.rejects(S.create({ ...admin, role: "SECRETARY", permissions: ["LEADS"] } as SessionContext, post()), /Acceso denegado/);
  await S.remove(admin, p.id);
  assert.ok(!(await S.list(admin)).some((x) => x.id === p.id));
});
