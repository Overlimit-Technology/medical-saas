'use client'

import React from 'react'
import Image from 'next/image'
import { Building2, ChevronRight, LogOut } from 'lucide-react'
import { Button, Card, EmptyState, Skeleton } from '@/presentation/ui'
import { useClinicSelectorViewModel } from './ClinicSelectorViewModel'

/**
 * Elegir la sede de trabajo (sesión 9): sistema de diseño, misma lógica.
 * Una fila por sede, grande y fácil de tocar; "Cerrar sesión" queda abajo.
 */
export default function ClinicSelector() {
  const { state, actions } = useClinicSelectorViewModel()

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Image
            src="/images/branding/Zensya.png"
            alt="Zensya"
            width={280}
            height={80}
            className="h-16 w-auto object-contain dark:brightness-0 dark:invert"
            priority
          />
        </div>

        <Card className="flex flex-col gap-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-ink">¿Dónde trabajas hoy?</h1>
            <p className="mt-1 text-sm text-ink-2">Elige la sede. Puedes cambiarla después desde el menú.</p>
          </div>

          {state.error ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
              {state.error}
            </p>
          ) : null}

          {state.loading ? (
            <div className="flex flex-col gap-3" aria-busy>
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
          ) : state.clinics.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No tienes sedes activas"
              description="Pídele al administrador de tu clínica que te asigne una."
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {state.clinics.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={state.selecting}
                    onClick={() => actions.selectClinic(c.id)}
                    className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 text-left transition hover:-translate-y-0.5 hover:border-accent hover:bg-accent-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-strong group-hover:bg-surface">
                      <Building2 className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink">{c.name}</span>
                      {c.city ? <span className="block truncate text-sm text-ink-3">{c.city}</span> : null}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-ink-3 group-hover:text-accent-strong" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {state.selecting ? <p className="text-center text-sm text-ink-3" role="status">Entrando…</p> : null}

          <Button variant="secondary" icon={LogOut} fullWidth disabled={state.selecting} onClick={() => actions.signOut()}>
            Cerrar sesión
          </Button>
        </Card>

        <p className="mt-6 text-center text-xs text-ink-3">© {new Date().getFullYear()} Zensya</p>
      </div>
    </div>
  )
}
