import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  pemasok,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getBarangMasukById } from "@/lib/barang-masuk";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangMasukDetailClient } from "./barang-masuk-detail-client";

export const dynamic = "force-dynamic";

export default async function BarangMasukDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_masuk:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Barang Masuk." />
    );
  }

  const { id: rawId } = await props.params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const db = getDb();
  const [
    businessName,
    detail,
    warehouses,
    suppliers,
    locations,
    items,
    stockRows,
  ] = await Promise.all([
    getShellBusinessName(),
    getBarangMasukById(id, db),
    db
      .select({
        id: gudang.id,
        kodeGudang: gudang.kodeGudang,
        namaGudang: gudang.namaGudang,
      })
      .from(gudang)
      .where(eq(gudang.isArchived, false))
      .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
    db
      .select({
        id: pemasok.id,
        kodePemasok: pemasok.kodePemasok,
        namaPemasok: pemasok.namaPemasok,
      })
      .from(pemasok)
      .where(eq(pemasok.isArchived, false))
      .orderBy(asc(pemasok.namaPemasok), asc(pemasok.id)),
    db
      .select({
        id: lokasiGudang.id,
        gudangId: lokasiGudang.gudangId,
        kodeLokasi: lokasiGudang.kodeLokasi,
        namaLokasi: lokasiGudang.namaLokasi,
      })
      .from(lokasiGudang)
      .orderBy(asc(lokasiGudang.kodeLokasi), asc(lokasiGudang.id)),
    db
      .select({
        id: barang.id,
        kodeSku: barang.kodeSku,
        namaBarang: barang.namaBarang,
        satuanName: satuan.name,
        hargaBeliDefault: barang.hargaBeliDefault,
      })
      .from(barang)
      .innerJoin(satuan, eq(barang.satuanId, satuan.id))
      .where(eq(barang.isArchived, false))
      .orderBy(asc(barang.namaBarang), asc(barang.id))
      .limit(1000),
    db
      .select({
        gudangId: stokGudang.gudangId,
        barangId: stokGudang.barangId,
        lokasiId: stokGudang.lokasiId,
      })
      .from(stokGudang),
  ]);

  if (!detail) {
    notFound();
  }

  const canEdit = hasPermission(session, "barang_masuk:edit");
  const canPost =
    hasPermission(session, "barang_masuk:create") ||
    hasPermission(session, "barang_masuk:edit");
  const canCancel = hasPermission(session, "barang_masuk:cancel");
  const canVoid = hasPermission(session, "mutasi_stok:void");

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath={`/barang-masuk/${id}`}
      entityLabel={detail.documentNumber}
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <BarangMasukDetailClient
          initialDetail={detail}
          warehouses={warehouses}
          suppliers={suppliers}
          locations={locations}
          barangOptions={items.map((item) => ({
            ...item,
            hargaBeliDefault:
              item.hargaBeliDefault !== null
                ? String(item.hargaBeliDefault)
                : null,
          }))}
          stockDefaults={stockRows}
          canEdit={canEdit}
          canPost={canPost}
          canCancel={canCancel}
          canVoid={canVoid}
        />
      </main>
    </AppShell>
  );
}
