import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const apps = sqliteTable('apps', {
    bundleId: text('bundle_id').primaryKey(),
    appDomain: text('app_domain'),
    videoDomain: text('video_domain'),
    keyId: text('key_id'),
    issuerId: text('issuer_id'),
    privateKey: text('private_key'),
    sharedSecret: text('shared_secret'),
    isTesting: integer('is_testing', { mode: 'boolean' }).default(false),
});

export const users = sqliteTable('users', {
    // 优化：ID 使用 D1 内置的 uuid() 生成，简化应用层逻辑
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    appleUserId: text('apple_user_id').unique(), // 登录后回填，是识别用户的关键
    email: text('email'),
    name: text('name'),
    profileImageUrl: text('profile_image_url'),
    country: text('country'),
    currency: text('currency'),
    language: text('language'),
    bio: text('bio'),
    isAppleLogin: integer('is_apple_login', { mode: 'boolean' }).default(false),
    isTestUser: integer('is_test_user', { mode: 'boolean' }).default(false),
    coinBalance: integer('coin_balance').notNull().default(0),
    appDomain: text('app_domain'),
    bundleId: text('bundle_id'),
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
});

export const refreshTokens = sqliteTable('refresh_tokens', {
    id: integer('id').primaryKey({ autoIncrement: true }),

    // 关键安全点：不直接存储 token，而是存储其哈希值
    // 这样即使数据库被拖库，攻击者也无法直接使用这些 token
    tokenHash: text('token_hash').notNull().unique(),

    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: text("expires_at").notNull(), // Refresh Token 自身的过期时间
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
}, (table) => ({
    userIdIdx: index('idx_refresh_tokens_user_id').on(table.userId),
}));

export const devices = sqliteTable('devices', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    // 优化：明确外键关系，并在用户删除时级联删除其设备记录
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    idfv: text('idfv').notNull().unique(),
    appVersion: text('app_version'),
    bundleId: text('bundle_id'),
    lastSeenAt: text('last_seen_at').notNull().$defaultFn(() => new Date().toISOString()),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
}, (table) => ({
    // 优化：为 userId 添加索引，方便查询一个用户下的所有设备
    userIdIdx: index('idx_devices_user_id').on(table.userId),
}));

export const subscriptions = sqliteTable('subscriptions', {
    // 优化：使用自增ID更简单，因为 originalTransactionId 才是业务上的唯一标识
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    originalTransactionId: text('original_transaction_id').notNull().unique(),
    latestTransactionId: text('latest_transaction_id').notNull(),
    productId: text('product_id').notNull(),
    status: text('status', { enum: ['active', 'canceled', 'expired', 'in_grace_period', 'on_hold'] }).notNull(),
    expiresAt: text('expires_at').notNull(),
    purchasedAt: text('purchased_at').notNull(),
    provider: text('provider').default('apple_app_store'),
    isTrialPeriod: integer('is_trial_period', { mode: 'boolean' }).default(false),
    renewDisableTimes: integer('renew_disable_times').default(0), // 记录续订失败次数
    didRenewTimes: integer('did_renew_times').default(0),
    resubscribeTimes: integer('resubscribe_times').default(0), // 记录用户重新订阅次数
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
}, (table) => ({
    userIdIdx: index('idx_subscriptions_user_id').on(table.userId),
}));

// 优化：合并 iap_from_app 和 tips_transactions 到一个通用的 `transactions` 表
// 因为它们本质上都是交易记录，可以通过一个 `type` 字段来区分
export const transactions = sqliteTable('transactions', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['tip', 'iap_coin_purchase', 'initial_subscription'] }).notNull(),
    provider: text('provider').notNull(), // e.g., 'apple_app_store', 'stripe'
    providerTransactionId: text('provider_transaction_id').notNull(),
    productId: text('product_id').notNull(),
    amount: integer('amount').notNull(), // 交易金额（以最小单位，如分为单位）
    currency: text('currency').notNull().default('USD'),
    status: text('status', { enum: ['completed', 'pending', 'failed'] }).notNull(),
    // 使用 JSON 存储可变的元数据，非常灵活
    metadata: text('metadata', { mode: 'json' }), // e.g., { characterId: '...', deviceInfo: '...' }
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
}, (table) => ({
    userIdIdx: index('idx_transactions_user_id').on(table.userId),
    providerTxIdIdx: uniqueIndex('idx_transactions_provider_tx_id').on(table.provider, table.providerTransactionId),
}));

export const apple_webhooks = sqliteTable('apple_webhooks', {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    notificationType: text('notification_type'),
    subtype: text('subtype'),
    bundleId: text('bundle_id'),
    originalTransactionId: text('original_transaction_id'),
    // 优化：直接存储完整的 JWS 签名负载，验证后才解析，不提前分拆
    signedPayload: text('signed_payload').notNull(),
    decodedPayload: text('decoded_payload', { mode: 'json' }).$type<any>(),
    processed: integer('processed', { mode: 'boolean' }).default(false), // 标记是否已处理
    error: text('error'), // 记录处理失败时的错误信息
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
}, (table) => ({
    bundleIdIdx: index('idx_apple_webhooks_bundle_id').on(table.bundleId),
    originalTransactionIdIdx: index('idx_apple_webhooks_original_transaction_id').on(table.originalTransactionId),
}));

export const system_settings = sqliteTable('system_settings', {
    sname: text('sname').primaryKey(),
    svalue: text('svalue'),
});

export const contact_support = sqliteTable('contact_support', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }), // 用户删除后，支持请求仍保留
    name: text('name'),
    email: text('email').notNull(),
    content: text('content').notNull(),
    status: text('status', { enum: ['open', 'in_progress', 'closed'] }).default('open'),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
});

export const shows = sqliteTable('shows', {
  id: text('id').notNull().primaryKey(),
  title: text('title').notNull(),
  folder_name: text('folder_name').notNull().unique(),
  thumbnail_url: text('thumbnail_url'),
  episode_count: integer('episode_count').notNull().default(0),
});

