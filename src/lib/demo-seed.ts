import { eq, inArray, isNotNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import {
  barang,
  kategori,
  mutasiStok,
  roles,
  satuan,
  stokGudang,
  storeSettings,
  users,
} from "@/db/schema";
import { resolveDefaultGudang } from "./mutasi-stok";
import { hashPassword } from "./password";
import { SYSTEM_ROLE_SLUGS } from "./rbac";
import { DEFAULT_INDONESIAN_SATUAN } from "./setup";

export interface DemoSeedResult {
  skipped: boolean;
  kategoriCount: number;
  barangCount: number;
  mutasiCount: number;
}

const DEMO_KATEGORI = ["Sembako", "Minuman", "Alat Tulis", "Kemasan"] as const;

const DEMO_BARANG = [
  {
    kodeSku: "DEMO-001",
    namaBarang: "Beras Pandan Wangi 5kg",
    kategori: "Sembako",
    satuan: "pcs",
    stokMinimum: "10.00",
    movements: [
      { type: "MASUK" as const, delta: 50, note: "Stok awal demo" },
      { type: "KELUAR" as const, delta: -12, note: "Pengiriman toko cabang" },
    ],
  },
  {
    kodeSku: "DEMO-002",
    namaBarang: "Minyak Goreng 2L",
    kategori: "Sembako",
    satuan: "dus",
    stokMinimum: "8.00",
    movements: [
      { type: "MASUK" as const, delta: 24, note: "Pembelian distributor" },
      { type: "KELUAR" as const, delta: -18, note: "Penjualan grosir" },
    ],
  },
  {
    kodeSku: "DEMO-003",
    namaBarang: "Air Mineral Gelas 240ml",
    kategori: "Minuman",
    satuan: "dus",
    stokMinimum: "15.00",
    movements: [
      { type: "MASUK" as const, delta: 40, note: "Restock mingguan" },
      { type: "OPNAME" as const, delta: -2, note: "Stok opname: 2 dus rusak kemasan" },
    ],
  },
  {
    kodeSku: "DEMO-004",
    namaBarang: "Pulpen Gel Hitam",
    kategori: "Alat Tulis",
    satuan: "pack",
    stokMinimum: "5.00",
    movements: [{ type: "MASUK" as const, delta: 30, note: "Stok awal alat tulis" }],
  },
  {
    kodeSku: "DEMO-005",
    namaBarang: "Plastik Packing HD 25x35",
    kategori: "Kemasan",
    satuan: "pack",
    stokMinimum: "10.00",
    movements: [
      { type: "MASUK" as const, delta: 25, note: "Stok awal kemasan" },
      { type: "KELUAR" as const, delta: -5, note: "Pemakaian gudang" },
    ],
  },
] as const;

export async function seedDemoData(connectionString?: string): Promise<DemoSeedResult> {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });

  try {
    return await db.transaction(async (tx) => {
      // Idempotency check: if demo SKUs already exist, skip without duplicating
      const existingDemo = await tx
        .select({ id: barang.id })
        .from(barang)
        .where(
          inArray(
            barang.kodeSku,
            DEMO_BARANG.map((b) => b.kodeSku)
          )
        )
        .limit(1);

      if (existingDemo.length > 0) {
        return {
          skipped: true,
          kategoriCount: 0,
          barangCount: 0,
          mutasiCount: 0,
        };
      }

      // Ensure at least one active Admin user exists for dibuat_oleh
      let [actor] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.isActive, true))
        .limit(1);

      if (!actor) {
        const [superAdminRole] = await tx
          .select({ id: roles.id })
          .from(roles)
          .where(eq(roles.slug, SYSTEM_ROLE_SLUGS.SUPER_ADMIN))
          .limit(1);

        if (!superAdminRole) {
          throw new Error(
            "Peran sistem 'Super Admin' belum tersedia. Jalankan migrasi database terlebih dahulu."
          );
        }

        const [createdAdmin] = await tx
          .insert(users)
          .values({
            username: "demo_admin",
            email: "demo-admin@example.id",
            namaLengkap: "Super Admin Demo",
            passwordHash: hashPassword("DemoAdmin123!"),
            roleId: superAdminRole.id,
            isActive: true,
            sessionVersion: 1,
          })
          .returning({ id: users.id });
        actor = createdAdmin;
      }

      const [existingSettings] = await tx
        .select({ id: storeSettings.id })
        .from(storeSettings)
        .where(isNotNull(storeSettings.setupCompletedAt))
        .limit(1);

      if (!existingSettings) {
        await tx.insert(storeSettings).values({
          businessName: "Toko Demo Nusantara",
          addressContact: "Jl. Contoh Raya No. 88, Jakarta | 0812-0000-8888",
          setupCompletedAt: new Date(),
        });
      }

      await tx
        .insert(satuan)
        .values(DEFAULT_INDONESIAN_SATUAN.map((name) => ({ name })))
        .onConflictDoNothing();

      await tx
        .insert(kategori)
        .values(DEMO_KATEGORI.map((name) => ({ name })))
        .onConflictDoNothing();

      const allSatuan = await tx.select().from(satuan);
      const allKategori = await tx.select().from(kategori);
      const satuanMap = new Map(allSatuan.map((s) => [s.name, s.id]));
      const kategoriMap = new Map(allKategori.map((k) => [k.name, k.id]));

      const defaultGudang = await resolveDefaultGudang(tx);
      let mutasiCount = 0;

      for (const item of DEMO_BARANG) {
        const satuanId = satuanMap.get(item.satuan);
        if (!satuanId) {
          throw new Error(`Satuan '${item.satuan}' tidak ditemukan.`);
        }
        const kategoriId = kategoriMap.get(item.kategori) ?? null;

        let balance = 0;
        const [createdBarang] = await tx
          .insert(barang)
          .values({
            kodeSku: item.kodeSku,
            namaBarang: item.namaBarang,
            kategoriId,
            satuanId,
            sisaStok: "0.00",
            stokMinimum: item.stokMinimum,
          })
          .returning({ id: barang.id });

        for (const move of item.movements) {
          balance += move.delta;
          await tx.insert(mutasiStok).values({
            gudangId: defaultGudang.id,
            barangId: createdBarang.id,
            type: move.type,
            quantityDelta: move.delta.toFixed(2),
            resultingBalance: balance.toFixed(2),
            note: move.note,
            dibuatOleh: actor.id,
          });
          mutasiCount += 1;
        }

        await tx
          .insert(stokGudang)
          .values({
            gudangId: defaultGudang.id,
            barangId: createdBarang.id,
            sisaStok: balance.toFixed(2),
            stokMinimum: item.stokMinimum,
            updatedAt: new Date(),
          })
          .onConflictDoNothing();

        await tx
          .update(barang)
          .set({
            sisaStok: balance.toFixed(2),
            updatedAt: new Date(),
          })
          .where(eq(barang.id, createdBarang.id));
      }

      return {
        skipped: false,
        kategoriCount: DEMO_KATEGORI.length,
        barangCount: DEMO_BARANG.length,
        mutasiCount,
      };
    });
  } finally {
    await pool.end();
  }
}
