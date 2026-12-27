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
  MASUK: "bg-[#16a34a]",
  KELUAR: "bg-[#dc2626]",
  OPNAME: "bg-[#d97706]",
  VOID: "bg-[#7b7266]",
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
    <div className="min-h-screen bg-[#f7f4ee] md:pl-60">
      <AppNav businessName={businessName} user={session} activePath="/" />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 pb-24 sm:px-6 md:px-8 md:py-8 md:pb-10">
        {/* Store Identity & Quick Actions */}
        <section className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {settings?.logoPath && (
                <img
                  src={settings.logoPath}
                  alt={businessName}
                  className="h-12 w-12 shrink-0 rounded-lg border border-[#1f1b16]/10 bg-white object-contain p-1"
                />
              )}
              <div>
                <h1 className="text-xl font-medium tracking-[-0.01em] text-[#1f1b16] sm:text-2xl">
                  {businessName}
                </h1>
                {settings?.addressContact && (
                  <p className="mt-1 whitespace-pre-line text-sm text-[#5e554a]">
                    {settings.addressContact}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <Link
                href="/mutasi?type=MASUK"
                className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#166534] px-4 py-2.5 text-sm font-medium text-white transition-colors duration-150 ease-out hover:bg-[#14532d]"
              >
                + Barang Masuk
              </Link>
              <Link
                href="/mutasi?type=KELUAR"
                className="flex min-h-[44px] items-center justify-center rounded-lg border border-[#1f1b16]/15 bg-[#fdfbf7] px-4 py-2.5 text-sm font-medium text-[#b91c1c] transition-colors duration-150 ease-out hover:bg-[#efe9df]"
              >
                - Barang Keluar
              </Link>
            </div>
          </div>
          {metrics.totalActiveBarang === 0 && latestMutasi.length === 0 && (
            <div className="mt-4 rounded-lg border border-[#166534]/20 bg-[#166534]/5 px-4 py-2.5 text-sm text-[#166534]">
              Pengaturan awal selesai, sistem siap digunakan
            </div>
          )}
        </section>

        {/* 4 Metric Cards */}
        <section
          aria-label="Ringkasan metrik stok"
          className="grid grid-cols-2 gap-4 lg:grid-cols-4"
        >
          <div
            data-testid="metric-total-barang"
            className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5"
          >
            <div className="text-sm text-[#5e554a]">Total Barang Aktif</div>
            <div className="mt-2 font-mono text-3xl font-medium leading-none tabular-nums text-[#1f1b16]">
              {metrics.totalActiveBarang}
            </div>
            <div className="mt-2 text-xs text-[#7b7266]">Item terdaftar aktif</div>
          </div>

          <div
            data-testid="metric-stok-menipis"
            className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5"
          >
            <div className="flex items-center gap-2 text-sm text-[#5e554a]">
              <span className="h-2 w-2 rounded-full bg-[#d97706]" aria-hidden="true" />
              <span>Stok Menipis</span>
            </div>
            <div className="mt-2 font-mono text-3xl font-medium leading-none tabular-nums text-[#1f1b16]">
              {metrics.lowStockCount}
            </div>
            <div className="mt-2 text-xs text-[#7b7266]">
              Di bawah batas minimum
            </div>
          </div>

          <div
            data-testid="metric-stok-habis"
            className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5"
          >
            <div className="flex items-center gap-2 text-sm text-[#5e554a]">
              <span className="h-2 w-2 rounded-full bg-[#dc2626]" aria-hidden="true" />
              <span>Stok Habis</span>
            </div>
            <div className="mt-2 font-mono text-3xl font-medium leading-none tabular-nums text-[#b91c1c]">
              {metrics.outOfStockCount}
            </div>
            <div className="mt-2 text-xs text-[#7b7266]">Perlu restok</div>
          </div>

          <div
            data-testid="metric-mutasi-hari-ini"
            className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] p-5"
          >
            <div className="text-sm text-[#5e554a]">Mutasi Hari Ini</div>
            <div className="mt-3 space-y-1.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[#5e554a]">
                  <span className="h-2 w-2 rounded-full bg-[#16a34a]" aria-hidden="true" />
                  <span>Masuk</span>
                </span>
                <span className="font-mono font-medium tabular-nums text-[#1f1b16]">
                  {metrics.todayMasukCount}x ({metrics.todayMasukTotal})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[#5e554a]">
                  <span className="h-2 w-2 rounded-full bg-[#dc2626]" aria-hidden="true" />
                  <span>Keluar</span>
                </span>
                <span className="font-mono font-medium tabular-nums text-[#1f1b16]">
                  {metrics.todayKeluarCount}x ({metrics.todayKeluarTotal})
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Priority Lists (Asymmetric 5 / 7 split) */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Low / Out-of-Stock Barang */}
          <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[#1f1b16]/10 px-5 py-4">
              <h2 className="text-base font-medium text-[#1f1b16]">
                Barang Stok Menipis &amp; Habis
              </h2>
              <Link
                href="/barang"
                className="text-xs font-medium text-[#5e554a] transition-colors duration-150 hover:text-[#1f1b16]"
              >
                Lihat Semua
              </Link>
            </div>

            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#7b7266]">
                Semua stok barang dalam kondisi aman
              </div>
            ) : (
              <ul className="divide-y divide-[#1f1b16]/8">
                {lowStockItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            item.status === "HABIS" ? "bg-[#dc2626]" : "bg-[#d97706]"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate text-sm font-medium text-[#1f1b16]">
                          {item.namaBarang}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#7b7266]">
                        <span className="font-mono">{item.kodeSku}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums text-[#5e554a]">
                          {item.sisaStok} {item.satuanName}
                        </span>
                        <span>(Min {item.stokMinimum})</span>
                      </div>
                    </div>
                    <Link
                      href={`/mutasi?type=MASUK&barangId=${item.id}`}
                      className="shrink-0 rounded-lg border border-[#1f1b16]/12 bg-[#efe9df]/60 px-3 py-1.5 text-xs font-medium text-[#166534] transition-colors duration-150 hover:bg-[#efe9df]"
                    >
                      + Masuk
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 10 Latest Mutasi Stok */}
          <div className="rounded-xl border border-[#1f1b16]/10 bg-[#fdfbf7] lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#1f1b16]/10 px-5 py-4">
              <h2 className="text-base font-medium text-[#1f1b16]">
                10 Mutasi Stok Terbaru
              </h2>
              <Link
                href="/mutasi"
                className="text-xs font-medium text-[#5e554a] transition-colors duration-150 hover:text-[#1f1b16]"
              >
                Lihat Semua
              </Link>
            </div>

            {latestMutasi.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#7b7266]">
                Belum ada mutasi stok yang tercatat
              </div>
            ) : (
              <ul className="divide-y divide-[#1f1b16]/8">
                {latestMutasi.map((row) => (
                  <li key={row.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            MUTASI_DOT_COLOR[row.type] ?? "bg-[#7b7266]"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="w-16 shrink-0 font-mono text-xs text-[#5e554a]">
                          {row.type}
                        </span>
                        <span className="truncate text-sm font-medium text-[#1f1b16]">
                          {row.namaBarang}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-medium tabular-nums ${
                          Number(row.quantityDelta) > 0
                            ? "text-[#166534]"
                            : Number(row.quantityDelta) < 0
                              ? "text-[#b91c1c]"
                              : "text-[#1f1b16]"
                        }`}
                      >
                        {Number(row.quantityDelta) > 0
                          ? `+${row.quantityDelta}`
                          : row.quantityDelta}{" "}
                        {row.satuanName}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-[18px] text-xs text-[#7b7266]">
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
        </section>
      </main>
    </div>
  );
}
