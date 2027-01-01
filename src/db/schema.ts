import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const mutasiTypeEnum = pgEnum("mutasi_type", [
  "MASUK",
  "KELUAR",
  "OPNAME",
  "PENYESUAIAN",
  "TRANSFER_KELUAR",
  "TRANSFER_MASUK",
  "REVALUASI",
  "RETUR_PEMBELIAN",
  "VOID",
]);

export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull().unique(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const permissions = pgTable("permissions", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  module: text("module").notNull(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: integer("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })]
);

export const storeSettings = pgTable("store_settings", {
  id: serial("id").primaryKey(),
  businessName: text("business_name").notNull(),
  logoPath: text("logo_path"),
  addressContact: text("address_contact"),
  npwp: text("npwp"),
  telepon: text("telepon"),
  emailUsaha: text("email_usaha"),
  website: text("website"),
  setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  namaLengkap: text("nama_lengkap"),
  passwordHash: text("password_hash").notNull(),
  roleId: integer("role_id")
    .notNull()
    .references(() => roles.id, { onDelete: "restrict" }),
  isActive: boolean("is_active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  firstFailedLoginAt: timestamp("first_failed_login_at", { withTimezone: true }),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  sessionVersion: integer("session_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
});

export const satuan = pgTable("satuan", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const kategori = pgTable("kategori", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const merek = pgTable("merek", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const barang = pgTable("barang", {
  id: serial("id").primaryKey(),
  kodeSku: text("kode_sku").notNull().unique(),
  namaBarang: text("nama_barang").notNull(),
  kategoriId: integer("kategori_id").references(() => kategori.id, { onDelete: "restrict" }),
  merekId: integer("merek_id").references(() => merek.id, { onDelete: "restrict" }),
  satuanId: integer("satuan_id")
    .notNull()
    .references(() => satuan.id, { onDelete: "restrict" }),
  barcode: text("barcode"),
  deskripsi: text("deskripsi"),
  hargaBeliDefault: numeric("harga_beli_default", { precision: 14, scale: 2 }),
  hargaJualDefault: numeric("harga_jual_default", { precision: 14, scale: 2 }),
  sisaStok: numeric("sisa_stok", { precision: 12, scale: 2 }).notNull().default("0.00"),
  stokMinimum: numeric("stok_minimum", { precision: 12, scale: 2 }).notNull().default("0.00"),
  isArchived: boolean("is_archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    stream: text("stream").notNull().default("SYSTEM"),
    actorUserId: integer("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorUsername: text("actor_username").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    documentNumber: text("document_number"),
    metadata: jsonb("metadata").$type<Record<string, unknown> | null>(),
    ipAddress: text("ip_address"),
    targetUserId: integer("target_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    targetUsername: text("target_username"),
    details: text("details"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_log_stream_created_at_idx").on(table.stream, table.createdAt),
  ]
);

export const gudang = pgTable("gudang", {
  id: serial("id").primaryKey(),
  kodeGudang: text("kode_gudang").notNull(),
  namaGudang: text("nama_gudang").notNull(),
  alamat: text("alamat"),
  kapasitasMaksUnit: numeric("kapasitas_maks_unit", { precision: 12, scale: 2 }),
  kapasitasMaksSlot: integer("kapasitas_maks_slot"),
  isDefault: boolean("is_default").notNull().default(false),
  isArchived: boolean("is_archived").notNull().default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const zonaGudang = pgTable("zona_gudang", {
  id: serial("id").primaryKey(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  kodeZona: text("kode_zona").notNull(),
  namaZona: text("nama_zona").notNull(),
  kapasitasMaksUnit: numeric("kapasitas_maks_unit", { precision: 12, scale: 2 }),
  kapasitasMaksSlot: integer("kapasitas_maks_slot"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const lokasiGudang = pgTable("lokasi_gudang", {
  id: serial("id").primaryKey(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  zonaId: integer("zona_id").references(() => zonaGudang.id, {
    onDelete: "set null",
  }),
  kodeLokasi: text("kode_lokasi").notNull(),
  namaLokasi: text("nama_lokasi").notNull(),
  kapasitasMaksUnit: numeric("kapasitas_maks_unit", { precision: 12, scale: 2 }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stokGudang = pgTable("stok_gudang", {
  id: serial("id").primaryKey(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  sisaStok: numeric("sisa_stok", { precision: 12, scale: 2 })
    .notNull()
    .default("0.00"),
  biayaRataRata: numeric("biaya_rata_rata", { precision: 18, scale: 4 })
    .notNull()
    .default("0.0000"),
  nilaiPersediaan: numeric("nilai_persediaan", { precision: 18, scale: 2 })
    .notNull()
    .default("0.00"),
  stokMinimum: numeric("stok_minimum", { precision: 12, scale: 2 }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documentNumberingConfig = pgTable("document_numbering_config", {
  docType: text("doc_type").primaryKey(),
  prefix: text("prefix").notNull(),
  separator: text("separator").notNull().default("-"),
  dateToken: text("date_token").notNull(),
  seqPadding: integer("seq_padding").notNull().default(4),
  resetCadence: text("reset_cadence").notNull(),
  allowManual: boolean("allow_manual").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer("updated_by").references(() => users.id, {
    onDelete: "set null",
  }),
});

export const documentNumberingCounters = pgTable(
  "document_numbering_counters",
  {
    docType: text("doc_type")
      .notNull()
      .references(() => documentNumberingConfig.docType, { onDelete: "cascade" }),
    periodKey: text("period_key").notNull(),
    lastSeq: integer("last_seq").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.docType, table.periodKey] })]
);

export const adjustmentReasons = pgTable("adjustment_reasons", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  isSystem: boolean("is_system").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pemasok = pgTable("pemasok", {
  id: serial("id").primaryKey(),
  kodePemasok: text("kode_pemasok").notNull(),
  namaPemasok: text("nama_pemasok").notNull(),
  contactPerson: text("contact_person"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  npwp: text("npwp"),
  paymentTermsDays: integer("payment_terms_days"),
  notes: text("notes"),
  isArchived: boolean("is_archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pelanggan = pgTable("pelanggan", {
  id: serial("id").primaryKey(),
  kodePelanggan: text("kode_pelanggan").notNull(),
  namaPelanggan: text("nama_pelanggan").notNull(),
  tipePelanggan: text("tipe_pelanggan"),
  contactPerson: text("contact_person"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  npwp: text("npwp"),
  notes: text("notes"),
  isArchived: boolean("is_archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mutasiStok = pgTable("mutasi_stok", {
  id: serial("id").primaryKey(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  type: mutasiTypeEnum("type").notNull(),
  quantityDelta: numeric("quantity_delta", { precision: 12, scale: 2 }).notNull(),
  resultingBalance: numeric("resulting_balance", { precision: 12, scale: 2 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 18, scale: 4 }),
  totalCostDelta: numeric("total_cost_delta", { precision: 18, scale: 2 }),
  resultingUnitCost: numeric("resulting_unit_cost", { precision: 18, scale: 4 }),
  resultingTotalValue: numeric("resulting_total_value", { precision: 18, scale: 2 }),
  note: text("note"),
  documentNumber: text("document_number"),
  documentType: text("document_type"),
  documentId: integer("document_id"),
  referenceMutasiId: integer("reference_mutasi_id")
    .references((): AnyPgColumn => mutasiStok.id, { onDelete: "restrict" })
    .unique(),
  dibuatOleh: integer("dibuat_oleh")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const penyesuaianStok = pgTable("penyesuaian_stok", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  reasonId: integer("reason_id")
    .notNull()
    .references(() => adjustmentReasons.id, { onDelete: "restrict" }),
  note: text("note").notNull(),
  status: text("status").notNull().default("DRAFT"),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  postedBy: integer("posted_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  voidNote: text("void_note"),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidedBy: integer("voided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const penyesuaianStokItems = pgTable("penyesuaian_stok_items", {
  id: serial("id").primaryKey(),
  penyesuaianId: integer("penyesuaian_id")
    .notNull()
    .references(() => penyesuaianStok.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  quantityDelta: numeric("quantity_delta", { precision: 12, scale: 2 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 18, scale: 4 }),
  note: text("note"),
  mutasiId: integer("mutasi_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
});

export const transferStok = pgTable("transfer_stok", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  sourceGudangId: integer("source_gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  destGudangId: integer("dest_gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  mode: text("mode").notNull().default("DUA_TAHAP"),
  status: text("status").notNull().default("DRAFT"),
  notes: text("notes"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  dispatchedBy: integer("dispatched_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  receivedBy: integer("received_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  voidedBy: integer("voided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidNote: text("void_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const transferStokItems = pgTable("transfer_stok_items", {
  id: serial("id").primaryKey(),
  transferStokId: integer("transfer_stok_id")
    .notNull()
    .references(() => transferStok.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 18, scale: 4 }),
  notes: text("notes"),
  mutasiKeluarId: integer("mutasi_keluar_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
  mutasiMasukId: integer("mutasi_masuk_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stokOpname = pgTable("stok_opname", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  zonaId: integer("zona_id").references(() => zonaGudang.id, {
    onDelete: "set null",
  }),
  kategoriId: integer("kategori_id").references(() => kategori.id, {
    onDelete: "set null",
  }),
  status: text("status").notNull().default("DRAFT"),
  notes: text("notes"),
  voidNote: text("void_note"),
  dibuatOleh: integer("dibuat_oleh")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  difinalisasiOleh: integer("difinalisasi_oleh").references(() => users.id, {
    onDelete: "set null",
  }),
  dibatalkanOleh: integer("dibatalkan_oleh").references(() => users.id, {
    onDelete: "set null",
  }),
  divoidOleh: integer("divoid_oleh").references(() => users.id, {
    onDelete: "set null",
  }),
  snapshotAt: timestamp("snapshot_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stokOpnameItems = pgTable("stok_opname_items", {
  id: serial("id").primaryKey(),
  stokOpnameId: integer("stok_opname_id")
    .notNull()
    .references(() => stokOpname.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  systemStokSnapshot: numeric("system_stok_snapshot", {
    precision: 12,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  snapshotLastMutasiId: integer("snapshot_last_mutasi_id"),
  countedStok: numeric("counted_stok", { precision: 12, scale: 2 }),
  variance: numeric("variance", { precision: 12, scale: 2 }),
  unitCost: numeric("unit_cost", { precision: 18, scale: 4 }),
  notes: text("notes"),
  mutasiStokId: integer("mutasi_stok_id").references(() => mutasiStok.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const barangMasuk = pgTable("barang_masuk", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  sourceType: text("source_type").notNull().default("LANGSUNG"),
  pesananPembelianId: integer("pesanan_pembelian_id").references(
    () => pesananPembelian.id,
    { onDelete: "restrict" }
  ),
  pemasokId: integer("pemasok_id").references(() => pemasok.id, {
    onDelete: "restrict",
  }),
  receivedAt: timestamp("received_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  externalRef: text("external_ref"),
  notes: text("notes"),
  status: text("status").notNull().default("DRAFT"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  postedBy: integer("posted_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  voidedBy: integer("voided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidNote: text("void_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const barangMasukItems = pgTable("barang_masuk_items", {
  id: serial("id").primaryKey(),
  barangMasukId: integer("barang_masuk_id")
    .notNull()
    .references(() => barangMasuk.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  pesananPembelianItemId: integer("pesanan_pembelian_item_id").references(
    () => pesananPembelianItems.id,
    { onDelete: "restrict" }
  ),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  hargaBeliSatuan: numeric("harga_beli_satuan", {
    precision: 18,
    scale: 4,
  }).notNull(),
  subtotal: numeric("subtotal", { precision: 18, scale: 2 }).notNull(),
  notes: text("notes"),
  mutasiId: integer("mutasi_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
});

export const barangKeluar = pgTable("barang_keluar", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  reason: text("reason").notNull(),
  pelangganId: integer("pelanggan_id").references(() => pelanggan.id, {
    onDelete: "restrict",
  }),
  issuedAt: timestamp("issued_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  externalRef: text("external_ref"),
  notes: text("notes"),
  status: text("status").notNull().default("DRAFT"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  postedBy: integer("posted_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  voidedBy: integer("voided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidNote: text("void_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const barangKeluarItems = pgTable("barang_keluar_items", {
  id: serial("id").primaryKey(),
  barangKeluarId: integer("barang_keluar_id")
    .notNull()
    .references(() => barangKeluar.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  hargaJualSatuan: numeric("harga_jual_satuan", { precision: 14, scale: 2 }),
  subtotalJual: numeric("subtotal_jual", { precision: 18, scale: 2 }),
  notes: text("notes"),
  mutasiId: integer("mutasi_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
});

export const persetujuanRequests = pgTable("persetujuan_requests", {
  id: serial("id").primaryKey(),
  documentType: text("document_type").notNull(),
  documentId: integer("document_id").notNull(),
  documentNumber: text("document_number").notNull(),
  domain: text("domain").notNull(),
  status: text("status").notNull().default("MENUNGGU"),
  cycleNumber: integer("cycle_number").notNull().default(1),
  submittedBy: integer("submitted_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedAt: timestamp("submitted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  decidedBy: integer("decided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  summaryAmountIdr: numeric("summary_amount_idr", { precision: 18, scale: 2 }),
  gudangId: integer("gudang_id").references(() => gudang.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const persetujuanHistory = pgTable("persetujuan_history", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id")
    .notNull()
    .references(() => persetujuanRequests.id, { onDelete: "cascade" }),
  documentType: text("document_type").notNull(),
  documentId: integer("document_id").notNull(),
  documentNumber: text("document_number").notNull(),
  domain: text("domain").notNull(),
  cycleNumber: integer("cycle_number").notNull().default(1),
  action: text("action").notNull(),
  actorId: integer("actor_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const permintaanPembelian = pgTable("permintaan_pembelian", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  neededByDate: timestamp("needed_by_date", { withTimezone: true }),
  suggestedPemasokId: integer("suggested_pemasok_id").references(
    () => pemasok.id,
    { onDelete: "restrict" }
  ),
  notes: text("notes"),
  status: text("status").notNull().default("DRAFT"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  approvedBy: integer("approved_by").references(() => users.id, {
    onDelete: "set null",
  }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "set null",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const permintaanPembelianItems = pgTable("permintaan_pembelian_items", {
  id: serial("id").primaryKey(),
  permintaanPembelianId: integer("permintaan_pembelian_id")
    .notNull()
    .references(() => permintaanPembelian.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  quantityRequested: numeric("quantity_requested", {
    precision: 12,
    scale: 2,
  }).notNull(),
  quantityConverted: numeric("quantity_converted", {
    precision: 12,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  estimatedUnitPrice: numeric("estimated_unit_price", {
    precision: 18,
    scale: 4,
  }),
  notes: text("notes"),
});

export const pesananPembelian = pgTable("pesanan_pembelian", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  pemasokId: integer("pemasok_id")
    .notNull()
    .references(() => pemasok.id, { onDelete: "restrict" }),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  poDate: timestamp("po_date", { withTimezone: true }).notNull().defaultNow(),
  expectedDate: timestamp("expected_date", { withTimezone: true }).notNull(),
  paymentTermsDays: integer("payment_terms_days").notNull().default(0),
  ppnPercent: numeric("ppn_percent", { precision: 5, scale: 2 })
    .notNull()
    .default("0.00"),
  subtotalNet: numeric("subtotal_net", { precision: 18, scale: 2 })
    .notNull()
    .default("0.00"),
  ppnAmount: numeric("ppn_amount", { precision: 18, scale: 2 })
    .notNull()
    .default("0.00"),
  grandTotal: numeric("grand_total", { precision: 18, scale: 2 })
    .notNull()
    .default("0.00"),
  notes: text("notes"),
  status: text("status").notNull().default("DRAFT"),
  isShortClosed: boolean("is_short_closed").notNull().default(false),
  shortCloseNote: text("short_close_note"),
  shortClosedBy: integer("short_closed_by").references(() => users.id, {
    onDelete: "set null",
  }),
  shortClosedAt: timestamp("short_closed_at", { withTimezone: true }),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  submittedBy: integer("submitted_by").references(() => users.id, {
    onDelete: "set null",
  }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  approvedBy: integer("approved_by").references(() => users.id, {
    onDelete: "set null",
  }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "set null",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  rejectedReason: text("rejected_reason"),
  revisionCount: integer("revision_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const pesananPembelianItems = pgTable("pesanan_pembelian_items", {
  id: serial("id").primaryKey(),
  pesananPembelianId: integer("pesanan_pembelian_id")
    .notNull()
    .references(() => pesananPembelian.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  quantityOrdered: numeric("quantity_ordered", {
    precision: 12,
    scale: 2,
  }).notNull(),
  quantityReceived: numeric("quantity_received", {
    precision: 12,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  quantityReturned: numeric("quantity_returned", {
    precision: 12,
    scale: 2,
  })
    .notNull()
    .default("0.00"),
  unitPrice: numeric("unit_price", { precision: 18, scale: 4 }).notNull(),
  discountType: text("discount_type").notNull().default("NONE"),
  discountValue: numeric("discount_value", { precision: 18, scale: 2 })
    .notNull()
    .default("0.00"),
  netUnitPrice: numeric("net_unit_price", {
    precision: 18,
    scale: 4,
  }).notNull(),
  lineSubtotalNet: numeric("line_subtotal_net", {
    precision: 18,
    scale: 2,
  }).notNull(),
  notes: text("notes"),
});

export const prPoConversions = pgTable("pr_po_conversions", {
  id: serial("id").primaryKey(),
  permintaanPembelianItemId: integer("permintaan_pembelian_item_id")
    .notNull()
    .references(() => permintaanPembelianItems.id, { onDelete: "restrict" }),
  pesananPembelianItemId: integer("pesanan_pembelian_item_id")
    .notNull()
    .references(() => pesananPembelianItems.id, { onDelete: "cascade" }),
  quantityConverted: numeric("quantity_converted", {
    precision: 12,
    scale: 2,
  }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const returPembelian = pgTable("retur_pembelian", {
  id: serial("id").primaryKey(),
  documentNumber: text("document_number").notNull().unique(),
  gudangId: integer("gudang_id")
    .notNull()
    .references(() => gudang.id, { onDelete: "restrict" }),
  pemasokId: integer("pemasok_id")
    .notNull()
    .references(() => pemasok.id, { onDelete: "restrict" }),
  sourceType: text("source_type").notNull().default("LANGSUNG"),
  barangMasukId: integer("barang_masuk_id").references(() => barangMasuk.id, {
    onDelete: "restrict",
  }),
  pesananPembelianId: integer("pesanan_pembelian_id").references(
    () => pesananPembelian.id,
    { onDelete: "restrict" }
  ),
  returnedAt: timestamp("returned_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  reason: text("reason").notNull(),
  notes: text("notes"),
  status: text("status").notNull().default("DRAFT"),
  createdBy: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  postedBy: integer("posted_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  cancelledBy: integer("cancelled_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  voidedBy: integer("voided_by").references(() => users.id, {
    onDelete: "restrict",
  }),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidNote: text("void_note"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const returPembelianItems = pgTable("retur_pembelian_items", {
  id: serial("id").primaryKey(),
  returPembelianId: integer("retur_pembelian_id")
    .notNull()
    .references(() => returPembelian.id, { onDelete: "cascade" }),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  lokasiId: integer("lokasi_id").references(() => lokasiGudang.id, {
    onDelete: "set null",
  }),
  barangMasukItemId: integer("barang_masuk_item_id").references(
    () => barangMasukItems.id,
    { onDelete: "restrict" }
  ),
  pesananPembelianItemId: integer("pesanan_pembelian_item_id").references(
    () => pesananPembelianItems.id,
    { onDelete: "restrict" }
  ),
  quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
  unitCostSnapshot: numeric("unit_cost_snapshot", { precision: 18, scale: 4 }),
  totalCostSnapshot: numeric("total_cost_snapshot", {
    precision: 18,
    scale: 2,
  }),
  notes: text("notes"),
  mutasiId: integer("mutasi_id").references(() => mutasiStok.id, {
    onDelete: "restrict",
  }),
});

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    recipientUserId: integer("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    groupCode: text("group_code").notNull(),
    eventType: text("event_type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    documentType: text("document_type"),
    documentId: integer("document_id"),
    documentNumber: text("document_number"),
    href: text("href"),
    dedupKey: text("dedup_key"),
    isRead: boolean("is_read").notNull().default(false),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("notifications_recipient_read_created_idx").on(
      table.recipientUserId,
      table.isRead,
      table.createdAt
    ),
    index("notifications_dedup_key_idx").on(table.dedupKey),
  ]
);

export const notificationAlertStates = pgTable("notification_alert_states", {
  dedupKey: text("dedup_key").primaryKey(),
  groupCode: text("group_code").notNull(),
  alertLevel: text("alert_level").notNull().default("ACTIVE"),
  isActive: boolean("is_active").notNull().default(true),
  lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const userNotificationPreferences = pgTable(
  "user_notification_preferences",
  {
    userId: integer("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    lowStockEnabled: boolean("low_stock_enabled").notNull().default(true),
    operationalEnabled: boolean("operational_enabled").notNull().default(true),
    securityEnabled: boolean("security_enabled").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  }
);

export type Role = typeof roles.$inferSelect;
export type Permission = typeof permissions.$inferSelect;
export type RolePermission = typeof rolePermissions.$inferSelect;
export type StoreSettings = typeof storeSettings.$inferSelect;
export type SystemSetting = typeof systemSettings.$inferSelect;
export type User = typeof users.$inferSelect;
export type Satuan = typeof satuan.$inferSelect;
export type Kategori = typeof kategori.$inferSelect;
export type Merek = typeof merek.$inferSelect;
export type Barang = typeof barang.$inferSelect;
export type Gudang = typeof gudang.$inferSelect;
export type ZonaGudang = typeof zonaGudang.$inferSelect;
export type LokasiGudang = typeof lokasiGudang.$inferSelect;
export type StokGudang = typeof stokGudang.$inferSelect;
export type DocumentNumberingConfig = typeof documentNumberingConfig.$inferSelect;
export type DocumentNumberingCounter = typeof documentNumberingCounters.$inferSelect;
export type AdjustmentReason = typeof adjustmentReasons.$inferSelect;
export type Pemasok = typeof pemasok.$inferSelect;
export type Pelanggan = typeof pelanggan.$inferSelect;
export type MutasiStok = typeof mutasiStok.$inferSelect;
export type PenyesuaianStok = typeof penyesuaianStok.$inferSelect;
export type PenyesuaianStokItem = typeof penyesuaianStokItems.$inferSelect;
export type TransferStok = typeof transferStok.$inferSelect;
export type TransferStokItem = typeof transferStokItems.$inferSelect;
export type StokOpname = typeof stokOpname.$inferSelect;
export type StokOpnameItem = typeof stokOpnameItems.$inferSelect;
export type BarangMasuk = typeof barangMasuk.$inferSelect;
export type BarangMasukItem = typeof barangMasukItems.$inferSelect;
export type BarangKeluar = typeof barangKeluar.$inferSelect;
export type BarangKeluarItem = typeof barangKeluarItems.$inferSelect;
export type PersetujuanRequest = typeof persetujuanRequests.$inferSelect;
export type PersetujuanHistoryRow = typeof persetujuanHistory.$inferSelect;
export type PermintaanPembelian = typeof permintaanPembelian.$inferSelect;
export type PermintaanPembelianItem = typeof permintaanPembelianItems.$inferSelect;
export type PesananPembelian = typeof pesananPembelian.$inferSelect;
export type PesananPembelianItem = typeof pesananPembelianItems.$inferSelect;
export type PrPoConversion = typeof prPoConversions.$inferSelect;
export type ReturPembelian = typeof returPembelian.$inferSelect;
export type ReturPembelianItem = typeof returPembelianItems.$inferSelect;
export type AuditLog = typeof auditLog.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type NotificationAlertState = typeof notificationAlertStates.$inferSelect;
export type UserNotificationPreference =
  typeof userNotificationPreferences.$inferSelect;
