import { asc, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { barang, gudang, satuan } from "@/db/schema";
import { getSession, hasPermission } from "@/lib/auth";
import { getGudangSettings } from "@/lib/gudang";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";
import { TransferFormClient } from "../transfer-form-client";

export const dynamic = "force-dynamic";

export default async function BuatTransferStokPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "transfer_stok:create")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk membuat Transfer Stok." />
    );
  }

  const db = getDb();
  const [businessName, warehouses, barangOptions, gudangSettings] =
    await Promise.all([
      getShellBusinessName(),
      db
        .select({
          id: gudang.id,
          kodeGudang: gudang.kodeGudang,
          namaGudang: gudang.namaGudang,
          isDefault: gudang.isDefault,
        })
        .from(gudang)
        .where(eq(gudang.isArchived, false))
        .orderBy(desc(gudang.isDefault), asc(gudang.namaGudang), asc(gudang.id)),
      db
        .select({
          id: barang.id,
          kodeSku: barang.kodeSku,
          namaBarang: barang.namaBarang,
          satuanName: satuan.name,
        })
        .from(barang)
        .innerJoin(satuan, eq(barang.satuanId, satuan.id))
        .where(eq(barang.isArchived, false))
        .orderBy(asc(barang.namaBarang), asc(barang.id)),
      getGudangSettings(db),
    ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/inventaris/transfer/buat"
    >
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Buat Transfer Stok
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Pindahkan Barang antar Gudang aktif. Mode default mengikuti
            Pengaturan → Gudang.
          </p>
        </div>

        <TransferFormClient
          warehouses={warehouses}
          barangOptions={barangOptions}
          defaultMode={gudangSettings.defaultTransferMode}
          canReceive={hasPermission(session, "transfer_stok:receive")}
        />
      </main>
    </AppShell>
  );
}
