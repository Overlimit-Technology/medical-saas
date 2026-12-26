import type { Metadata } from "next";
import { findDeletionRequest } from "@/server/chat-meta/dataDeletion";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Eliminación de datos | Zensya",
  description: "Cómo solicitar la eliminación de tus datos en Zensya.",
};

// La política de privacidad y los términos viven en la landing (zensya.cl/legal/*); no se duplican aquí.
const LEGAL_BASE = (process.env.NEXT_PUBLIC_LEGAL_BASE_URL?.trim() || "https://zensya.cl").replace(/\/+$/, "");

function contactEmail() {
  return process.env.PRIVACY_CONTACT_EMAIL?.trim() || "privacidad@zensya.cl";
}

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: "Escríbenos",
    body: "Envía un correo al contacto de privacidad con tu nombre completo, tu RUT (o el de la clínica) y el correo o teléfono con el que usas Zensya o con el que hablaste con una clínica.",
  },
  {
    title: "Verificamos que eres tú",
    body: "Te respondemos para confirmar tu identidad. No entregamos ni borramos datos de quien no pueda acreditarse, para protegerte.",
  },
  {
    title: "Eliminamos y te confirmamos",
    body: "Borramos o anonimizamos tus datos y te enviamos una confirmación por correo. El plazo máximo es de 30 días corridos desde que verificamos tu identidad.",
  },
];

export default async function EliminacionDeDatosPage(props: { searchParams: Promise<{ codigo?: string }> }) {
  const searchParams = await props.searchParams;
  const email = contactEmail();
  const code = typeof searchParams.codigo === "string" ? searchParams.codigo.trim().toUpperCase() : "";
  const request = code ? await findDeletionRequest(code).catch(() => null) : null;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-2xl">
        <p className="text-sm font-semibold tracking-wide text-[#19b3bc]">ZENSYA</p>
        <h1 className="mt-2 text-3xl font-semibold text-slate-900">Eliminación de datos</h1>
        <p className="mt-3 text-slate-600">
          Tus datos son tuyos. Aquí te explicamos cómo pedir que los eliminemos, seas paciente, profesional o una
          clínica que usa Zensya.
        </p>

        {code && (
          <section
            className={`mt-6 rounded-2xl border px-5 py-4 text-sm ${
              request ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
            role="status"
          >
            {request ? (
              <>
                <p className="font-semibold">Recibimos tu solicitud</p>
                <p className="mt-1">
                  Código de confirmación: <span className="font-mono font-semibold">{request.code}</span>. Recibida el{" "}
                  {request.receivedAt.toLocaleDateString("es-CL", { dateStyle: "long" })}. Te contactaremos para
                  confirmar la eliminación dentro de 30 días corridos.
                </p>
              </>
            ) : (
              <p>No encontramos una solicitud con ese código. Revisa que esté completo o escríbenos a {email}.</p>
            )}
          </section>
        )}

        <section className="mt-8 rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Cómo solicitarla</h2>
          <ol className="mt-4 space-y-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#19b3bc] text-sm font-semibold text-white">
                  {index + 1}
                </span>
                <div>
                  <p className="font-medium text-slate-900">{step.title}</p>
                  <p className="text-sm text-slate-600">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <a
            href={`mailto:${email}?subject=Solicitud%20de%20eliminaci%C3%B3n%20de%20datos`}
            className="mt-6 inline-flex rounded-2xl bg-[#19b3bc] px-5 py-3 text-sm font-medium text-white hover:bg-[#159ea7]"
          >
            Escribir a {email}
          </a>
        </section>

        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            <h3 className="font-semibold text-slate-900">Qué datos eliminamos</h3>
            <p className="mt-2">
              Datos de contacto, conversaciones de WhatsApp, Messenger e Instagram guardadas en la bandeja y las
              conexiones con Meta (los tokens se borran al desconectar).
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            <h3 className="font-semibold text-slate-900">Lo que no podemos borrar</h3>
            <p className="mt-2">
              Las fichas clínicas deben conservarse por obligación legal (Ley 20.584); se mantienen reservadas y solo
              accesibles para la clínica tratante. También conservamos los registros tributarios exigidos por ley.
            </p>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          <h3 className="font-semibold text-slate-900">Si quitaste Zensya desde Facebook</h3>
          <p className="mt-2">
            Cuando eliminas la app de tu cuenta de Facebook, Meta nos avisa automáticamente y registramos la solicitud
            con un código de confirmación. Zensya no guarda datos de tu cuenta personal de Facebook; el código te
            permite consultar el estado en esta página.
          </p>
        </section>

        <p className="mt-8 text-xs text-slate-500">
          Más información:{" "}
          <a className="underline" href={`${LEGAL_BASE}/legal/privacidad`}>
            Política de privacidad
          </a>{" "}
          ·{" "}
          <a className="underline" href={`${LEGAL_BASE}/legal/terminos`}>
            Términos de servicio
          </a>
        </p>
      </div>
    </main>
  );
}
