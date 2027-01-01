# Stock Management Website — Turnkey Multi-Warehouse Inventory & Procurement ERP

A production-ready, single-tenant **Inventory, Multi-Warehouse, Valuation, and Procurement ERP** built with **Next.js 16 (App Router + Turbopack)**, **TypeScript**, **PostgreSQL 17**, and **Drizzle ORM**. Designed as a white-label, zero-external-dependency turnkey monolith packaged with Docker Compose, Caddy HTTPS, automated backups, and zero-data-loss SQL migrations.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-0.44-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
[![Vitest](https://img.shields.io/badge/Tests-254_Vitest_%2B_22_Playwright_E2E-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)

---

## Key Engineering Highlights

- **Append-Only Stock Ledger & Concurrency Control ([ADR-0002](docs/adr/0002-append-only-stock-ledger.md))** — All inventory changes (`MASUK`, `KELUAR`, `OPNAME`, `PENYESUAIAN`, `TRANSFER_KELUAR`, `TRANSFER_MASUK`, `REVALUASI`, `RETUR_PEMBELIAN`, `VOID`) are recorded as immutable ledger rows with PostgreSQL `SELECT ... FOR UPDATE` row locking, non-negative stock invariants, and atomic document-level `VOID` reversals.
- **Moving Weighted Average (MWA) Valuation per Warehouse ([ADR-0004](docs/adr/0004-moving-weighted-average-valuation.md))** — Fixed-point `BigInt` monetary math with immutable per-mutation cost snapshots, enabling deterministic **As-of Date** historical stock valuation reconstruction without mutating past ledger entries.
- **Dynamic Permission-Driven RBAC & Approval Engine ([ADR-0003](docs/adr/0003-dynamic-global-rbac.md))** — 6 built-in system roles (`Super Admin`, `Admin`, `Manajer Gudang`, `Staf Gudang`, `Staf Pembelian`, `Pemantau`) plus custom roles and granular permission matrices; single-step approval engine across 6 controlled document types with anti-self-approval, solo-`Super Admin` escape hatch, and deadlock-free lock ordering.
- **Full Procurement-to-Receipt Cycle** — Multi-line **Permintaan Pembelian** (`PR`, split/merge conversion) → **Pesanan Pembelian** (`PO`, line discounts, header PPN, Short-Close, white-label PDF) → PO-linked partial **Barang Masuk** (`INB`, strict `FOR UPDATE` over-receipt cap) → **Retur Pembelian** (`RET`) & 4-metric **Kinerja Pemasok**.
- **9 Canonical Reports & Memory-Safe Exports** — Paginated web previews plus active-filter exports to **CSV** (UTF-8 BOM, raw numeric values, spreadsheet formula-injection protection, 50,000-row batched cap), **XLSX** (ExcelJS), and **PDF** (white-label PDFKit A4 with business logo & identity, 2,000-row cap) with automatic Rupiah valuation redaction based on caller permissions.
- **In-App Notifications, 4-Stream Audit Log & Controlled Backup/Restore** — Deduplicated permission-targeted notifications with visibility-aware 30s polling; 4-stream append-only `audit_log` with retention policy; `.sql.gz` & `.tar.gz` backups plus guarded in-app restore (`PULIHKAN` keyword + password re-auth, zip-bomb/path-traversal/`\!` SQL guardrails, automatic pre-restore safety snapshot, HTTP `503` mutation write-lock, and mass session revocation).
- **Zero-Data-Loss Additive Migrations** — 22 idempotent Drizzle SQL migrations (`0000`–`0021`) verified with automated `v1 → M5` and `M4 → M5` upgrade drills against real PostgreSQL.

---

## System Architecture

```mermaid
flowchart LR
    Browser["Browser (Desktop & Mobile)<br/>Dark Theme UI + Pure SVG Charts"] -->|HTTPS| Caddy["Caddy 2<br/>Auto-TLS Reverse Proxy"]
    Caddy --> NextApp["Next.js 16 Monolith (82 Routes)<br/>App Router + Route Handlers"]
    NextApp --> AuthRBAC["HMAC Session + Dynamic RBAC<br/>+ Restore Write-Lock (503)"]
    AuthRBAC --> Domain["Domain Services<br/>Ledger · MWA · Approvals · Reports · Notifications"]
    Domain --> PG[("PostgreSQL 17<br/>22 Additive Migrations<br/>Row Locks & Append-Only Ledgers")]
    Domain --> Exports["ExcelJS · PDFKit · CSV<br/>pg_dump · psql · tar"]
    Cron["Backup Sidecar<br/>Daily 02:00 WIB Cron"] --> PG
```

### Tech Stack

| Layer | Technology |
|---|---|
| **Framework & Language** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5.8 (strict) |
| **Database & ORM** | PostgreSQL 17, Drizzle ORM (`drizzle-orm`, `drizzle-kit`), `pg` |
| **Validation & Security** | Zod, HMAC-signed HTTP-only cookies, `scrypt` password hashing, brute-force lockout, idle timeout, session versioning |
| **Styling & Visualization** | Tailwind CSS 4, `lucide-react`, custom pure React/SVG charts (zero external charting APIs) |
| **Document & Report Exports** | `exceljs` (XLSX), `pdfkit` (white-label A4 PDF), UTF-8 BOM CSV |
| **Testing & QA** | Vitest (real PostgreSQL harness), Playwright (desktop `1280px` & mobile `390px` E2E) |
| **Deployment** | Multi-stage Docker (`node:22-alpine`), Docker Compose, Caddy 2, automated backup/restore scripts |

---

## 16 Integrated Modules

| Section | Modules |
|---|---|
| **Core Operations** | **Beranda** (Multi-Gudang KPIs & 2 adaptive SVG charts), **Barang** (Catalog, Kategori, Merek, Satuan), **Inventaris** (Sisa Stok, Mutasi Stok, Penyesuaian Stok `ADJ`, Transfer Stok `TRF`, Stok Opname `OPN`, Valuasi Stok & Revaluasi), **Barang Masuk** (`INB`), **Barang Keluar** (`OUT`), **Pembelian** (`PR`, `PO`, `RET`, Riwayat Pembelian), **Pemasok** (+ Kinerja Pemasok), **Pelanggan** (+ Riwayat Pelanggan), **Gudang** (Gudang, Zona, Lokasi, Kapasitas) |
| **Management** | **Persetujuan** (Menunggu, Disetujui, Ditolak, Riwayat), **Laporan & Analitik** (9 canonical reports), **Notifikasi** (In-app inbox & topbar bell) |
| **System Administration** | **Manajemen Pengguna**, **Peran & Hak Akses**, **Log Aktivitas** (4 append-only streams: Pengguna, Inventaris, Dokumen, Sistem), **Pengaturan** (9 sections: Umum, Profil Usaha, Inventaris, Gudang, Pembelian, Notifikasi, Keamanan, Penomoran Dokumen, Cadangan & Pemulihan) |

---

## Architecture Docs & Domain Modeling

- **[Domain Glossary (`GLOSSARY.md`)](GLOSSARY.md)** — Canonical domain vocabulary enforced across schema, API, UI, and exports.
- **Architecture Decision Records (`docs/adr/`)**:
  - [ADR-0001: Turnkey Monolith Stack](docs/adr/0001-turnkey-monolith-stack.md)
  - [ADR-0002: Append-Only Stock Ledger](docs/adr/0002-append-only-stock-ledger.md)
  - [ADR-0003: Dynamic Global RBAC](docs/adr/0003-dynamic-global-rbac.md)
  - [ADR-0004: Moving Weighted Average Valuation](docs/adr/0004-moving-weighted-average-valuation.md)
- **Handover & Operations Guides (`docs/handover/`)**:
  - [Deployment & Handover Guide](docs/handover/PANDUAN-DEPLOY-DAN-SERAH-TERIMA.md)
  - [VPS Operations & Disaster Recovery](docs/handover/OPERASIONAL-VPS.md)
  - [End-User Manual](docs/handover/PANDUAN-PENGGUNA.md)

---

## Quick Start

### 1. Local Development

```bash
# Install dependencies
npm install

# Configure environment (.env)
# DATABASE_URL=postgresql://<user>:<pass>@127.0.0.1:5432/stok_db
# AUTH_SECRET=<32+ char random secret>

# Run all 22 PostgreSQL migrations
npm run db:migrate

# (Optional) Seed demo data (login: demo_admin / DemoAdmin123!)
npm run seed:demo

# Start development server at http://localhost:3000
npm run dev
```

### 2. Turnkey Docker Deployment

```bash
# Generate secure .env (AUTH_SECRET & POSTGRES_PASSWORD)
./scripts/init-env.sh

# Start PostgreSQL 17, App (auto-migrates on boot), and daily backup sidecar
docker compose up -d

# Optional: include Caddy 2 for automatic HTTPS
docker compose --profile caddy up -d
```

---

## Verification & Quality Gates

All releases are verified against real PostgreSQL and headless Chromium:

| Check | Command | Result |
|---|---|---|
| **Type Safety** | `npx tsc --noEmit` | 0 errors |
| **Unit & Integration Tests (Real PG)** | `npm test` | **52 test files / 254 tests passed** (includes `v1 → M5` & `M4 → M5` upgrade drills, concurrency locking, & real restore tests) |
| **Production Build** | `npm run build` | **82 routes compiled** (Next.js 16.5.3 Turbopack) |
| **End-to-End Tests** | `npm run test:e2e` | **22 Playwright specs passed** (Desktop `1280px` & Mobile `390px`) |
| **Docker Production Gate** | `docker build` + `postgres:17-alpine` | 22/22 migrations applied on boot, `pg_dump`/`psql`/`tar` verified, `/api/setup/status` `200 OK` |

---

## License

Proprietary / Portfolio showcase. Contact the author for commercial licensing or turnkey deployment inquiries.
