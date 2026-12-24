// Rediseño fase 2: menú lateral a gusto (fijar, ocultar, ordenar) y lista única de pantallas.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { DESTINATION_BY_HREF, canOpenDestination, currentHref, destinationsFor, searchDestinations } from "../src/lib/destinations";
import { EMPTY_MENU, MAX_PINNED, applyOrder, buildMenu, moveModule, movePinned, profileMenu, readMenu, toggleHidden, togglePin, type MenuView } from "../src/lib/menu";
import { ICON_LIBRARY } from "../src/presentation/dashboard/custom/iconLibrary";
import { libraryIcon } from "../src/lib/destinations";
import { SCREEN_ICONS } from "../src/presentation/shell/screenIcons";

const admin = { role: "ADMIN", permissions: [] as string[] };
const recepcion = { role: "SECRETARY", permissions: ["AGENDA", "PATIENTS", "CHAT", "CAJA", "TAREAS"] };
const keys = (v: MenuView) => v.sections.flatMap((s) => s.items.map((m) => m.key));

test("cada pantalla de la lista existe, tiene ícono y no se repite", () => {
  const all = Array.from(DESTINATION_BY_HREF.values());
  assert.ok(all.length >= 55, `${all.length} pantallas`);
  for (const d of all) {
    const path = d.href.split("?")[0];
    const direct = existsSync(`src/app/(app)${path}/page.tsx`);
    const panel = path.startsWith("/configuracion/") && existsSync("src/app/(app)/configuracion/[ajuste]/page.tsx");
    assert.ok(direct || panel, `${d.href} no tiene pantalla`);
    assert.ok(ICON_LIBRARY[libraryIcon(d.icon)], `${d.href}: el ícono ${d.icon} no está en la biblioteca del panel`);
    assert.ok(SCREEN_ICONS[d.icon], `${d.href} usa el ícono ${d.icon}, que no está importado`);
  }
});

test("las direcciones viejas del acceso directo llevan a pantallas que existen", () => {
  for (const old of ["/patients", "/treatments", "/boxes", "/notifications", "/portal-paciente", "/clinic-dashboard/clinica"])
    assert.ok(DESTINATION_BY_HREF.has(currentHref(old)) || existsSync(`src/app/(app)${currentHref(old)}/page.tsx`), old);
  assert.equal(currentHref("/agenda"), "/agenda");
});

test("recepción no puede fijar lo que no puede abrir, y lo guardado sin permiso no aparece", () => {
  assert.equal(canOpenDestination("/liquidaciones", recepcion), false);
  assert.equal(canOpenDestination("/configuracion/pagos", recepcion), false);
  assert.ok(!destinationsFor(recepcion).some((d) => d.href === "/tareas/solicitudes"));
  assert.deepEqual(buildMenu(recepcion, { ...EMPTY_MENU, pinned: ["/liquidaciones", "/caja/historial"] }).pinned.map((p) => p.href), ["/caja/historial"]);
});

test("fijar una sección la mueve arriba sin repetirla; quitarla la devuelve", () => {
  const on = togglePin(EMPTY_MENU, "/inventario");
  const v = buildMenu(admin, on);
  assert.deepEqual(v.pinned.map((p) => p.href), ["/inventario"]);
  assert.ok(!keys(v).includes("inventario"));
  assert.ok(keys(buildMenu(admin, togglePin(on, "/inventario"))).includes("inventario"));
  // Fijar algo oculto lo muestra.
  assert.deepEqual(togglePin(toggleHidden(EMPTY_MENU, "inventario"), "/inventario").hidden, []);
});

test("Inicio y Configuración no se pueden ocultar", () => {
  assert.equal(toggleHidden(EMPTY_MENU, "inicio"), EMPTY_MENU);
  assert.equal(toggleHidden(EMPTY_MENU, "configuracion"), EMPTY_MENU);
  assert.deepEqual(readMenu({ version: 1, pinned: [], hidden: ["inicio", "configuracion", "caja"], order: [] })?.hidden, ["caja"]);
  assert.equal(buildMenu(admin, { ...EMPTY_MENU, hidden: ["inicio", "configuracion"] }).settings?.key, "configuracion");
});

test("Configuración va fija al pie: una sola vez, aunque alguien la hubiera fijado arriba", () => {
  const v = buildMenu(admin, readMenu({ version: 1, pinned: ["/configuracion", "/caja"], hidden: [], order: [] })!);
  assert.equal(v.settings?.href, "/configuracion");
  assert.deepEqual(v.pinned.map((p) => p.href), ["/caja"]);
  assert.ok(!keys(v).some((k) => k === "configuracion" || k === "crmAjustes"));
  assert.equal(buildMenu({ role: "SECRETARY", permissions: ["AGENDA"] }, EMPTY_MENU).settings, null);
});

test("Incidentes no va en el menú, pero se puede fijar", () => {
  assert.ok(!keys(buildMenu(admin, EMPTY_MENU)).includes("eventosAdversos"));
  assert.deepEqual(buildMenu(admin, togglePin(EMPTY_MENU, "/eventos-adversos")).pinned.map((p) => p.href), ["/eventos-adversos"]);
});

test("ordenar mueve dentro del grupo y un ítem nuevo entra junto a su vecino", () => {
  const before = keys(buildMenu(admin, EMPTY_MENU));
  const moved = moveModule(admin, EMPTY_MENU, "tareas", "agenda");
  const after = keys(buildMenu(admin, moved));
  assert.ok(after.indexOf("tareas") < after.indexOf("agenda"));
  assert.equal(after.length, before.length);
  assert.equal(moveModule(admin, EMPTY_MENU, "tareas", "reportes"), EMPTY_MENU);
  const items = (["inicio", "agenda", "caja", "tareas"] as const).map((key) => ({ key }));
  assert.deepEqual(applyOrder(items, ["tareas", "agenda", "inicio"]).map((i) => i.key), ["tareas", "agenda", "caja", "inicio"]);
  assert.deepEqual(movePinned({ ...EMPTY_MENU, pinned: ["/caja", "/agenda", "/chat"] }, "/chat", "/caja").pinned, ["/chat", "/caja", "/agenda"]);
});

test("leer un menú guardado descarta basura, repetidos y lo que pasa del máximo", () => {
  assert.equal(readMenu(null), null);
  assert.equal(readMenu({ version: 2 }), null);
  const r = readMenu({ version: 1, pinned: ["https://malo.cl", "//malo.cl", "/caja", "/caja"], hidden: ["nada"], order: ["caja", "caja"] })!;
  assert.deepEqual(r, { version: 1, pinned: ["/caja"], hidden: [], order: ["caja"] });
  const many = Array.from(DESTINATION_BY_HREF.keys());
  assert.equal(readMenu({ version: 1, pinned: many.slice(0, 40), hidden: [], order: [] })!.pinned.length, MAX_PINNED);
});

test("el menú inicial del cargo junta lo oculto de siempre con los accesos fijados", () => {
  const m = profileMenu({ hiddenModules: ["caja", "inicio"], menuLayout: { version: 1, pinned: ["/caja/gastos"], hidden: [], order: [] } });
  assert.deepEqual(m.hidden, ["caja"]);
  assert.deepEqual(m.pinned, ["/caja/gastos"]);
  assert.equal(profileMenu(null), EMPTY_MENU);
});

test("la búsqueda ignora tildes y encuentra por palabras de siempre", () => {
  const list = destinationsFor(admin);
  assert.ok(searchDestinations(list, "conciliacion").some((d) => d.href === "/caja/conciliacion"));
  assert.ok(searchDestinations(list, "nueva cita").some((d) => d.href === "/agenda?nuevo=1"));
});
