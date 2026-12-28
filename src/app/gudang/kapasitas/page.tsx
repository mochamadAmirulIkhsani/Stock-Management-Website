import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ForbiddenView } from "@/components/forbidden-view";
import { getDb } from "@/db";
import { getSession, hasPermission } from "@/lib/auth";
import { getGudangCapacitySummary } from "@/lib/gudang";
import type {
  CapacityStatus,
  CapacityUtilizationMetric,
} from "@/lib/gudang-constants";
import { isSetupComplete } from "@/lib/setup";
import { getShellBusinessName } from "@/lib/shell-context";

export const dynamic = "force-dynamic";

function barColor(status: CapacityStatus): string {
  if (status === "RED") return "bg-[#FF453A]";
  if (status === "AMBER") return "bg-amber-400";
  if (status === "NORMAL") return "bg-[#32D74B]";
  return "bg-[#2C2C2E]";
}

function statusPill(status: CapacityStatus) {
  if (status === "RED") {
    return (
      <span className="rounded-full border border-[#FF453A]/40 bg-[#FF453A]/15 px-2.5 py-0.5 text-xs font-medium text-[#FF453A]">
        Melebihi Kapasitas (Peringatan Lunak)
      </span>
    );
  }
  if (status === "AMBER") {
    return (
      <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
        Mendekati Penuh
      </span>
    );
  }
  if (status === "NORMAL") {
    return (
      <span className="rounded-full border border-[#32D74B]/40 bg-[#32D74B]/15 px-2.5 py-0.5 text-xs font-medium text-[#32D74B]">
        Normal
      </span>
    );
  }
  return (
    <span className="rounded-full border border-[#2C2C2E] bg-[#121212] px-2.5 py-0.5 text-xs text-[#98989D]">
      Kapasitas Belum Diatur
    </span>
  );
}

function MetricBar({
  label,
  metric,
  unitLabel,
}: {
  label: string;
  metric: CapacityUtilizationMetric;
  unitLabel: string;
}) {
  const widthPct = metric.pct !== null ? Math.min(100, Math.max(0, metric.pct)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#98989D]">{label}</span>
        <span className="font-medium text-white">
          {metric.used} / {metric.max !== null ? metric.max : "—"} {unitLabel}
          {metric.pct !== null ? ` (${metric.pct.toFixed(1)}%)` : ""}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#121212]">
        <div
          className={`h-full transition-all ${barColor(metric.status)}`}
          style={{ width: `${widthPct}%` }}
        />
      </div>
    </div>
  );
}

export default async function KapasitasGudangPage() {
  if (!(await isSetupComplete())) {
    redirect("/setup");
  }

  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  if (!hasPermission(session, "gudang:view")) {
    return (
      <ForbiddenView message="Anda tidak memiliki hak akses untuk melihat Kapasitas Gudang." />
    );
  }

  const db = getDb();
  const [businessName, { items, settings }] = await Promise.all([
    getShellBusinessName(),
    getGudangCapacitySummary(db),
  ]);

  return (
    <AppShell
      businessName={businessName}
      user={session}
      activePath="/gudang/kapasitas"
    >
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-white">
              Kapasitas Gudang
            </h1>
            <p className="mt-1 text-sm text-[#98989D]">
              Pemantauan utilisasi unit dan Lokasi Gudang terisi (dihitung
              terisi bila minimal satu Barang memiliki Sisa Stok &gt; 0).
              Ambang peringatan lunak: Kuning {settings.capacityWarningAmberPct}
              %, Merah {settings.capacityWarningRedPct}%. Peringatan kapasitas
              tidak memblokir Mutasi Stok.
            </p>
          </div>
          {hasPermission(session, "pengaturan:view") && (
            <Link
              href="/pengaturan/gudang"
              className="inline-flex min-h-[40px] items-center rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#252525]"
            >
              Atur Ambang Peringatan
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {items.map((w) => (
            <section
              key={w.id}
              className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[#00E5FF]">
                      {w.kodeGudang}
                    </span>
                    {w.isDefault && (
                      <span className="rounded-full bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-medium text-[#00E5FF]">
                        Default
                      </span>
                    )}
                  </div>
                  <h2 className="mt-0.5 text-lg font-semibold text-white">
                    {w.namaGudang}
                  </h2>
                </div>
                {statusPill(w.overallCapacityStatus)}
              </div>

              <div className="space-y-3">
                <MetricBar
                  label="Utilisasi Unit"
                  metric={w.unitUtilization}
                  unitLabel="unit"
                />
                <MetricBar
                  label="Utilisasi Slot Lokasi"
                  metric={w.slotUtilization}
                  unitLabel="slot"
                />
              </div>

              {w.zones.length > 0 && (
                <div className="border-t border-[#2C2C2E] pt-3">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#98989D]">
                    Rincian Zona Gudang
                  </h3>
                  <div className="space-y-2 text-xs">
                    {w.zones.map((z) => (
                      <div
                        key={z.id}
                        className="flex items-center justify-between rounded-lg bg-[#121212] px-3 py-2"
                      >
                        <div>
                          <span className="font-mono text-[#00E5FF]">
                            {z.kodeZona}
                          </span>{" "}
                          <span className="text-white">{z.namaZona}</span>
                        </div>
                        <div className="text-[#98989D]">
                          {z.totalUnits} unit · {z.occupiedSlots}/
                          {z.registeredSlots} slot
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>
      </main>
    </AppShell>
  );
}
