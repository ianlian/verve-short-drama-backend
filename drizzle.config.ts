import type { Config } from 'drizzle-kit';

export default {
  schema: './src/db/schema.ts',
  out: './verve-short-drama-backend-dbout',
  driver: 'd1-http',
  dialect: 'sqlite',
  dbCredentials: {
    accountId: '30faf0ec81f0c64778f0b5dda1e4f87b', // Replace with your Cloudflare Account ID
    databaseId: 'f08ffdd2-0f31-4e1f-ad73-942297e4fcf8',
    token: 'fVq1rGtQzBsriv6padi_a6yScWZYJSa7Zu16huDu', // Replace with your D1 API Token
  },
  verbose: true,
  strict: true,
} satisfies Config;