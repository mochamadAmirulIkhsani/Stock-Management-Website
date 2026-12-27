import { isNotNull } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { getDashboardData } from "@/lib/dashboard";
import { isSetupComplete } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const db = getDb();
  const [[settings], dashboard] = await Promise.all([
    db
      .select()
      .from(storeSettings)
      .where(isNotNull(storeSettings.setupCompletedAt))
      .limit(1),
    getDashboardData(db),
  ]);

  const businessName = settings?.businessName ?? "Aplikasi Manajemen Stok";
  const { metrics, lowStockItems, latestMutasi } = dashboard;

  return (
    <div className="min-h-screen bg-slate-50">
      <AppNav businessName={businessName} user={session} activePath="/" />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 pb-24 sm:px-6 md:pb-8">
        {/* Store Identity & Quick Actions */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {settings?.logoPath && (
                <img
                  src={settings.logoPath}
                  alt={businessName}
                  className="h-14 w-14 shrink-0 rounded-lg border border-slate-100 object-contain"
                />
              )}
              <div>
                <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">
                  {businessName}
                </h1>
                {settings?.addressContact && (
                  <p className="mt-1 text-xs text-slate-600 whitespace-pre-line sm:text-sm">
                    {settings.addressContact}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <Link
                href="/mutasi?type=MASUK"
                className="flex min-h-[48px] items-center justify-center rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                + Barang Masuk
              </Link>
              <Link
                href="/mutasi?type=KELUAR"
                className="flex min-h-[48px] items-center justify-center rounded-lg bg-rose-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-700"
              >
                - Barang Keluar
              </Link>
            </div>
          </div>
          {metrics.totalActiveBarang === 0 && latestMutasi.length === 0 && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              Pengaturan awal selesai. Sistem siap digunakan.
            </div>
          )}
        </section>

        {/* 4 Metric Cards */}
        <section aria-label="Ringkasan metrik stok" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div
            data-testid="metric-total-barang"
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="text-xs font-medium text-slate-500 sm:text-sm">
              Total Barang Aktif
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 sm:text-3xl">
              {metrics.totalActiveBarang}
            </div>
            <div className="mt-1 text-xs text-slate-500">Item terdaftar aktif</div>
          </div>

          <div
            data-testid="metric-stok-menipis"
            className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm sm:p-5"
          >
            <div className="text-xs font-medium text-amber-800 sm:text-sm">
              Stok Menipis
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-900 sm:text-3xl">
              {metrics.lowStockCount}
            </div>
            <div className="mt-1 text-xs text-amber-700">Di bawah/sama batas minimum</div>
          </div>

          <div
            data-testid="metric-stok-habis"
            className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 shadow-sm sm:p-5"
          >
            <div className="text-xs font-medium text-rose-800 sm:text-sm">
              Stok Habis
            </div>
            <div className="mt-2 text-2xl font-bold text-rose-900 sm:text-3xl">
              {metrics.outOfStockCount}
            </div>
            <div className="mt-1 text-xs text-rose-700">Perlu segera restok</div>
          </div>

          <div
            data-testid="metric-mutasi-hari-ini"
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="text-xs font-medium text-slate-500 sm:text-sm">
              Mutasi Hari Ini
            </div>
            <div className="mt-2 space-y-1 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium text-emerald-700">Masuk</span>
                <span className="font-mono font-semibold text-slate-900">
                  {metrics.todayMasukCount}x ({metrics.todayMasukTotal})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-rose-700">Keluar</span>
                <span className="font-mono font-semibold text-slate-900">
                  {metrics.todayKeluarCount}x ({metrics.todayKeluarTotal})
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Priority Lists */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Low / Out-of-Stock Barang */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Barang Stok Menipis &amp; Habis
              </h2>
              <Link
                href="/barang"
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Lihat Semua
              </Link>
            </div>

            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Semua stok barang dalam kondisi aman.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {lowStockItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                            item.status === "HABIS"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {item.status === "HABIS" ? "Habis" : "Stok Menipis"}
                        </span>
                        <span className="truncate text-sm font-medium text-slate-900">
                          {item.namaBarang}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {item.kodeSku} • Sisa:{" "}
                        <span className="font-mono font-semibold text-slate-700">
                          {item.sisaStok} {item.satuanName}
                        </span>{" "}
                        (Min: {item.stokMinimum})
                      </div>
                    </div>
                    <Link
                      href={`/mutasi?type=MASUK&barangId=${item.id}`}
                      className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      + Masuk
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 10 Latest Mutasi Stok */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                10 Mutasi Stok Terbaru
              </h2>
              <Link
                href="/mutasi"
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Lihat Semua
              </Link>
            </div>

            {latestMutasi.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Belum ada mutasi stok yang tercatat.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {latestMutasi.map((row) => (
                  <li key={row.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                            row.type === "MASUK"
                              ? "bg-emerald-100 text-emerald-800"
                              : row.type === "KELUAR"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {row.type}
                        </span>
                        <span className="truncate text-sm font-medium text-slate-900">
                          {row.namaBarang}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-slate-900">
                        {Number(row.quantityDelta) > 0
                          ? `+${row.quantityDelta}`
                          : row.quantityDelta}{" "}
                        {row.satuanName}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        {row.kodeSku} • Sisa: {row.resultingBalance} {row.satuanName} •{" "}
                        {row.dibuatOlehUsername}
                      </span>
                      <span>{new Date(row.createdAt).toLocaleString("id-ID")}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
