# Per-Warehouse Moving Weighted Average Valuation with Immutable Ledger Snapshots

**Valuasi Stok** is calculated in the **Client Instance**'s single configured currency (default IDR) using Moving Weighted Average (MWA) per **Gudang** (`stok_gudang`), with 4 immutable valuation snapshot columns (`unit_cost`, `total_cost_delta`, `resulting_unit_cost`, `resulting_total_value`; `numeric(18,4)` for unit cost and `numeric(18,2)` for total value) persisted on every new **Mutasi Stok** row for deterministic as-of-date reporting.

## Considered Options

- **FIFO Cost Layers**: Tracking per-receipt cost layers, rejected because layer reconstruction on `VOID` reversals and two-step **Transfer Stok** adds high schema and operational complexity for a turnkey **Client Instance**.
- **Global Single MWA per Barang**: Sharing one **Biaya Rata-Rata Satuan** across all **Gudang**, rejected because it cannot reflect regional purchasing cost differences across warehouses.
- **Ledger Replay on `VOID`**: Recomputing and overwriting historical valuation snapshots after a voided entry, rejected because it violates append-only immutability (`docs/adr/0002-append-only-stock-ledger.md`) and alters previously exported period reports; instead, `VOID` reverses the original row's exact `unit_cost` prospectively.
- **Omitting Snapshots on `mutasi_stok`**: Storing only current **Biaya Rata-Rata Satuan** on `stok_gudang`, rejected because historical as-of-date valuation reports would require full ledger replay or become unsupported.
- **Omitting Controlled Revaluasi Biaya**: Leaving migrated v1 stock valued at `Rp 0` until depleted, rejected because existing v1 buyers need an auditable way to initialize opening unit costs (`REVALUASI` with `quantity_delta = 0.00`, gated by `valuasi_stok:manage`).

## Consequences

- **Barang Masuk** (`MASUK`) recalculates MWA from line unit cost; **Barang Keluar** (`KELUAR`) and purchase returns deduct inventory at the **Gudang**'s current **Biaya Rata-Rata Satuan** (preventing negative inventory value even when purchase prices fluctuate); **Transfer Stok** locks origin **Biaya Rata-Rata Satuan** on `TRANSFER_KELUAR` and feeds it into destination MWA on `TRANSFER_MASUK`.
- Upgraded v1 **Client Instances** leave legacy `mutasi_stok` cost snapshot columns `NULL` and initialize `stok_gudang` cost to `0` with a `"Biaya Belum Diatur"` indicator until costed receipts or **Revaluasi Biaya** occur; `barang.hargaBeliDefault` remains prefill-only.
