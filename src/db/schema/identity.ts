import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { customerSources, customerTypes } from "@/config/business";
import type { Role } from "@/config/routes";
import { oneOf, softDelete, timestamps } from "./columns";

const roles = ["customer", "designer", "admin"] as const satisfies readonly Role[];

/** 用户。字段名由 Better Auth 规定，末尾几项是本项目增加的。 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().default(""),
    /** 统一小写，由数据库约束保证，避免大小写不同产生两个账号 */
    email: varchar("email", { length: 254 }).notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    role: varchar("role", { length: 20 }).$type<Role>().notNull().default("customer"),
    /** 停用时间，为空表示正常 */
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    /** 登录手机号，供 U1 使用。验证通过后才能写入，首发保持为空（handoff 13.5） */
    loginPhone: varchar("login_phone", { length: 20 }).unique(),
    loginPhoneVerified: boolean("login_phone_verified").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    check("users_email_lowercase", sql`${table.email} = lower(btrim(${table.email}))`),
    check("users_role_valid", oneOf(table.role, roles)),
    check(
      "users_login_phone_verified",
      sql`${table.loginPhone} is null or ${table.loginPhoneVerified}`,
    ),
    index("users_role_index").on(table.role),
  ],
);

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    userId: userId(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (table) => [
    index("sessions_user_index").on(table.userId),
    index("sessions_expires_index").on(table.expiresAt),
  ],
);

/** 登录凭据。员工的密码哈希存在这里，客户没有记录。 */
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: userId(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (table) => [index("accounts_user_index").on(table.userId)],
);

/** 验证码、设置密码链接、两步验证的中间状态。identifier 只存哈希。 */
export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    index("verifications_identifier_index").on(table.identifier),
    index("verifications_expires_index").on(table.expiresAt),
  ],
);

/** 两步验证的密钥和备用码，均加密存储。 */
export const twoFactors = pgTable("two_factors", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId().unique(),
  secret: text("secret").notNull(),
  backupCodes: text("backup_codes").notNull(),
  verified: boolean("verified").notNull().default(false),
  failedVerificationCount: integer("failed_verification_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

/** 客户档案，与用户一对一。 */
export const customerProfiles = pgTable(
  "customer_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id),
    company: varchar("company", { length: 100 }),
    contactName: varchar("contact_name", { length: 50 }),
    /** 联系电话，允许重复，与登录手机号无关 */
    contactPhone: varchar("contact_phone", { length: 30 }),
    customerType: varchar("customer_type", { length: 20 }).$type<keyof typeof customerTypes>(),
    source: varchar("source", { length: 20 })
      .$type<keyof typeof customerSources>()
      .notNull()
      .default("website"),
    city: varchar("city", { length: 50 }),
    /** 内部备注，绝不返回给客户 */
    internalNote: text("internal_note"),
    ...timestamps,
    ...softDelete,
  },
  (table) => [
    check("customer_profiles_type_valid", oneOf(table.customerType, customerTypes)),
    check("customer_profiles_source_valid", oneOf(table.source, customerSources)),
  ],
);
