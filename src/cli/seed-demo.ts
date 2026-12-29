import { seedDemoData } from "@/lib/demo-seed";

async function main() {
  try {
    const result = await seedDemoData();
    if (result.skipped) {
      console.log("Data demo sudah ada; seed:demo dilewati (idempoten).");
      return;
    }
    console.log(
      `Seed demo selesai: ${result.kategoriCount} kategori, ${result.barangCount} barang, ${result.mutasiCount} mutasi stok.`
    );
  } catch (err) {
    console.error("Gagal menjalankan seed:demo:", err);
    process.exitCode = 1;
  }
}

void main();
