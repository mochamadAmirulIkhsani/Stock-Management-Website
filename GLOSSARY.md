# Stock Management Website

Domain language for the turnkey single-tenant stock management web application.

## Language

### Commercial & Deployment

**Client Instance**:
A standalone, isolated deployment of the application and its database dedicated to a single purchasing buyer.
_Avoid_: Tenant, shared instance, workspace

**Handover Package**:
The standardized deployment artifact (`docker-compose.yml`, configuration template, release image access, and operational guide) delivered when a **Client Instance** is handed over to a buyer.
_Avoid_: Source bundle, installer zip, raw repo

### Core Inventory Domain

**Barang**:
A tracked inventory item identified by a unique SKU code, assigned one **Satuan**, and optionally grouped under a **Kategori**.
_Avoid_: Produk, item, material, SKU (as the entity name)

**Kategori**:
An optional classification label used to group **Barang** for filtering and reporting.
_Avoid_: Grup, jenis, tag

**Satuan**:
The single base unit of measurement (e.g., `pcs`, `dus`, `kg`, `liter`) attached to a **Barang** for recording its quantities.
_Avoid_: UoM, unit konversi, kemasan

**Mutasi Stok**:
An immutable, append-only ledger entry recording a change in **Sisa Stok** for a **Barang** (`MASUK`, `KELUAR`, `OPNAME`, or `VOID`).
_Avoid_: Transaksi, log stok, histori

**Sisa Stok**:
The current non-negative available quantity of a **Barang**, derived from the sum of its **Mutasi Stok** entries and cached atomically on the **Barang**.
_Avoid_: Saldo, qty, stok akhir

**Stok Opname**:
A physical stock count adjustment where actual warehouse quantity is recorded with a mandatory note, generating a **Mutasi Stok** for the difference against **Sisa Stok**.
_Avoid_: Audit stok, koreksi manual, penyesuaian bebas
