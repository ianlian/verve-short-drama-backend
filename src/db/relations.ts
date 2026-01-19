import { relations } from 'drizzle-orm';
import {
  users,
  refreshTokens,
  devices,
  subscriptions,
  transactions,
  apple_webhooks,
  system_settings,
  contact_support,
} from './schema';

export const appUsersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  devices: many(devices),
  subscriptions: many(subscriptions),
  transactions: many(transactions),
  contactSupports: many(contact_support),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  appUser: one(users, {
    fields: [refreshTokens.userId],
    references: [users.id],
  }),
}));

export const devicesRelations = relations(devices, ({ one }) => ({
  appUser: one(users, {
    fields: [devices.userId],
    references: [users.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  appUser: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  appUser: one(users, {
    fields: [transactions.userId],
    references: [users.id],
  }),
}));



export const appleWebhooksRelations = relations(apple_webhooks, () => ({
  // No foreign keys
}));

export const systemSettingsRelations = relations(system_settings, () => ({
  // No foreign keys
}));

export const contactSupportRelations = relations(contact_support, ({ one }) => ({
  appUser: one(users, {
    fields: [contact_support.userId],
    references: [users.id],
  }),
}));
