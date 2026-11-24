"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge, EmptyState } from "../../SuperAdminPrimitives";
import { btnGhost } from "../../dashboard/ui";
import ResetPasswordDialog from "../dialogs/ResetPasswordDialog";
import { Panel, tableHead, td, th } from "../GestionUi";
import { ROLE_LABEL, USER_STATUS_LABEL, chileDateTime } from "../labels";

export type ClientUser = {
  id: string;
  email: string;
  role: string;
  status: string;
  name: string;
  lastLoginAt: string | null;
};

// Pestana Usuarios: equipo del cliente (sin super admins) con su ultimo acceso y "Restablecer clave".
export default function ClientUsersTab({
  clinic,
  users,
  maxUsers,
}: {
  clinic: { id: string; name: string };
  users: ClientUser[];
  maxUsers: number | null;
}) {
  const [resetFor, setResetFor] = useState<ClientUser | null>(null);
  const active = users.filter((u) => u.status === "ACTIVE").length;

  return (
    <Panel
      title={`Usuarios del cliente · ${maxUsers !== null ? `${active} de ${maxUsers}` : `${active} activos`}`}
      description="Para crear, editar o desactivar usuarios usa la sección Usuarios de la plataforma."
      actions={
        <Link href={`/super-admin/usuarios?clinicId=${encodeURIComponent(clinic.id)}`} className={btnGhost}>
          Gestionar usuarios
        </Link>
      }
    >
      {users.length === 0 ? (
        <EmptyState title="Este cliente no tiene usuarios activos" />
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Usuarios de {clinic.name}</caption>
            <thead className={tableHead}>
              <tr>
                <th scope="col" className={th}>Nombre</th>
                <th scope="col" className={th}>Rol</th>
                <th scope="col" className={th}>Último acceso</th>
                <th scope="col" className={`${th} text-right`}>Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className={td}>
                    <span className="block font-medium text-ink">{u.name || u.email}</span>
                    <span className="block text-xs text-ink-2">{u.email}</span>
                  </td>
                  <td className={td}>
                    {ROLE_LABEL[u.role] ?? u.role}
                    {u.status !== "ACTIVE" && (
                      <span className="ml-2">
                        <Badge tone="amber">{USER_STATUS_LABEL[u.status] ?? u.status}</Badge>
                      </span>
                    )}
                  </td>
                  <td className={td}>{u.lastLoginAt ? chileDateTime(u.lastLoginAt) : <span className="text-ink-3">Nunca</span>}</td>
                  <td className={`${td} text-right`}>
                    <button type="button" className={btnGhost} onClick={() => setResetFor(u)}>
                      Restablecer clave
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {resetFor && (
        <ResetPasswordDialog
          clinic={clinic}
          user={{ id: resetFor.id, name: resetFor.name, email: resetFor.email }}
          onClose={() => setResetFor(null)}
        />
      )}
    </Panel>
  );
}
