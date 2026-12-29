import { asc, desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import {
  barang,
  gudang,
  lokasiGudang,
  pelanggan,
  satuan,
  stokGudang,
} from "@/db/schema";
import { getSession, hasAnyPermission, hasPermission } from "@/lib/auth";
import { getBarangKeluarById } from "@/lib/barang-keluar";
import { parsePositiveIntId } from "@/lib/master-data";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { BarangKeluarDetailClient } from "./barang-keluar-detail-client";

export const dynamic = "force-dynamic";

export default async function BarangKeluarDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "barang_keluar:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat detail Barang Keluar." />
    );
  }

  const { id: rawId } = await params;
  const id = parsePositiveIntId(rawId);
  if (!id) {
    notFound();
  }

  const db = getDb();
  const doc = await getBarangKeluarById(id, db);
  if (!doc) {
    notFound();
  }

  const canEdit = hasPermission(session, "barang_keluar:edit");
  const canPost = hasAnyPermission(session, [
    "barang_keluar:create",
    "barang_keluar:edit",
  ]);
  const canCancel = hasPermission(session, "barang_keluar:cancel");
  const canVoid = hasPermission(session, "mutasi_stok:void");

  const [
    businessName,
    warehouses,
    customers,
    barangOptions,
    lokasiOptions,
    stokRows,
  ] = await Promise.all([
    getShellBusinessName(),
    canEdit && doc.status === "DRAFT"
      ? db
          .select({
            id: gudang.id,
            kodeGudang: gudang.kodeGudang,
            namaGudang: gudang.namaGudang,
            isDefault: gudang.isDefault,
          })
          .from(gudang)
          .where(eq(gudang.isArchived, false))
          .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id))
      : Promise.resolve([]),
    canEdit && doc.status === "DRAFT"
      ? db
          .select({
            id: pelanggan.id,
            kodePelanggan: pelanggan.kodePelanggan,
            namaPelanggan: pelanggan.namaPelanggan,
          })
          .from(pelanggan)
          .where(eq(pelanggan.isArchived, false))
          .orderBy(asc(pelanggan.namaPelanggan), asc(pelanggan.id))
      : Promise.resolve([]),
    canEdit && doc.status === "DRAFT"
      ? db
          .select({
            id: barang.id,
            kodeSku: barang.kodeSku,
            barcode: barang.barcode,
            namaBarang: barang.namaBarang,
            satuanName: satuan.name,
            hargaJualDefault: barang.hargaJualDefault,
          })
          .from(barang)
          .innerJoin(satuan, eq(barang.satuanId, satuan.id))
          .where(eq(barang.isArchived, false))
          .orderBy(asc(barang.namaBarang), asc(barang.id))
      : Promise.resolve([]),
    canEdit && doc.status === "DRAFT"
      ? db
          .select({
            id: lokasiGudang.id,
            gudangId: lokasiGudang.gudangId,
            kodeLokasi: lokasiGudang.kodeLokasi,
            namaLokasi: lokasiGudang.namaLokasi,
          })
          .from(lokasiGudang)
          .orderBy(asc(lokasiGudang.kodeLokasi), asc(lokasiGudang.id))
      : Promise.resolve([]),
    canEdit && doc.status === "DRAFT"
      ? db
          .select({
            gudangId: stokGudang.gudangId,
            barangId: stokGudang.barangId,
            sisaStok: stokGudang.sisaStok,
            lokasiId: stokGudang.lokasiId,
          })
          .from(stokGudang)
      : Promise.resolve([]),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/barang-keluar"
      entityLabel={doc.documentNumber}
    >
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <BarangKeluarDetailClient
          initialDoc={doc}
          canEdit={canEdit}
          canPost={canPost}
          canCancel={canCancel}
          canVoid={canVoid}
          warehouses={warehouses}
          customers={customers}
          barangOptions={barangOptions}
          lokasiOptions={lokasiOptions}
          stokRows={stokRows}
        />
      </main>
    </AppShell>
  );
}
