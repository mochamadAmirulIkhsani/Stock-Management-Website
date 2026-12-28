"use client";

import { Lock, RotateCcw, Save, Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import type { PermissionCode } from "@/lib/rbac";
import type { PermissionGroup, RoleSummary } from "@/lib/roles";

interface PermissionMatrixClientProps {
  initialRoles: RoleSummary[];
  groups: PermissionGroup[];
  canManage: boolean;
  isSuperAdmin: boolean;
  actorPermissions: PermissionCode[];
  initialFocusRoleSlug: string | null;
}

function buildPermMap(roleList: RoleSummary[]): Record<number, Set<PermissionCode>> {
  const map: Record<number, Set<PermissionCode>> = {};
  for (const r of roleList) {
    map[r.id] = new Set(r.permissions);
  }
  return map;
}

function setsEqual(a: Set<PermissionCode>, b: Set<PermissionCode>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

export function PermissionMatrixClient({
  initialRoles,
  groups,
  canManage,
  isSuperAdmin,
  actorPermissions,
  initialFocusRoleSlug,
}: PermissionMatrixClientProps) {
  const [roleList, setRoleList] = useState<RoleSummary[]>(initialRoles);
  const [savedMap, setSavedMap] = useState<Record<number, Set<PermissionCode>>>(
    () => buildPermMap(initialRoles)
  );
  const [draftMap, setDraftMap] = useState<Record<number, Set<PermissionCode>>>(
    () => buildPermMap(initialRoles)
  );
  const [filter, setFilter] = useState("");
  const [busyRoleId, setBusyRoleId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const actorPermSet = useMemo(
    () => new Set<PermissionCode>(actorPermissions),
    [actorPermissions]
  );

  function canToggleCell(role: RoleSummary, code: PermissionCode): boolean {
    if (!canManage) return false;
    if (role.isWildcard) return false;
    if (!isSuperAdmin && !actorPermSet.has(code)) return false;
    return true;
  }

  function toggleCell(role: RoleSummary, code: PermissionCode) {
    if (!canToggleCell(role, code)) return;
    setError(null);
    setSuccess(null);
    setDraftMap((prev) => {
      const current = new Set(prev[role.id] ?? []);
      if (current.has(code)) {
        current.delete(code);
      } else {
        current.add(code);
      }
      return { ...prev, [role.id]: current };
    });
  }

  function isRoleDirty(role: RoleSummary): boolean {
    if (role.isWildcard) return false;
    const saved = savedMap[role.id] ?? new Set<PermissionCode>();
    const draft = draftMap[role.id] ?? new Set<PermissionCode>();
    return !setsEqual(saved, draft);
  }

  async function handleSaveRole(role: RoleSummary) {
    setError(null);
    setSuccess(null);
    setBusyRoleId(role.id);
    try {
      const permissionsToSave = Array.from(draftMap[role.id] ?? []);
      const res = await fetch(`/api/roles/${role.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissions: permissionsToSave }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        role?: RoleSummary;
      };
      if (!res.ok || !data.role) {
        setError(data.error ?? `Gagal menyimpan hak akses untuk ${role.name}.`);
        return;
      }

      const updatedRole = data.role;
      setRoleList((prev) =>
        prev.map((r) => (r.id === updatedRole.id ? updatedRole : r))
      );
      setSavedMap((prev) => ({
        ...prev,
        [updatedRole.id]: new Set(updatedRole.permissions),
      }));
      setDraftMap((prev) => ({
        ...prev,
        [updatedRole.id]: new Set(updatedRole.permissions),
      }));
      setSuccess(
        `Hak akses peran '${updatedRole.name}' disimpan dan langsung berlaku pada permintaan berikutnya.`
      );
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setBusyRoleId(null);
    }
  }

  async function handleResetRole(role: RoleSummary) {
    if (
      !window.confirm(
        `Reset semua hak akses peran sistem '${role.name}' ke pengaturan bawaan?`
      )
    ) {
      return;
    }

    setError(null);
    setSuccess(null);
    setBusyRoleId(role.id);
    try {
      const res = await fetch(`/api/roles/${role.id}/reset`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        role?: RoleSummary;
      };
      if (!res.ok || !data.role) {
        setError(data.error ?? `Gagal mereset peran '${role.name}'.`);
        return;
      }

      const updatedRole = data.role;
      setRoleList((prev) =>
        prev.map((r) => (r.id === updatedRole.id ? updatedRole : r))
      );
      setSavedMap((prev) => ({
        ...prev,
        [updatedRole.id]: new Set(updatedRole.permissions),
      }));
      setDraftMap((prev) => ({
        ...prev,
        [updatedRole.id]: new Set(updatedRole.permissions),
      }));
      setSuccess(
        `Hak akses peran '${updatedRole.name}' dikembalikan ke pengaturan bawaan.`
      );
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setBusyRoleId(null);
    }
  }

  const filteredGroups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => {
        if (g.module.toLowerCase().includes(q)) return g;
        return {
          ...g,
          permissions: g.permissions.filter(
            (p) =>
              p.code.toLowerCase().includes(q) ||
              p.description.toLowerCase().includes(q)
          ),
        };
      })
      .filter((g) => g.permissions.length > 0);
  }, [groups, filter]);

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-xl border border-[#32D74B]/40 bg-[#32D74B]/10 px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      {/* Filter & Legend Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98989D]" />
          <input
            type="search"
            placeholder="Filter modul atau kode hak akses..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-9 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] pr-3 pl-9 text-sm text-white placeholder-[#636366] outline-none focus:border-[#00E5FF]"
          />
        </div>

        <p className="text-xs text-[#98989D]">
          <Lock className="mr-1 inline h-3.5 w-3.5 text-[#00E5FF]" />
          <strong className="text-white">Super Admin</strong> selalu dicentang
          dan terkunci (akses wildcard implisit). Perubahan hak akses langsung
          berlaku tanpa logout.
        </p>
      </div>

      {/* Matrix Table */}
      <div className="overflow-hidden rounded-xl border border-[#2C2C2E] bg-[#1E1E1E]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#2C2C2E] bg-[#18181A]">
                <th className="sticky left-0 z-20 min-w-[260px] border-r border-[#2C2C2E] bg-[#18181A] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#98989D]">
                  Modul &amp; Hak Akses
                </th>
                {roleList.map((role) => {
                  const dirty = isRoleDirty(role);
                  const isBusy = busyRoleId === role.id;
                  const focused = initialFocusRoleSlug === role.slug;
                  return (
                    <th
                      key={role.id}
                      data-role-column={role.slug}
                      className={`min-w-[140px] border-r border-[#2C2C2E] px-3 py-3 text-center align-top last:border-r-0 ${
                        focused ? "bg-[#00E5FF]/5" : ""
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1.5">
                        <span className="text-xs font-semibold text-white">
                          {role.name}
                        </span>
                        {role.isWildcard ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2 py-0.5 text-[10px] font-medium text-[#00E5FF]">
                            <Lock className="h-2.5 w-2.5" />
                            Wildcard
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-[#98989D]">
                            {(draftMap[role.id]?.size ?? 0)} aktif
                          </span>
                        )}

                        {canManage && !role.isWildcard && (
                          <div className="mt-1 flex flex-wrap justify-center gap-1">
                            <button
                              type="button"
                              disabled={!dirty || isBusy}
                              onClick={() => handleSaveRole(role)}
                              className="inline-flex h-7 items-center gap-1 rounded bg-[#00E5FF] px-2 text-[11px] font-semibold text-[#121212] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Save className="h-3 w-3" />
                              <span>Simpan</span>
                            </button>
                            {role.isSystem && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleResetRole(role)}
                                title={`Reset ${role.name} ke default`}
                                className="inline-flex h-7 items-center gap-1 rounded border border-amber-400/30 bg-amber-400/10 px-2 text-[11px] font-medium text-amber-300 hover:bg-amber-400/20 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Reset</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-[#2C2C2E]">
              {filteredGroups.map((group) => (
                <Fragment key={group.module}>
                  <tr className="bg-[#161618]">
                    <td
                      colSpan={roleList.length + 1}
                      className="px-4 py-2 text-xs font-semibold tracking-wide text-[#00E5FF]"
                    >
                      {group.module}
                    </td>
                  </tr>

                  {group.permissions.map((perm) => (
                    <tr
                      key={perm.code}
                      className="transition-colors hover:bg-[#252525]/50"
                    >
                      <td className="sticky left-0 z-10 border-r border-[#2C2C2E] bg-[#1E1E1E] px-4 py-2.5">
                        <div className="font-mono text-xs text-white">
                          {perm.code}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#98989D]">
                          {perm.description}
                        </div>
                      </td>

                      {roleList.map((role) => {
                        const checked = role.isWildcard
                          ? true
                          : (draftMap[role.id]?.has(perm.code) ?? false);
                        const editable = canToggleCell(role, perm.code);
                        const focused = initialFocusRoleSlug === role.slug;
                        return (
                          <td
                            key={role.id}
                            className={`border-r border-[#2C2C2E] px-3 py-2.5 text-center last:border-r-0 ${
                              focused ? "bg-[#00E5FF]/5" : ""
                            }`}
                          >
                            <input
                              type="checkbox"
                              aria-label={`${role.name} - ${perm.code}`}
                              checked={checked}
                              disabled={!editable}
                              onChange={() => toggleCell(role, perm.code)}
                              className={`h-4 w-4 rounded border-[#2C2C2E] bg-[#121212] accent-[#00E5FF] ${
                                editable
                                  ? "cursor-pointer"
                                  : "cursor-not-allowed opacity-60"
                              }`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
