"use client";

import { useEffect, useState, type FormEvent } from "react";

interface WarehouseOption {
  id: number;
  kodeGudang: string;
  namaGudang: string;
  isDefault: boolean;
}

interface ZonaItem {
  id: number;
  gudangId: number;
  kodeZona: string;
  namaZona: string;
  kapasitasMaksUnit: string | null;
  kapasitasMaksSlot: number | null;
  notes: string | null;
}

interface LokasiItem {
  id: number;
  gudangId: number;
  zonaId: number | null;
  kodeZona: string | null;
  namaZona: string | null;
  kodeLokasi: string;
  namaLokasi: string;
  kapasitasMaksUnit: string | null;
  notes: string | null;
}

interface ZonaLokasiClientProps {
  warehouses: WarehouseOption[];
  canManage: boolean;
}

export function ZonaLokasiClient({
  warehouses,
  canManage,
}: ZonaLokasiClientProps) {
  const [selectedGudangId, setSelectedGudangId] = useState<number>(
    warehouses[0]?.id ?? 0
  );
  const [zones, setZones] = useState<ZonaItem[]>([]);
  const [locations, setLocations] = useState<LokasiItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Zona form
  const [zonaKode, setZonaKode] = useState("");
  const [zonaNama, setZonaNama] = useState("");
  const [zonaMaxUnit, setZonaMaxUnit] = useState("");
  const [zonaMaxSlot, setZonaMaxSlot] = useState("");
  const [editingZona, setEditingZona] = useState<ZonaItem | null>(null);

  // Lokasi form
  const [lokZonaId, setLokZonaId] = useState<string>("");
  const [lokKode, setLokKode] = useState("");
  const [lokNama, setLokNama] = useState("");
  const [lokMaxUnit, setLokMaxUnit] = useState("");
  const [editingLokasi, setEditingLokasi] = useState<LokasiItem | null>(null);

  async function loadStructure(gudangId: number) {
    if (!gudangId) return;
    setLoading(true);
    setError(null);
    try {
      const [zRes, lRes] = await Promise.all([
        fetch(`/api/gudang/${gudangId}/zona`, { cache: "no-store" }),
        fetch(`/api/gudang/${gudangId}/lokasi`, { cache: "no-store" }),
      ]);
      if (zRes.ok) {
        const zData = await zRes.json();
        setZones(zData.items ?? []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        setLocations(lData.items ?? []);
      }
    } catch {
      setError("Gagal memuat struktur zona & lokasi gudang.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStructure(selectedGudangId);
  }, [selectedGudangId]);

  async function handleSaveZona(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage || !selectedGudangId) return;
    setError(null);
    setSuccess(null);

    const payload = {
      kodeZona: zonaKode.trim(),
      namaZona: zonaNama.trim(),
      kapasitasMaksUnit: zonaMaxUnit.trim() || null,
      kapasitasMaksSlot: zonaMaxSlot.trim() ? Number(zonaMaxSlot.trim()) : null,
    };

    const url = editingZona
      ? `/api/gudang/${selectedGudangId}/zona/${editingZona.id}`
      : `/api/gudang/${selectedGudangId}/zona`;
    const method = editingZona ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan zona gudang.");
      return;
    }

    setEditingZona(null);
    setZonaKode("");
    setZonaNama("");
    setZonaMaxUnit("");
    setZonaMaxSlot("");
    setSuccess(
      editingZona
        ? "Zona Gudang berhasil diperbarui."
        : "Zona Gudang berhasil ditambahkan."
    );
    await loadStructure(selectedGudangId);
  }

  async function handleDeleteZona(z: ZonaItem) {
    if (!window.confirm(`Hapus Zona Gudang "${z.namaZona}"?`)) return;
    setError(null);
    setSuccess(null);
    const res = await fetch(
      `/api/gudang/${selectedGudangId}/zona/${z.id}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menghapus zona gudang.");
      return;
    }
    setSuccess("Zona Gudang berhasil dihapus.");
    await loadStructure(selectedGudangId);
  }

  async function handleSaveLokasi(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManage || !selectedGudangId) return;
    setError(null);
    setSuccess(null);

    const payload = {
      zonaId: lokZonaId ? Number(lokZonaId) : null,
      kodeLokasi: lokKode.trim(),
      namaLokasi: lokNama.trim(),
      kapasitasMaksUnit: lokMaxUnit.trim() || null,
    };

    const url = editingLokasi
      ? `/api/gudang/${selectedGudangId}/lokasi/${editingLokasi.id}`
      : `/api/gudang/${selectedGudangId}/lokasi`;
    const method = editingLokasi ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menyimpan lokasi gudang.");
      return;
    }

    setEditingLokasi(null);
    setLokZonaId("");
    setLokKode("");
    setLokNama("");
    setLokMaxUnit("");
    setSuccess(
      editingLokasi
        ? "Lokasi Gudang berhasil diperbarui."
        : "Lokasi Gudang berhasil ditambahkan."
    );
    await loadStructure(selectedGudangId);
  }

  async function handleDeleteLokasi(l: LokasiItem) {
    if (!window.confirm(`Hapus Lokasi Gudang "${l.namaLokasi}"?`)) return;
    setError(null);
    setSuccess(null);
    const res = await fetch(
      `/api/gudang/${selectedGudangId}/lokasi/${l.id}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Gagal menghapus lokasi gudang.");
      return;
    }
    setSuccess("Lokasi Gudang berhasil dihapus.");
    await loadStructure(selectedGudangId);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Zona Gudang &amp; Lokasi Gudang
          </h1>
          <p className="mt-1 text-sm text-[#98989D]">
            Kelola pembagian zona dan rak/bin penempatan barang pada setiap
            gudang. Lokasi dapat berada di bawah Zona Gudang atau langsung di
            bawah Gudang.
          </p>
        </div>

        <select
          aria-label="Pilih Gudang"
          value={selectedGudangId}
          onChange={(e) => {
            setSelectedGudangId(Number(e.target.value));
            setEditingZona(null);
            setEditingLokasi(null);
          }}
          className="min-h-[44px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
        >
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.kodeGudang} — {w.namaGudang}
              {w.isDefault ? " (Default)" : ""}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#FF453A]/40 bg-[#3A1C1C] px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}
      {success && (
        <div
          role="status"
          className="rounded-lg border border-[#32D74B]/40 bg-[#1E1E1E] px-4 py-3 text-sm text-[#32D74B]"
        >
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Zona Gudang Panel */}
        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
          <h2 className="text-lg font-semibold text-white">Zona Gudang</h2>

          {canManage && (
            <form onSubmit={handleSaveZona} className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={zonaKode}
                  onChange={(e) => setZonaKode(e.target.value)}
                  placeholder="Kode Zona (cth: Z-A)"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
                <input
                  required
                  value={zonaNama}
                  onChange={(e) => setZonaNama(e.target.value)}
                  placeholder="Nama Zona"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={zonaMaxUnit}
                  onChange={(e) => setZonaMaxUnit(e.target.value)}
                  placeholder="Maks. Unit (opsional)"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={zonaMaxSlot}
                  onChange={(e) => setZonaMaxSlot(e.target.value)}
                  placeholder="Maks. Lokasi (opsional)"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="min-h-[38px] rounded-lg bg-[#00E5FF] px-4 py-1.5 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF]"
                >
                  {editingZona ? "Simpan Perubahan Zona" : "+ Tambah Zona"}
                </button>
                {editingZona && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingZona(null);
                      setZonaKode("");
                      setZonaNama("");
                      setZonaMaxUnit("");
                      setZonaMaxSlot("");
                    }}
                    className="min-h-[38px] rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs text-[#98989D]"
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>
          )}

          {loading ? (
            <p className="text-sm text-[#98989D]">Memuat zona...</p>
          ) : zones.length === 0 ? (
            <p className="text-sm text-[#98989D]">
              Belum ada Zona Gudang terdaftar pada gudang ini.
            </p>
          ) : (
            <ul className="divide-y divide-[#2C2C2E]">
              {zones.map((z) => (
                <li
                  key={z.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#00E5FF]">
                        {z.kodeZona}
                      </span>
                      <span className="font-medium text-white">
                        {z.namaZona}
                      </span>
                    </div>
                    <div className="text-xs text-[#98989D]">
                      Maks. Unit: {z.kapasitasMaksUnit ?? "—"} · Maks. Lokasi:{" "}
                      {z.kapasitasMaksSlot ?? "—"}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingZona(z);
                          setZonaKode(z.kodeZona);
                          setZonaNama(z.namaZona);
                          setZonaMaxUnit(z.kapasitasMaksUnit ?? "");
                          setZonaMaxSlot(
                            z.kapasitasMaksSlot !== null
                              ? String(z.kapasitasMaksSlot)
                              : ""
                          );
                        }}
                        className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs text-white hover:bg-[#252525]"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteZona(z)}
                        className="rounded border border-[#FF453A]/40 px-2.5 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Lokasi Gudang Panel */}
        <section className="space-y-4 rounded-2xl border border-[#2C2C2E] bg-[#1E1E1E] p-5">
          <h2 className="text-lg font-semibold text-white">
            Lokasi Gudang (Rak / Bin)
          </h2>

          {canManage && (
            <form onSubmit={handleSaveLokasi} className="space-y-3 rounded-xl border border-[#2C2C2E] bg-[#121212] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  value={lokKode}
                  onChange={(e) => setLokKode(e.target.value)}
                  placeholder="Kode Lokasi (cth: RAK-A1)"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
                <input
                  required
                  value={lokNama}
                  onChange={(e) => setLokNama(e.target.value)}
                  placeholder="Nama Lokasi"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={lokZonaId}
                  onChange={(e) => setLokZonaId(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                >
                  <option value="">Langsung di bawah Gudang (Tanpa Zona)</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.kodeZona} — {z.namaZona}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={lokMaxUnit}
                  onChange={(e) => setLokMaxUnit(e.target.value)}
                  placeholder="Maks. Unit (opsional)"
                  className="min-h-[40px] rounded-lg border border-[#2C2C2E] bg-[#1E1E1E] px-3 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="min-h-[38px] rounded-lg bg-[#00E5FF] px-4 py-1.5 text-xs font-semibold text-[#121212] hover:bg-[#33ECFF]"
                >
                  {editingLokasi ? "Simpan Perubahan Lokasi" : "+ Tambah Lokasi"}
                </button>
                {editingLokasi && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLokasi(null);
                      setLokZonaId("");
                      setLokKode("");
                      setLokNama("");
                      setLokMaxUnit("");
                    }}
                    className="min-h-[38px] rounded-lg border border-[#2C2C2E] px-3 py-1.5 text-xs text-[#98989D]"
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>
          )}

          {loading ? (
            <p className="text-sm text-[#98989D]">Memuat lokasi...</p>
          ) : locations.length === 0 ? (
            <p className="text-sm text-[#98989D]">
              Belum ada Lokasi Gudang terdaftar pada gudang ini.
            </p>
          ) : (
            <ul className="divide-y divide-[#2C2C2E]">
              {locations.map((l) => (
                <li
                  key={l.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[#00E5FF]">
                        {l.kodeLokasi}
                      </span>
                      <span className="font-medium text-white">
                        {l.namaLokasi}
                      </span>
                    </div>
                    <div className="text-xs text-[#98989D]">
                      Zona:{" "}
                      {l.kodeZona
                        ? `${l.kodeZona} — ${l.namaZona}`
                        : "Langsung di bawah Gudang"}
                      {l.kapasitasMaksUnit
                        ? ` · Maks. Unit: ${l.kapasitasMaksUnit}`
                        : ""}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLokasi(l);
                          setLokZonaId(l.zonaId ? String(l.zonaId) : "");
                          setLokKode(l.kodeLokasi);
                          setLokNama(l.namaLokasi);
                          setLokMaxUnit(l.kapasitasMaksUnit ?? "");
                        }}
                        className="rounded border border-[#2C2C2E] px-2.5 py-1 text-xs text-white hover:bg-[#252525]"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLokasi(l)}
                        className="rounded border border-[#FF453A]/40 px-2.5 py-1 text-xs text-[#FF453A] hover:bg-[#FF453A]/10"
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
