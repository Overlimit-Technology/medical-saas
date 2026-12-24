"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input, ProgressBar } from "@/presentation/ui";
import { CopyLink, SettingCard, SettingPage, SettingWait, ToggleCard, useSetting } from "../kit";

type Portal = { enabled: boolean; slug: string | null; suggestedSlug: string; url: string | null; accounts: number; patients: number };
const pick = (j: Record<string, unknown>) => j as unknown as Portal;
/** «Mi Clínica Ñuñoa» → «mi-clinica-nunoa»: se corrige solo, sin explicar reglas. */
const clean = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);

/** Agenda y reservas › Portal del paciente: encenderlo y compartir su enlace. */
export default function PortalSettings({ canEdit }: { canEdit: boolean }) {
  return (
    <SettingPage id="portal">
      <PlanGate feature="patient_portal">
        <PortalCards canEdit={canEdit} />
      </PlanGate>
    </SettingPage>
  );
}

function PortalCards({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const { value: p, error, load, save, state } = useSetting("/api/clinic-settings/portal", pick, { reply: true });
  const [address, setAddress] = useState<string | null>(null);
  if (!p) return <SettingWait error={error} onRetry={() => void load()} />;
  const start = p.url && p.slug ? p.url.replace(p.slug, "·") : null;
  const wanted = clean(address ?? p.slug ?? p.suggestedSlug).replace(/^-|-$/g, "");

  return (
    <>
      <ToggleCard
        title="Portal encendido"
        hint={canEdit ? "Cada paciente entra con su RUT o su correo y ve sus citas, documentos y pagos." : "Solo administración puede encenderlo o apagarlo."}
        checked={p.enabled}
        disabled={!canEdit || state === "saving"}
        onChange={(enabled) => void save({ enabled }, { enabled, ...(p.slug ? {} : { slug: p.suggestedSlug }) })}
      >
        {p.enabled && p.url ? (
          <>
            <CopyLink url={p.url} message={`Aquí puedes ver tus citas y documentos: ${p.url}`} />
            <ProgressBar value={p.accounts} max={Math.max(p.patients, 1)} label="Pacientes que ya crearon su cuenta" />
          </>
        ) : null}
      </ToggleCard>
      {p.enabled ? (
        <SettingCard title="Cómo entran por primera vez">
          <ol className="flex flex-col gap-3 text-[15px] leading-relaxed text-ink">
            {["Abren el enlace y tocan «Crea tu cuenta».", "Escriben su RUT y su correo.", "Les llega un código de 6 números al correo. Lo escriben, eligen una contraseña y ya están dentro."].map((step, i) => (
              <li key={step} className="flex items-start gap-3">
                <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[14px] font-bold text-accent-strong">{i + 1}</span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <p className="text-[14.5px] leading-relaxed text-ink-2">Si ya son pacientes, su ficha tiene que tener un correo: ahí les llega el código.</p>
        </SettingCard>
      ) : null}
      {p.enabled && canEdit && p.slug ? (
        <SettingCard icon={Link2} title="Cambiar la dirección" hint="El enlace que tienes hoy dejará de funcionar. Las cuentas de tus pacientes se mantienen." action={address === null ? <Button variant="secondary" onClick={() => setAddress(p.slug)}>Cambiar</Button> : null}>
          {address !== null ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await save({}, { slug: wanted })) {
                  setAddress(null);
                  toast({ message: "Dirección cambiada. Comparte el enlace nuevo.", tone: "success" });
                }
              }}
            >
              <Field label="Nombre en el enlace" hint={start ? `Quedará así: ${start.replace("·", wanted || "tu-clinica")}` : undefined} className="max-w-[420px]">
                <Input value={address} maxLength={40} autoFocus onChange={(e) => setAddress(clean(e.target.value))} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" loading={state === "saving"} disabled={wanted.length < 3 || wanted === p.slug}>Cambiar dirección</Button>
                <Button variant="ghost" onClick={() => setAddress(null)}>Cancelar</Button>
              </div>
            </form>
          ) : null}
        </SettingCard>
      ) : null}
    </>
  );
}
