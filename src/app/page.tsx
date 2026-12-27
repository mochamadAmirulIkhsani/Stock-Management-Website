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

const MUTASI_DOT_COLOR: Record<string, string> = {
  MASUK: "bg-[#32D74B]",
  KELUAR: "bg-[#FF453A]",
  OPNAME: "bg-[#00E5FF]",
  VOID: "bg-[#98989D]",
};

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
    <div className="min-h-screen bg-[#121212] md:pl-60">
      <AppNav businessName={businessName} user={session} activePath="/" />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 pb-24 sm:px-6 md:px-8 md:py-8 md:pb-10">
        {/* Store Identity & Quick Actions */}
        <section className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {settings?.logoPath && (
                <img
                  src={settings.logoPath}
                  alt={businessName}
                  className="h-12 w-12 shrink-0 rounded-lg border border-[#2C2C2E] bg-[#121212] object-contain p-1"
                />
              )}
              <div>
                <h1 className="text-2xl font-semibold text-white">
                  {businessName}
                </h1>
                {settings?.addressContact && (
                  <p className="mt-1 whitespace-pre-line text-sm text-[#98989D]">
                    {settings.addressContact}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <Link
                href="/mutasi?type=MASUK"
                className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#00E5FF] px-4 py-2.5 text-sm font-semibold text-[#121212] transition-colors duration-150 hover:bg-[#33ECFF]"
              >
                + Barang Masuk
              </Link>
              <Link
                href="/mutasi?type=KELUAR"
                className="flex min-h-[44px] items-center justify-center rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-2.5 text-sm font-medium text-[#FF453A] transition-colors duration-150 hover:bg-[#4d2424]"
              >
                - Barang Keluar
              </Link>
            </div>
          </div>
          {metrics.totalActiveBarang === 0 && latestMutasi.length === 0 && (
            <div className="mt-4 rounded-lg border-l-4 border-[#32D74B] bg-[#121212] px-4 py-3 text-sm text-[#32D74B]">
              Pengaturan awal selesai, sistem siap digunakan
            </div>
          )}
        </section>

        {/* 12-Col KPI Row (4 x 3 cols) */}
        <section
          aria-label="Ringkasan metrik stok"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12"
        >
          <div
            data-testid="metric-total-barang"
            className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
          >
            <div className="text-sm text-[#98989D]">Total Barang Aktif</div>
            <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#00E5FF]">
              {metrics.totalActiveBarang}
            </div>
            <div className="mt-2 text-xs text-[#98989D]">Item terdaftar aktif</div>
          </div>

          <div
            data-testid="metric-stok-menipis"
            className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
          >
            <div className="flex items-center gap-2 text-sm text-[#98989D]">
              <span className="h-2 w-2 rounded-full bg-[#FF9F0A]" aria-hidden="true" />
              <span>Stok Menipis</span>
            </div>
            <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-white">
              {metrics.lowStockCount}
            </div>
            <div className="mt-2 text-xs text-[#98989D]">
              Di bawah batas minimum
            </div>
          </div>

          <div
            data-testid="metric-stok-habis"
            className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
          >
            <div className="flex items-center gap-2 text-sm text-[#98989D]">
              <span className="h-2 w-2 rounded-full bg-[#FF453A]" aria-hidden="true" />
              <span>Stok Habis</span>
            </div>
            <div className="mt-2 font-mono text-[32px] font-bold leading-none tabular-nums text-[#FF453A]">
              {metrics.outOfStockCount}
            </div>
            <div className="mt-2 text-xs text-[#98989D]">Perlu restok</div>
          </div>

          <div
            data-testid="metric-mutasi-hari-ini"
            className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5 lg:col-span-3"
          >
            <div className="text-sm text-[#98989D]">Mutasi Hari Ini</div>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#32D74B]">
                  <span className="h-2 w-2 rounded-full bg-[#32D74B]" aria-hidden="true" />
                  <span>Masuk</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-white">
                  {metrics.todayMasukCount}x ({metrics.todayMasukTotal})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[#FF453A]">
                  <span className="h-2 w-2 rounded-full bg-[#FF453A]" aria-hidden="true" />
                  <span>Keluar</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-white">
                  {metrics.todayKeluarCount}x ({metrics.todayKeluarTotal})
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 12-Col Layout: 8 cols Latest Mutasi + 4 cols Alert Panel */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* 10 Latest Mutasi Stok (8 cols) */}
          <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] lg:col-span-8">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] p-5">
              <h2 className="text-base font-semibold text-white">
                10 Mutasi Stok Terbaru
              </h2>
              <Link
                href="/mutasi"
                className="text-xs font-medium text-[#00E5FF] transition-colors duration-150 hover:underline"
              >
                Lihat Semua
              </Link>
            </div>

            {latestMutasi.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#98989D]">
                Belum ada mutasi stok yang tercatat
              </div>
            ) : (
              <ul className="divide-y divide-[#2C2C2E]">
                {latestMutasi.map((row) => (
                  <li
                    key={row.id}
                    className="px-5 py-3.5 transition-colors duration-150 hover:bg-[#252525]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            MUTASI_DOT_COLOR[row.type] ?? "bg-[#98989D]"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="w-16 shrink-0 font-mono text-xs text-[#98989D]">
                          {row.type}
                        </span>
                        <span className="truncate text-sm font-medium text-white">
                          {row.namaBarang}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-bold tabular-nums ${
                          Number(row.quantityDelta) > 0
                            ? "text-[#32D74B]"
                            : Number(row.quantityDelta) < 0
                              ? "text-[#FF453A]"
                              : "text-[#00E5FF]"
                        }`}
                      >
                        {Number(row.quantityDelta) > 0
                          ? `+${row.quantityDelta}`
                          : row.quantityDelta}{" "}
                        {row.satuanName}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-[18px] text-xs text-[#98989D]">
                      <span className="font-mono tabular-nums">
                        {row.kodeSku} · Sisa {row.resultingBalance} {row.satuanName} ·{" "}
                        {row.dibuatOlehUsername}
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(row.createdAt).toLocaleString("id-ID")}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Alert Panel: Low / Out-of-Stock Barang (4 cols) */}
          <div className="rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] lg:col-span-4">
            <div className="flex items-center justify-between border-b border-[#2C2C2E] p-5">
              <h2 className="text-base font-semibold text-white">
                Barang Stok Menipis &amp; Habis
              </h2>
              <Link
                href="/barang"
                className="text-xs font-medium text-[#00E5FF] transition-colors duration-150 hover:underline"
              >
                Lihat Semua
              </Link>
            </div>

            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#98989D]">
                Semua stok barang dalam kondisi aman
              </div>
            ) : (
              <div className="space-y-3 p-5">
                {lowStockItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 rounded-lg border-l-4 p-3 ${
                      item.status === "HABIS"
                        ? "border-[#FF453A] bg-[#3A1C1C]"
                        : "border-[#FF9F0A] bg-[#252525]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-sm font-medium ${
                            item.status === "HABIS" ? "text-[#FF453A]" : "text-white"
                          }`}
                        >
                          {item.namaBarang}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#98989D]">
                        <span className="font-mono">{item.kodeSku}</span>
                        <span>·</span>
                        <span className="font-mono font-bold tabular-nums text-white">
                          {item.sisaStok} {item.satuanName}
                        </span>
                        <span>(Min {item.stokMinimum})</span>
                      </div>
                    </div>
                    <Link
                      href={`/mutasi?type=MASUK&barangId=${item.id}`}
                      className="shrink-0 rounded-lg bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#121212] transition-colors duration-150 hover:bg-[#33ECFF]"
                    >
                      + Masuk
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
