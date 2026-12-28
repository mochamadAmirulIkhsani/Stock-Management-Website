# Single-Role Global Dynamic RBAC with Permission-Driven Access

Each user account in a **Client Instance** holds exactly one active database-backed **Peran** mapped to a fixed `<modul>:<aksi>` **Hak Akses** catalog applied globally across all **Gudang**, with implicit wildcard bypass reserved for `Super Admin` and 100% permission-driven guards across navigation, Quick Create, Global Search, and server routes.

## Considered Options

- **Multi-Role Assignment per User**: Letting one user hold several **Peran** simultaneously, rejected because role union/conflict rules add administrative complexity to a turnkey **Client Instance**; bespoke combinations are modeled cleanly as custom **Peran**.
- **Per-Warehouse Access Control (`user_warehouses`)**: Restricting user accounts to specific **Gudang** subsets from the start, rejected because it complicates cross-warehouse **Transfer Stok** and consolidated reporting when single-tenant buyers do not require branch isolation yet.
- **Role-Name Checks Combined with Permissions**: Keeping hardcoded role checks (such as v1 `role === "ADMIN"`) alongside permissions, rejected because custom **Peran** would drift out of sync with sidebar visibility and API access.
- **Migrating v1 `ADMIN` to `Admin` Instead of `Super Admin`**: Mapping legacy admins to the new operational `Admin` role, rejected because `Admin` excludes user management, role management, activity logs, and system settings, which would silently lock existing **Client Instance** owners out of administration after upgrade.

## Consequences

- Operational forms and report filters use dedicated lightweight active-reference lookup endpoints (`{ id, kode, nama }`) so roles like `Staf Gudang` can select a **Gudang** or **Pelanggan** without granting full module-management visibility (`gudang:view`, `pelanggan:view`) in the sidebar.
- Upgrading v1 `STAF` accounts to `Staf Gudang` splits **Stok Opname** into counting (`stok_opname:create`) and ledger posting (`stok_opname:finalize`, restricted to `Manajer Gudang` and above) so legacy staff cannot unilaterally alter **Sisa Stok**.
- `Super Admin` accounts are protected against last-active lockout via `SELECT ... FOR UPDATE`, and password resets/changes immediately revoke all active sessions by incrementing `session_version`.
- Controlled valuation mutations (**Revaluasi Biaya** and manual unit-cost overrides on positive adjustments/opname) are gated by `valuasi_stok:manage` (default `Super Admin` and `Admin`), distinct from read-only `valuasi_stok:view` shared with `Pemantau`.
- **Persetujuan** authorization is split into explicit domain-scoped **Hak Akses** — `persetujuan_inventaris:approve` (default `Super Admin`, `Admin`, `Manajer Gudang`) and `persetujuan_pembelian:approve` (default `Super Admin`, `Admin`) — while `persetujuan:view` filters queues to the user's approvable domains and own submissions.
- Two explicit security-governance operations from Milestone 1 remain `Super Admin`-only exceptions (`POST /api/admin/users/[id]/unlock` for early brute-force lockout release and `POST /api/pengaturan/keamanan/paksa-keluar` for instance-wide session revocation) so lower administrative roles cannot bypass lockout controls or evict active `Super Admin` sessions.
