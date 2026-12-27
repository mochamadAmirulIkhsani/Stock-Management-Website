import { asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { barang, kategori, mutasiStok, roles, satuan, users } from "@/db/schema";
import {
  authErrorResponse,
  hasAnyPermission,
  hasPermission,
  requireAuth,
} from "@/lib/auth";
import { getVisibleNavigation } from "@/lib/navigation";

const MAX_ITEMS_PER_GROUP = 5;

export interface GlobalSearchItem {
  id: string;
  title: string;
  code: string;
  meta: string;
  href: string;
}

export interface GlobalSearchGroup {
  id: "barang" | "mutasi_stok" | "pengguna" | "peran" | "menu";
  label: string;
  seeAllHref?: string;
  items: GlobalSearchItem[];
}

function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function GET(req: Request) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    const pattern = rawQuery ? `%${escapeIlike(rawQuery)}%` : null;

    const db = getDb();
    const groups: GlobalSearchGroup[] = [];

    // 1. Barang (requires barang:view)
    if (hasPermission(session, "barang:view")) {
      const barangRows = await db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          sisaStok: barang.sisaStok,
          isArchived: barang.isArchived,
          satuanName: satuan.name,
          kategoriName: kategori.name,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .leftJoin(kategori, eq(barang.kategoriId, kategori.id))
        .where(
          pattern
            ? or(
                ilike(barang.kodeSku, pattern),
                ilike(barang.namaBarang, pattern)
              )
            : undefined
        )
        .orderBy(asc(barang.isArchived), asc(barang.namaBarang), asc(barang.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (barangRows.length > 0) {
        groups.push({
          id: "barang",
          label: "Barang",
          seeAllHref: rawQuery
            ? `/barang?q=${encodeURIComponent(rawQuery)}`
            : "/barang",
          items: barangRows.map((row) => ({
            id: `barang-${row.id}`,
            title: row.namaBarang,
            code: row.kodeSku,
            meta: [
              `Sisa Stok: ${Number(row.sisaStok)} ${row.satuanName}`,
              row.kategoriName,
              row.isArchived ? "Diarsipkan" : null,
            ]
              .filter(Boolean)
              .join(" · "),
            href: `/barang?q=${encodeURIComponent(row.kodeSku)}`,
          })),
        });
      }
    }

    // 2. Mutasi Stok (requires mutasi_stok:view | barang_masuk:view | barang_keluar:view)
    if (
      hasAnyPermission(session, [
        "mutasi_stok:view",
        "barang_masuk:view",
        "barang_keluar:view",
      ])
    ) {
      const mutasiRows = await db
        .select({
          id: mutasiStok.id,
          barangId: mutasiStok.barangId,
          type: mutasiStok.type,
          quantityDelta: mutasiStok.quantityDelta,
          note: mutasiStok.note,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
        })
        .from(mutasiStok)
        .innerJoin(barang, eq(mutasiStok.barangId, barang.id))
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .where(
          pattern
            ? or(
                ilike(barang.kodeSku, pattern),
                ilike(barang.namaBarang, pattern),
                ilike(mutasiStok.note, pattern),
                sql`CAST(${mutasiStok.type} AS TEXT) ILIKE ${pattern}`
              )
            : undefined
        )
        .orderBy(desc(mutasiStok.createdAt), desc(mutasiStok.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (mutasiRows.length > 0) {
        groups.push({
          id: "mutasi_stok",
          label: "Mutasi Stok",
          seeAllHref: "/inventaris/mutasi",
          items: mutasiRows.map((row) => {
            const delta = Number(row.quantityDelta);
            const deltaText = delta > 0 ? `+${delta}` : String(delta);
            return {
              id: `mutasi-${row.id}`,
              title: `${row.type} · ${row.namaBarang}`,
              code: row.kodeSku,
              meta: [
                `${deltaText} ${row.satuanName}`,
                row.note?.trim() || null,
              ]
                .filter(Boolean)
                .join(" · "),
              href: `/inventaris/mutasi?barangId=${row.barangId}`,
            };
          }),
        });
      }
    }

    // 3. Pengguna (requires pengguna:view)
    if (hasPermission(session, "pengguna:view")) {
      const userRows = await db
        .select({
          id: users.id,
          username: users.username,
          namaLengkap: users.namaLengkap,
          email: users.email,
          isActive: users.isActive,
          roleName: roles.name,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(
          pattern
            ? or(
                ilike(users.username, pattern),
                ilike(users.namaLengkap, pattern),
                ilike(users.email, pattern)
              )
            : undefined
        )
        .orderBy(asc(users.username), asc(users.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (userRows.length > 0) {
        groups.push({
          id: "pengguna",
          label: "Pengguna",
          seeAllHref: "/pengguna",
          items: userRows.map((row) => ({
            id: `pengguna-${row.id}`,
            title: row.namaLengkap?.trim() || row.username,
            code: row.username,
            meta: [
              row.email,
              row.roleName,
              row.isActive ? null : "Nonaktif",
            ]
              .filter(Boolean)
              .join(" · "),
            href: "/pengguna",
          })),
        });
      }
    }

    // 4. Peran (requires peran:view)
    if (hasPermission(session, "peran:view")) {
      const roleRows = await db
        .select({
          id: roles.id,
          slug: roles.slug,
          name: roles.name,
          description: roles.description,
          isSystem: roles.isSystem,
        })
        .from(roles)
        .where(
          pattern
            ? or(
                ilike(roles.name, pattern),
                ilike(roles.slug, pattern),
                ilike(roles.description, pattern)
              )
            : undefined
        )
        .orderBy(asc(roles.name), asc(roles.id))
        .limit(MAX_ITEMS_PER_GROUP);

      if (roleRows.length > 0) {
        groups.push({
          id: "peran",
          label: "Peran",
          seeAllHref: "/peran",
          items: roleRows.map((row) => ({
            id: `peran-${row.id}`,
            title: row.name,
            code: row.slug,
            meta: row.isSystem ? "Peran Bawaan" : "Peran Kustom",
            href: "/peran",
          })),
        });
      }
    }

    // 5. Authorized Menu Shortcuts (RBAC + Progressive Disclosure)
    const lowerQ = rawQuery.toLowerCase();
    const visibleSections = getVisibleNavigation(session);
    const menuItems: GlobalSearchItem[] = [];

    for (const section of visibleSections) {
      for (const menu of section.menus) {
        if (menu.submenus.length === 0 && menu.href) {
          if (
            !lowerQ ||
            menu.label.toLowerCase().includes(lowerQ) ||
            menu.href.toLowerCase().includes(lowerQ)
          ) {
            menuItems.push({
              id: `menu-${menu.id}`,
              title: menu.label,
              code: menu.href,
              meta: section.label,
              href: menu.href,
            });
          }
          continue;
        }

        for (const sub of menu.submenus) {
          if (
            !lowerQ ||
            sub.label.toLowerCase().includes(lowerQ) ||
            menu.label.toLowerCase().includes(lowerQ) ||
            sub.href.toLowerCase().includes(lowerQ)
          ) {
            menuItems.push({
              id: `menu-${sub.id}`,
              title: `${menu.label} → ${sub.label}`,
              code: sub.href,
              meta: section.label,
              href: sub.href,
            });
          }
        }
      }
    }

    // Self-service account routes are available to all authenticated users
    const selfServiceShortcuts: GlobalSearchItem[] = [
      {
        id: "menu-akun-profil",
        title: "Akun → Profil Saya",
        code: "/akun/profil",
        meta: "Akun Pribadi",
        href: "/akun/profil",
      },
      {
        id: "menu-akun-pengaturan",
        title: "Akun → Pengaturan Akun",
        code: "/akun/pengaturan",
        meta: "Akun Pribadi",
        href: "/akun/pengaturan",
      },
    ];
    for (const shortcut of selfServiceShortcuts) {
      if (
        !lowerQ ||
        shortcut.title.toLowerCase().includes(lowerQ) ||
        shortcut.code.toLowerCase().includes(lowerQ)
      ) {
        menuItems.push(shortcut);
      }
    }

    if (menuItems.length > 0) {
      groups.push({
        id: "menu",
        label: "Pintasan Menu / Halaman",
        items: menuItems.slice(0, MAX_ITEMS_PER_GROUP),
      });
    }

    return NextResponse.json(
      {
        query: rawQuery,
        roleName: session.roleName,
        groups,
      },
      { status: 200 }
    );
  } catch (err) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    throw err;
  }
}
