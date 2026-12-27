import { isNotNull } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { getDb } from "@/db";
import { storeSettings } from "@/db/schema";
import { getSession } from "@/lib/auth";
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
  const [settings] = await db
    .select()
    .from(storeSettings)
    .where(isNotNull(storeSettings.setupCompletedAt))
    .limit(1);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center px-4 py-12">
      <div className="w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm text-center">
        {settings?.logoPath && (
          <img
            src={settings.logoPath}
            alt={settings.businessName}
            className="mx-auto mb-4 h-16 w-16 rounded-lg object-contain border border-slate-100"
          />
        )}
        <h1 className="text-2xl font-semibold text-slate-900">
          {settings?.businessName ?? "Aplikasi Manajemen Stok"}
        </h1>
        {settings?.addressContact && (
          <p className="mt-2 text-sm text-slate-600 whitespace-pre-line">
            {settings.addressContact}
          </p>
        )}
        <div className="mt-6 rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
          Pengaturan awal selesai. Sistem siap digunakan.
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link
            href="/mutasi?type=MASUK"
            className="flex min-h-[48px] items-center justify-center rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            + Barang Masuk
          </Link>
          <Link
            href="/mutasi?type=KELUAR"
            className="flex min-h-[48px] items-center justify-center rounded-lg bg-rose-600 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-700 transition-colors"
          >
            - Barang Keluar
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4 text-left">
          <Link
            href="/mutasi"
            className="rounded-lg border border-slate-200 p-4 hover:border-slate-300 hover:bg-slate-50 transition-colors"
          >
            <div className="text-sm font-semibold text-slate-900">Mutasi Stok</div>
            <div className="mt-1 text-xs text-slate-600">Catat barang masuk & keluar.</div>
          </Link>
          <Link
            href="/barang"
            className="rounded-lg border border-slate-200 p-4 hover:border-slate-300 hover:bg-slate-50 transition-colors"
          >
            <div className="text-sm font-semibold text-slate-900">Master Barang</div>
            <div className="mt-1 text-xs text-slate-600">Kelola SKU, stok minimum, dan arsip.</div>
          </Link>
          <Link
            href="/kategori"
            className="rounded-lg border border-slate-200 p-4 hover:border-slate-300 hover:bg-slate-50 transition-colors"
          >
            <div className="text-sm font-semibold text-slate-900">Master Kategori</div>
            <div className="mt-1 text-xs text-slate-600">Kelompokkan barang untuk filter.</div>
          </Link>
          <Link
            href="/satuan"
            className="rounded-lg border border-slate-200 p-4 hover:border-slate-300 hover:bg-slate-50 transition-colors"
          >
            <div className="text-sm font-semibold text-slate-900">Master Satuan</div>
            <div className="mt-1 text-xs text-slate-600">Kelola satuan dasar pengukuran.</div>
          </Link>
        </div>

        {session.role === "ADMIN" && (
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link
              href="/admin/users"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Manajemen Pengguna
            </Link>
            <Link
              href="/admin/audit-log"
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Audit Log
            </Link>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-left">
          <div className="text-sm text-slate-600">
            Masuk sebagai{" "}
            <span className="font-medium text-slate-900">{session.username}</span>{" "}
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {session.role === "ADMIN" ? "Admin" : "Staf"}
            </span>
          </div>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
