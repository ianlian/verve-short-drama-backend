import { Hono } from "hono";
import { Env } from "./types";
import { jwtMiddlewareHandler } from './auth/handle-middleware';
import { handleRefresh, handleLogout, handleAuthValidate } from './auth/handle-auth';
import { handleSessionStart, handleSubscriptionApple, handleAuthAppleLink } from './auth/handle-session';
import { handleAppleWebhook } from "./apple/webhook";
import { showsApp } from "./api/shows";

const app = new Hono<{ Bindings: Env }>();

// --- 登录路由：生成 JWT ---
app.post('/api/sessions/start', handleSessionStart);
// --- 刷新会话 ---
app.post('/api/auth/refresh', handleRefresh);
// --- 终止会话 ---
app.post('/api/auth/logout', handleLogout);
// --- Apple webhook ---
app.post('/apple/webhook', handleAppleWebhook);

// Create a new Hono instance for protected routes to easily apply middleware
const protectedApi = new Hono<{ Bindings: Env }>();
// Apply the jwt middleware to this entire group of routes
protectedApi.use('*', jwtMiddlewareHandler);
// --- SSE 认证中间件：验证 JWT ---
//protectedApi.all('/sses/*', handleSessionIdRoute);
// --- 第二阶段：用户付费/恢复购买 (匿名转付费阶段) ---
protectedApi.post('/subscriptions/apple', handleSubscriptionApple);
// --- 第三阶段：用户登录 (匿名/付费 -> 完全认证阶段) ---
protectedApi.post('/auth/apple/link', handleAuthAppleLink);
protectedApi.post('/auth/validate', handleAuthValidate);

protectedApi.route('/shows', showsApp);

// 优化 2：为受保护的 API 添加自定义的 404 Not Found 处理
protectedApi.all("*", (c) => {
  console.log("Protected API 404: Route not found for path:", c.req.path);
  return c.json({ error: "API route not found" }, 404);
});

app.route('/api', protectedApi);

app.all("*", (c) => {
  return c.text("Not Found", 404);
});

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    console.log("cron processed");
    console.log("执行定时任务:", controller.cron);

    // 根据cron表达式执行不同的定时任务
    if (controller.cron === "*/5 * * * *") {
      //await handleCronWorker(env, ctx);
    } else if (controller.cron === "10 11 * * *") {
      // 每天11:10执行的早上问候
      //await handleScheduledMorningCall(env, ctx);
    } else if (controller.cron === "25 * * * *") {
      //await handleCronWorker(env, ctx);
    }
  },

  queue: async (
    batch: MessageBatch,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> => {
    //await handleQueueWorker(batch, env, ctx);
  },

  fetch: app.fetch,
} satisfies ExportedHandler<Env>;


//export default app;
