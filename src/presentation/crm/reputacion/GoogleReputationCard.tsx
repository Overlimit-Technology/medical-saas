"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Link2, LogOut, MapPin, RefreshCw, Search, Star } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { formatRating, type ReviewItem, type ReviewSource } from "@/lib/reputation/googleReviews";

export type GoogleOverview = {
  canConnect: boolean;
  placesAvailable: boolean;
  status: "DISCONNECTED" | "PENDING_LOCATION" | "CONNECTED" | "ERROR";
  legacy: boolean;
  googleEmail: string | null;
  locationTitle: string | null;
  placeName: string | null;
  lastError: string | null;
  summary: { source: ReviewSource; rating: number | null; total: number | null; newThisMonth: number | null; month: string; latest: ReviewItem[]; syncedAt: string } | null;
};

type Location = { accountName: string; accountLabel: string; locationName: string; title: string; address: string | null };
type Place = { placeId: string; name: string; address: string | null; rating: number | null; total: number | null };

const CARD = "rounded-[18px] border border-slate-200/80 bg-white/80 p-5";
const INPUT = "h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20";
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));

async function call<T>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? "No se pudo completar. Prueba de nuevo." };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

function Stars({ value }: { value: number | null }) {
  const full = Math.round(value ?? 0);
  return (
    <span className="inline-flex" aria-label={value == null ? "Sin nota" : `${formatRating(value)} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`h-3.5 w-3.5 ${n <= full ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} aria-hidden />
      ))}
    </span>
  );
}

/**
 * XC07 · Reputación en Google: nota promedio, total de reseñas, nuevas del mes y las últimas 10. Administración conecta
 * su ficha con «Conectar Google» (OAuth) o, mientras Google aprueba el acceso, elige su ficha pública (dato público).
 */
export default function GoogleReputationCard({ initial, canEdit, notice }: { initial: GoogleOverview; canEdit: boolean; notice?: { ok?: string; error?: string; choose?: boolean } }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [locations, setLocations] = useState<Location[] | null>(null);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);

  useEffect(() => {
    if (notice?.error) toast({ tone: "error", message: notice.error });
    else if (notice?.ok) toast({ tone: "success", message: "Google quedó conectado." });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aviso de la vuelta de Google, una sola vez
  }, []);

  const reload = async () => {
    const r = await call<GoogleOverview>("/api/crm/google");
    if (r.ok) setData(r.data);
    router.refresh();
  };

  const loadLocations = async () => {
    setBusy("locations");
    const r = await call<{ items: Location[] }>("/api/crm/google/locations");
    setBusy(null);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setLocations(r.data.items);
  };
  useEffect(() => {
    if (canEdit && (notice?.choose || initial.status === "PENDING_LOCATION")) void loadLocations();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, []);

  const chooseLocation = async (l: Location) => {
    setBusy("choose");
    const r = await call("/api/crm/google/locations", { json: { accountName: l.accountName, locationName: l.locationName } });
    setBusy(null);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setLocations(null);
    toast({ tone: "success", message: `Ficha «${l.title}» conectada.` });
    await reload();
  };

  const syncNow = async () => {
    setBusy("sync");
    const r = await call("/api/crm/google/sync", { json: {} });
    setBusy(null);
    if (!r.ok) {
      toast({ tone: "error", message: r.error });
      return reload();
    }
    toast({ tone: "success", message: "Reseñas al día." });
    await reload();
  };

  const disconnect = async () => {
    if (!(await confirm({ title: "Desconectar Google", message: "Zensya deja de leer las reseñas de tu ficha y se quita el permiso en Google. Puedes volver a conectar cuando quieras.", confirmLabel: "Desconectar" }))) return;
    setBusy("disconnect");
    const r = await call("/api/crm/google/disconnect", { json: {} });
    setBusy(null);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    await reload();
  };

  const searchPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("places");
    const r = await call<{ items: Place[] }>(`/api/crm/google/places?q=${encodeURIComponent(query)}`);
    setBusy(null);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setPlaces(r.data.items);
  };

  const choosePlace = async (p: Place) => {
    setBusy("place");
    const r = await call("/api/crm/google/places", { json: { placeId: p.placeId, name: p.name } });
    setBusy(null);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setPlaces(null);
    setQuery("");
    await reload();
  };

  const s = data.summary;
  const connected = data.status === "CONNECTED" || data.legacy;
  const publicOnly = s?.source === "places";

  return (
    <section className={CARD} aria-labelledby="google-rep-h">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="google-rep-h" className="font-display text-[16px] font-bold text-slate-900">
            Google
          </h2>
          <p className="mt-0.5 text-[12.5px] text-slate-500">
            {data.status === "CONNECTED" ? (
              <>
                <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-emerald-600" aria-hidden />
                Ficha «{data.locationTitle}»{data.googleEmail ? ` · ${data.googleEmail}` : ""}
              </>
            ) : data.legacy ? (
              "Conectado con la configuración anterior. Conecta Google para manejarlo desde aquí."
            ) : data.placeName ? (
              <>
                <MapPin className="mr-1 inline h-3.5 w-3.5" aria-hidden />
                {data.placeName} · dato público
              </>
            ) : (
              "Sin conectar"
            )}
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            {(connected || data.placeName) && s !== undefined ? (
              <button type="button" className={btnClass("quiet", "sm")} onClick={() => void syncNow()} disabled={busy === "sync"}>
                <RefreshCw className={`h-3.5 w-3.5 ${busy === "sync" ? "animate-spin" : ""}`} aria-hidden /> Sincronizar ahora
              </button>
            ) : null}
            {data.status === "DISCONNECTED" || data.status === "ERROR" ? (
              data.canConnect ? (
                <a className={btnClass("primary", "sm")} href="/api/crm/google/connect">
                  <Link2 className="h-3.5 w-3.5" aria-hidden /> {data.status === "ERROR" ? "Reconectar Google" : "Conectar Google"}
                </a>
              ) : null
            ) : (
              <button type="button" className={btnClass("ghost", "sm")} onClick={() => void disconnect()} disabled={busy === "disconnect"}>
                <LogOut className="h-3.5 w-3.5" aria-hidden /> Desconectar
              </button>
            )}
          </div>
        ) : null}
      </div>

      {data.lastError ? (
        <p role="alert" className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {data.lastError}
        </p>
      ) : null}

      {canEdit && locations ? (
        <div className="mt-3 rounded-xl border border-slate-200 p-3">
          <p className="text-[13px] font-semibold text-slate-800">Elige la ficha de esta sede</p>
          {locations.length ? (
            <ul className="mt-2 flex flex-col gap-1">
              {locations.map((l) => (
                <li key={l.locationName}>
                  <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-[13px] hover:bg-slate-50" onClick={() => void chooseLocation(l)} disabled={busy === "choose"}>
                    <b className="text-slate-800">{l.title}</b>
                    <span className="block text-[12px] text-slate-500">
                      {l.address ?? "Sin dirección"} · {l.accountLabel}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[12.5px] text-slate-500">Esta cuenta de Google no administra ninguna ficha. Conecta con la cuenta que administra la ficha de la sede.</p>
          )}
        </div>
      ) : null}

      {s ? (
        <div className="mt-4">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
            <div>
              <p className="font-display text-[34px] font-bold leading-none text-slate-900">{formatRating(s.rating)}</p>
              <Stars value={s.rating} />
            </div>
            <div className="text-[13px] text-slate-600">
              <p>
                <b className="text-slate-900">{s.total?.toLocaleString("es-CL") ?? "—"}</b> reseñas en total
              </p>
              <p>{s.newThisMonth == null ? "Nuevas del mes: solo con la ficha conectada" : <><b className="text-slate-900">{s.newThisMonth}</b> nuevas este mes</>}</p>
            </div>
            <p className="ml-auto text-[11.5px] text-slate-400">
              {publicOnly ? <span className="mr-2 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">Dato público</span> : null}
              Actualizado {when(s.syncedAt)}
            </p>
          </div>
          {s.latest.length ? (
            <ul className="mt-4 flex flex-col divide-y divide-slate-100">
              {s.latest.map((r) => (
                <li key={r.id} className="py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <b className="text-slate-800">{r.author}</b>
                    <Stars value={r.rating} />
                    <span className="text-slate-400">{day(r.createdAt)}</span>
                    {s.source === "business_profile" ? (
                      <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.replied ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{r.replied ? "Respondida" : "Sin responder"}</span>
                    ) : null}
                  </div>
                  {r.text ? <p className="mt-1 line-clamp-3 text-[13px] text-slate-600">{r.text}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : !locations ? (
        <p className="mt-3 text-[13px] text-slate-500">
          {canEdit ? "Conecta la ficha de Google de tu sede para ver la nota, el total y las últimas reseñas aquí y en Inicio." : "Administración aún no conecta la ficha de Google de la sede."}
        </p>
      ) : null}

      {canEdit && data.placesAvailable && data.status !== "CONNECTED" && !data.legacy ? (
        <form className="mt-4 border-t border-slate-100 pt-3" onSubmit={(e) => void searchPlaces(e)}>
          <p className="text-[12.5px] text-slate-500">
            Mientras Google aprueba la conexión, puedes mostrar la nota pública de tu ficha. Busca tu sede por nombre:
          </p>
          <div className="mt-2 flex gap-2">
            <input className={INPUT} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ej.: Clínica Kine Ñuñoa" aria-label="Nombre de la sede en Google" />
            <button type="submit" className={btnClass("quiet", "sm")} disabled={query.trim().length < 3 || busy === "places"}>
              <Search className="h-3.5 w-3.5" aria-hidden /> Buscar
            </button>
          </div>
          {places ? (
            places.length ? (
              <ul className="mt-2 flex flex-col gap-1">
                {places.map((p) => (
                  <li key={p.placeId}>
                    <button type="button" className="w-full rounded-lg px-3 py-2 text-left text-[13px] hover:bg-slate-50" onClick={() => void choosePlace(p)} disabled={busy === "place"}>
                      <b className="text-slate-800">{p.name}</b>
                      <span className="block text-[12px] text-slate-500">
                        {p.address ?? "Sin dirección"}
                        {p.rating != null ? ` · ${formatRating(p.rating)} ★ (${p.total ?? 0})` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[12.5px] text-slate-500">No encontramos lugares con ese nombre.</p>
            )
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
