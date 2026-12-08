import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const creators = sqliteTable('creators', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const rooms = sqliteTable('rooms', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  creatorId: text('creator_id')
    .notNull()
    .references(() => creators.id),
  creatorName: text('creator_name').notNull(),
  passcodeHash: text('passcode_hash').notNull(),
  passcodeSalt: text('passcode_salt').notNull(),
  defaultCanEdit: integer('default_can_edit', { mode: 'boolean' }).notNull().default(false),
  status: text('status', { enum: ['active', 'ended'] }).notNull().default('active'),
  retentionExpiresAt: integer('retention_expires_at').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const storageQuota = sqliteTable('storage_quota', {
  id: text('id').primaryKey(),
  totalBytes: integer('total_bytes').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});
