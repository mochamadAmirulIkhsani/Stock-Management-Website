# Append-Only Stock Ledger with Strict Non-Negative Balance

All inventory changes are recorded as immutable **Mutasi Stok** rows (`MASUK`, `KELUAR`, `OPNAME`, `VOID`), while **Sisa Stok** on **Barang** is updated atomically inside a PostgreSQL transaction using row-level locking (`SELECT ... FOR UPDATE`), rejecting any mutation that would result in a negative balance.

## Considered Options

- **Direct Counter Updates**: Simpler `UPDATE` statements on a stock column without an authoritative ledger, rejected because silent edits break auditability.
- **Allowing Negative Stock**: Letting `Barang Keluar` go below zero with warnings, rejected because it masks missing `Barang Masuk` entries and corrupts inventory accuracy.
- **Mutable History (Edit/Delete Past Mutations)**: Allowing admins to edit or delete old entries, rejected because it destroys the audit trail; errors are corrected via explicit `VOID` reversal mutations instead.
