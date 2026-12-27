import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pdfkit"],
  async redirects() {
    return [
      { source: "/kategori", destination: "/barang/kategori", permanent: true },
      { source: "/satuan", destination: "/barang/satuan", permanent: true },
      { source: "/mutasi", destination: "/inventaris/mutasi", permanent: true },
      { source: "/admin/users", destination: "/pengguna", permanent: true },
      {
        source: "/admin/audit-log",
        destination: "/log-aktivitas/pengguna",
        permanent: true,
      },
      {
        source: "/admin/settings",
        destination: "/pengaturan/profil-usaha",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
