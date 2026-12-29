# Append-Only Multi-Warehouse Stock Ledger with Strict Non-Negative Balance

All inventory changes are recorded as immutable **Mutasi Stok** rows (`MASUK`, `KELUAR`, `OPNAME`, `PENYESUAIAN`, `TRANSFER_KELUAR`, `TRANSFER_MASUK`, `REVALUASI`, `RETUR_PEMBELIAN`, `VOID`) scoped to a **Gudang** and **Barang**, while authoritative per-warehouse **Sisa Stok** (`stok_gudang`) and the global cached total (`barang.sisa_stok`) are updated atomically inside a PostgreSQL transaction using deterministic `SELECT ... FOR UPDATE` row locking, rejecting any mutation or document-level `VOID` that would produce a negative balance.

## Considered Options

- **Direct Counter Updates**: Simpler `UPDATE` statements on stock columns without an authoritative ledger, rejected because silent edits break auditability.
- **Allowing Negative Stock**: Letting outbound or reversal mutations go below zero with warnings, rejected because it masks missing receipts and corrupts inventory accuracy.
- **Mutable History (Edit/Delete Past Mutations)**: Allowing edits or deletion of historical entries, rejected because it destroys the audit trail; posted numbered documents are reversed atomically via document-level `VOID` entries (with single-row `VOID` retained for legacy v1 rows without a **Nomor Dokumen**).
- **Mandatory Bin-Level Stock Tracking (`(gudang_id, lokasi_id, barang_id)`)**: Enforcing ledger balances per **Lokasi Gudang**, rejected because it adds heavy scanning friction for operations without strict bin scanning; **Zona Gudang** and **Lokasi Gudang** remain optional placement metadata while authoritative balances stay at the **Gudang** level.
- **Single-Step Transfers Only / Reusing `MASUK`/`KELUAR`/`OPNAME` Types**: Treating transfers and adjustments as plain `MASUK`/`KELUAR`/`OPNAME` mutations without an in-transit state, rejected because it obscures in-transit stock and pollutes external movement and valuation reports.
- **Full Warehouse Freeze During Stok Opname**: Blocking all **Mutasi Stok** in a **Gudang** while a physical count is open, rejected because it halts live operations; instead, **Stok Opname** captures reference balances at draft creation and rejects finalization if conflicting mutations occurred before confirmation.

## Consequences

- Multi-line documents and **Transfer Stok** operations must acquire `FOR UPDATE` locks in deterministic ascending `(gudang_id, barang_id)` / `barang_id` order to prevent deadlocks.
- `mutasi_stok.resulting_balance` records the post-mutation **Sisa Stok** for that **(Gudang, Barang)** pair, while `barang.sisa_stok` stays synchronized as the global sum across all **Gudang**.
- Upgrading existing v1 **Client Instances** auto-provisions `Gudang Utama` (`GDG-UTAMA`) and attributes legacy **Mutasi Stok** and **Sisa Stok** to it without modifying historical `quantity_delta` or `resulting_balance`.
- Each new **Mutasi Stok** row also persists immutable valuation snapshots (`unit_cost`, `total_cost_delta`, `resulting_unit_cost`, `resulting_total_value`; `NULL` on legacy v1 rows), with `REVALUASI` recording zero-quantity cost adjustments (`quantity_delta = 0.00`) and `VOID` applying prospective exact-cost reversals without rewriting historical entries (`docs/adr/0004-moving-weighted-average-valuation.md`).
