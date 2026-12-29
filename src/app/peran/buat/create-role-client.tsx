"use client";

import { CheckSquare, Lock, Search, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import type { PermissionCode } from "@/lib/rbac";
import type { PermissionGroup } from "@/lib/roles";

function clientSlugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

interface CreateRoleClientProps {
  groups: PermissionGroup[];
  actorPermissions: PermissionCode[];
  isSuperAdmin: boolean;
}

export function CreateRoleClient({
  groups,
  actorPermissions,
  isSuperAdmin,
}: CreateRoleClientProps) {
  const router = useRouter();
  const actorPermSet = useMemo(
    () => new Set<PermissionCode>(actorPermissions),
    [actorPermissions]
  );

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<PermissionCode>>(
    () => new Set<PermissionCode>(["beranda:view"])
  );
  const [filter, setFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    if (!slugManuallyEdited) {
      setSlug(clientSlugify(value));
    }
  }

  function handleSlugChange(value: string) {
    setSlugManuallyEdited(true);
    setSlug(value);
  }

  function canGrant(code: PermissionCode): boolean {
    return isSuperAdmin || actorPermSet.has(code);
  }

  function togglePermission(code: PermissionCode) {
    if (!canGrant(code)) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      return next;
    });
  }

  function toggleModuleAll(group: PermissionGroup) {
    const grantable = group.permissions
      .map((p) => p.code)
      .filter((code) => canGrant(code));
    if (grantable.length === 0) return;

    const allSelected = grantable.every((code) => selected.has(code));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const code of grantable) {
        if (allSelected) {
          next.delete(code);
        } else {
          next.add(code);
        }
      }
      return next;
    });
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

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug: slug.trim() || undefined,
          description: description.trim() || undefined,
          permissions: Array.from(selected),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Gagal membuat peran baru.");
        return;
      }

      router.push("/peran");
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 px-4 py-3 text-sm text-[#FF453A]"
        >
          {error}
        </div>
      )}

      {/* Role Identity Card */}
      <section className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <h2 className="text-base font-semibold text-white">Identitas Peran</h2>
        <p className="mt-1 text-xs text-[#98989D]">
          Nama dan slug peran harus unik di seluruh instansi.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="role-name"
              className="mb-1.5 block text-xs font-medium text-[#98989D]"
            >
              Nama Peran <span className="text-[#FF453A]">*</span>
            </label>
            <input
              id="role-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              placeholder="Contoh: Auditor Stok"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 text-sm text-white placeholder-[#636366] outline-none focus:border-[#00E5FF]"
            />
          </div>

          <div>
            <label
              htmlFor="role-slug"
              className="mb-1.5 block text-xs font-medium text-[#98989D]"
            >
              Slug Peran
            </label>
            <input
              id="role-slug"
              type="text"
              minLength={2}
              maxLength={60}
              placeholder="auditor_stok"
              value={slug}
              onChange={(e) => handleSlugChange(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 font-mono text-sm text-white placeholder-[#636366] outline-none focus:border-[#00E5FF]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="role-description"
              className="mb-1.5 block text-xs font-medium text-[#98989D]"
            >
              Deskripsi
            </label>
            <textarea
              id="role-description"
              rows={2}
              maxLength={300}
              placeholder="Ringkasan tanggung jawab peran ini (opsional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[#2C2C2E] bg-[#121212] p-3 text-sm text-white placeholder-[#636366] outline-none focus:border-[#00E5FF]"
            />
          </div>
        </div>
      </section>

      {/* Permission Selector Card */}
      <section className="rounded-xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              Pilih Hak Akses
            </h2>
            <p className="mt-1 text-xs text-[#98989D]">
              Terpilih:{" "}
              <strong className="font-mono text-[#00E5FF]">
                {selected.size}
              </strong>{" "}
              hak akses
              {!isSuperAdmin &&
                " · Anda hanya dapat memberikan hak akses yang Anda miliki."}
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#98989D]" />
            <input
              type="search"
              placeholder="Cari modul atau hak akses..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#2C2C2E] bg-[#121212] pr-3 pl-9 text-sm text-white placeholder-[#636366] outline-none focus:border-[#00E5FF]"
            />
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {filteredGroups.map((group) => {
            const grantable = group.permissions.filter((p) => canGrant(p.code));
            const allSelected =
              grantable.length > 0 &&
              grantable.every((p) => selected.has(p.code));

            return (
              <div
                key={group.module}
                className="rounded-lg border border-[#2C2C2E] bg-[#161618] p-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    {group.module}
                  </h3>
                  {grantable.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleModuleAll(group)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00E5FF] hover:underline"
                    >
                      {allSelected ? (
                        <>
                          <CheckSquare className="h-3.5 w-3.5" />
                          <span>Hapus Semua</span>
                        </>
                      ) : (
                        <>
                          <Square className="h-3.5 w-3.5" />
                          <span>Pilih Semua</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {group.permissions.map((perm) => {
                    const allowed = canGrant(perm.code);
                    const checked = selected.has(perm.code);
                    return (
                      <label
                        key={perm.code}
                        className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs transition-colors ${
                          allowed
                            ? checked
                              ? "cursor-pointer border-[#00E5FF]/40 bg-[#00E5FF]/5"
                              : "cursor-pointer border-[#2C2C2E] bg-[#1E1E1E] hover:bg-[#252525]"
                            : "cursor-not-allowed border-[#2C2C2E]/60 bg-[#121212] opacity-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!allowed}
                          onChange={() => togglePermission(perm.code)}
                          className="mt-0.5 h-4 w-4 rounded border-[#2C2C2E] bg-[#121212] accent-[#00E5FF]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 font-mono text-white">
                            {perm.code}
                            {!allowed && (
                              <Lock
                                className="h-3 w-3 text-[#98989D]"
                                aria-label="Tidak dapat diberikan"
                              />
                            )}
                          </span>
                          <span className="mt-0.5 block text-[#98989D]">
                            {perm.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="flex items-center justify-end gap-3">
        <Link
          href="/peran"
          className="inline-flex h-10 items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-4 text-sm font-medium text-[#98989D] hover:bg-[#252525] hover:text-white"
        >
          Batal
        </Link>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-10 items-center rounded-lg bg-[#00E5FF] px-5 text-sm font-semibold text-[#121212] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "Menyimpan..." : "Simpan Peran"}
        </button>
      </div>
    </form>
  );
}
