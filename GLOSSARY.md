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
A tracked inventory item identified by a unique SKU code, assigned one **Satuan**, and optionally associated with a **Kategori** and a **Merek**.
_Avoid_: Produk, item, material, SKU (as the entity name)

**Kategori**:
An optional classification label used to group **Barang** for filtering and reporting.
_Avoid_: Grup, jenis, tag

**Merek**:
An optional brand or manufacturer label assigned to a **Barang** for catalog organization and filtering.
_Avoid_: Brand, pabrikan, label

**Satuan**:
The single base unit of measurement (e.g., `pcs`, `dus`, `kg`, `liter`) attached to a **Barang** for recording its quantities.
_Avoid_: UoM, unit konversi, kemasan

**Mutasi Stok**:
An immutable, append-only ledger entry recording a change in **Sisa Stok** for a **Barang** within a **Gudang** (`MASUK`, `KELUAR`, `OPNAME`, `PENYESUAIAN`, `TRANSFER_KELUAR`, `TRANSFER_MASUK`, `REVALUASI`, `RETUR_PEMBELIAN`, or `VOID`).
_Avoid_: Transaksi, log stok, histori

**Sisa Stok**:
The current non-negative available quantity of a **Barang** within a **Gudang**, derived from its **Mutasi Stok** entries and aggregated globally across all **Gudang**.
_Avoid_: Saldo, qty, stok akhir

**Stok Opname**:
A periodic physical stock count session for one or more **Barang** within a **Gudang**, recording counted quantities and generating `OPNAME` **Mutasi Stok** entries for non-zero variances against **Sisa Stok**.
_Avoid_: Audit stok, koreksi manual, penyesuaian bebas

**Penyesuaian Stok**:
An operational document identified by a **Nomor Dokumen** that records an ad-hoc, reason-coded stock correction (`PENYESUAIAN`) for one or more **Barang** in a **Gudang**, distinct from a periodic **Stok Opname**.
_Avoid_: Koreksi manual, penyesuaian bebas, edit stok

**Transfer Stok**:
An operational document identified by a **Nomor Dokumen** that moves **Barang** from a source **Gudang** to a destination **Gudang**, generating paired `TRANSFER_KELUAR` and `TRANSFER_MASUK` **Mutasi Stok** entries.
_Avoid_: Mutasi antar cabang, pindah barang, relokasi

### Warehouse Structure

**Gudang**:
A physical or logical storage facility where **Sisa Stok** and **Mutasi Stok** are tracked independently for each **Barang**.
_Avoid_: Cabang (as storage entity), depot, storehouse

**Zona Gudang**:
An optional functional subdivision within a **Gudang** used to group **Lokasi Gudang** by storage area or handling characteristics.
_Avoid_: Seksi, blok, area bebas

**Lokasi Gudang**:
An optional rack, shelf, or bin identifier within a **Gudang** (optionally under a **Zona Gudang**) indicating where a **Barang** is placed.
_Avoid_: Rak bebas, slot, alamat stok

### Counterparties & Operational Documents

**Pemasok**:
An external vendor or distributor from which **Barang** are requested, ordered, received, or returned.
_Avoid_: Supplier, vendor, distributor

**Pelanggan**:
An external organization or individual that receives outgoing **Barang** deliveries.
_Avoid_: Customer, klien, pembeli

**Nomor Dokumen**:
An immutable, system-generated unique identifier assigned to an operational document upon creation and referenced by its resulting **Mutasi Stok** entries.
_Avoid_: Kode transaksi, nomor urut manual, ID dokumen

**Barang Masuk**:
An operational document identified by a **Nomor Dokumen** recording the receipt of one or more **Barang** into a **Gudang**, generating `MASUK` **Mutasi Stok** entries upon posting.
_Avoid_: Stok masuk bebas, penerimaan manual, goods receipt

**Barang Keluar**:
An operational document identified by a **Nomor Dokumen** recording the outgoing issue of one or more **Barang** from a **Gudang** for an operational reason, generating `KELUAR` **Mutasi Stok** entries upon posting.
_Avoid_: Stok keluar bebas, pengeluaran manual, sales order

**Permintaan Pembelian**:
An internal operational document identified by a **Nomor Dokumen** requesting procurement of one or more **Barang** for a target **Gudang** prior to conversion into one or more **Pesanan Pembelian**.
_Avoid_: Bon permintaan, requisition, purchase request bebas

**Pesanan Pembelian**:
An operational document identified by a **Nomor Dokumen** issued to a **Pemasok** specifying ordered **Barang**, quantities, net unit prices, and expected delivery date into a target **Gudang**.
_Avoid_: Surat beli, order pemasok, purchase order bebas

**Retur Pembelian**:
An operational document identified by a **Nomor Dokumen** recording the return of **Barang** from a **Gudang** to a **Pemasok**, generating `RETUR_PEMBELIAN` **Mutasi Stok** entries upon posting.
_Avoid_: Nota retur manual, pengembalian bebas

**Persetujuan**:
A controlled review request on an operational document that must be approved before its downstream status transition or **Mutasi Stok** posting is executed.
_Avoid_: Otorisasi bebas, ACC manual

### Valuation & Costing

**Valuasi Stok**:
The monetary value of available **Barang** inventory in the **Client Instance**'s configured currency, tracked per **Gudang** and aggregated globally.
_Avoid_: Nilai aset bebas, stok rupiah, valuasi akuntansi

**Biaya Rata-Rata Satuan**:
The moving weighted average unit cost of a **Barang** within a **Gudang**, recalculated automatically upon costed incoming **Mutasi Stok**.
_Avoid_: HPP manual, harga rata-rata bebas, cost layer

**Revaluasi Biaya**:
A controlled, note-backed adjustment to a **Barang**'s **Biaya Rata-Rata Satuan** and **Valuasi Stok** in a **Gudang** without changing **Sisa Stok**, recorded as an append-only `REVALUASI` **Mutasi Stok** entry.
_Avoid_: Edit harga modal, ubah HPP langsung

### Access Control

**Peran**:
A named set of **Hak Akses** assigned to a user account governing access across a **Client Instance**.
_Avoid_: Jabatan, level akses, grup user

**Hak Akses**:
A granular authorization capability for a specific operational domain and action, granted through a **Peran** to control navigation and permitted operations.
_Avoid_: Privilege, kapabilitas, flag akses
