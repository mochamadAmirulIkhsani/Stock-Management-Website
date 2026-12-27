import {
  type AnyPgColumn,
  boolean,
  integer,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["ADMIN", "STAF"]);

export const mutasiTypeEnum = pgEnum("mutasi_type", [
  "MASUK",
  "KELUAR",
  "OPNAME",
  "VOID",
]);

export const storeSettings = pgTable("store_settings", {
  id: serial("id").primaryKey(),
  businessName: text("business_name").notNull(),
  logoPath: text("logo_path"),
  addressContact: text("address_contact"),
  setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull().default("STAF"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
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

export const barang = pgTable("barang", {
  id: serial("id").primaryKey(),
  kodeSku: text("kode_sku").notNull().unique(),
  namaBarang: text("nama_barang").notNull(),
  kategoriId: integer("kategori_id").references(() => kategori.id, { onDelete: "restrict" }),
  satuanId: integer("satuan_id")
    .notNull()
    .references(() => satuan.id, { onDelete: "restrict" }),
  sisaStok: numeric("sisa_stok", { precision: 12, scale: 2 }).notNull().default("0.00"),
  stokMinimum: numeric("stok_minimum", { precision: 12, scale: 2 }).notNull().default("0.00"),
  isArchived: boolean("is_archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actorUserId: integer("actor_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  actorUsername: text("actor_username").notNull(),
  action: text("action").notNull(),
  targetUserId: integer("target_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  targetUsername: text("target_username"),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mutasiStok = pgTable("mutasi_stok", {
  id: serial("id").primaryKey(),
  barangId: integer("barang_id")
    .notNull()
    .references(() => barang.id, { onDelete: "restrict" }),
  type: mutasiTypeEnum("type").notNull(),
  quantityDelta: numeric("quantity_delta", { precision: 12, scale: 2 }).notNull(),
  resultingBalance: numeric("resulting_balance", { precision: 12, scale: 2 }).notNull(),
  note: text("note"),
  referenceMutasiId: integer("reference_mutasi_id")
    .references((): AnyPgColumn => mutasiStok.id, { onDelete: "restrict" })
    .unique(),
  dibuatOleh: integer("dibuat_oleh")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type StoreSettings = typeof storeSettings.$inferSelect;
export type User = typeof users.$inferSelect;
export type Satuan = typeof satuan.$inferSelect;
export type Kategori = typeof kategori.$inferSelect;
export type Barang = typeof barang.$inferSelect;
export type MutasiStok = typeof mutasiStok.$inferSelect;
export type AuditLog = typeof auditLog.$inferSelect;
