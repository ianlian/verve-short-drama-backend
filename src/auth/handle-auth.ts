import { sign } from 'hono/jwt';
import { Context } from 'hono'; // Import Context
import { getDrizzleDB, DrizzleDB } from '../db'; // 假设你的 Drizzle 实例类型为 DrizzleDb
import { refreshTokens, users, system_settings } from '../db/schema';
import { eq } from 'drizzle-orm';
import { Env } from '../types';

// --- 辅助函数 ---

// 辅助函数：哈希字符串 (SHA-256) - 这个函数可以放在一个通用的 utils 文件中
async function hashString(input: string): Promise<string> {
  const buffer = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// 定义返回的双令牌结构
export interface TokenPair {
  userId: string; // 用户 ID
  accessToken: string;
  refreshToken: string;
}

// --- 核心认证函数 ---

/**
 * 处理用户登录，验证凭证后，签发并存储新的令牌对。
 * @param db - Drizzle 数据库实例
 * @param user - 已验证的用户对象
 * @param jwtSecret - 用于签发 Access Token 的密钥
 * @returns 返回一个包含 accessToken 和 refreshToken 的对象
 */
export async function handleLogin(db: DrizzleDB, user: typeof users.$inferSelect, jwtSecret: string): Promise<TokenPair> {
  // 1. 生成 Access Token (生命周期短)
  const accessTokenPayload = {
    sub: user.id,
    rol: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + (60 * 60), // 1 小时
  };
  const accessToken = await sign(accessTokenPayload, jwtSecret);

  // 2. 生成并存储 Refresh Token (生命周期长)
  const refreshToken = crypto.randomUUID();
  const refreshTokenExpiresAt = new Date(Date.now() + (60 * 60 * 24 * 60 * 1000)).toISOString(); // 60天
  const refreshTokenHash = await hashString(refreshToken);

  await db.insert(refreshTokens).values({
    tokenHash: refreshTokenHash,
    userId: user.id,
    expiresAt: refreshTokenExpiresAt,
  });

  // 4. 返回原始的双令牌和订阅产品信息
  return {
    userId: user.id,
    accessToken: accessToken,
    refreshToken: refreshToken,
  };
}


/**
 * 处理刷新会话的 Hono 处理器。
 * 用一个长生命周期的 Refresh Token，换取一对全新的、短生命周期的 Access Token 和长生命周期的 Refresh Token。
 * @param c - Hono Context 对象
 * @returns Hono Response
 */
export async function handleRefresh(c: Context<{ Bindings: Env }>) {
  const { refreshToken } = await c.req.json();
  if (!refreshToken) {
    return c.json({ error: "Refresh token is required" }, 400);
  }

  const db = getDrizzleDB(c.env.DB);

  try {
    const tokenHash = await hashString(refreshToken);

    // 1. 查找并验证 Refresh Token
    const existingToken = await db.query.refreshTokens.findFirst({
      where: eq(refreshTokens.tokenHash, tokenHash),
    });

    if (!existingToken) {
      return c.json({ error: 'Invalid refresh token' }, 401);
    }

    // 2. 立即作废旧的 Refresh Token
    await db.delete(refreshTokens).where(eq(refreshTokens.id, existingToken.id));

    if (new Date(existingToken.expiresAt) < new Date()) {
      return c.json({ error: 'Refresh token expired' }, 401);
    }

    // 3. 获取用户信息
    const user = await db.query.users.findFirst({
      where: eq(users.id, existingToken.userId),
    });

    if (!user) {
      return c.json({ error: 'User not found for the given refresh token' }, 500);
    }

    // 4. 验证通过，调用 handleLogin 签发全新的一对令牌 (代码复用！)
    const tokenPair = await handleLogin(db, user, c.env.JWT_SECRET);
    return c.json(tokenPair);

  } catch (error: any) {
    console.error("Refresh token error:", error);
    return c.json({ error: error.message }, 500);
  }
}

/**
 * 验证 JWT Token 的 Hono 处理器。
 * 从 Hono Context 中获取 JWT Payload，并根据其存在和有效性返回验证结果。
 * @param c - Hono Context 对象
 * @returns Hono Response
 */
export async function handleAuthValidate(c: Context<{ Bindings: Env }>) {
  try {
    const jwtPayload = c.get('jwtPayload'); // JWT middleware should have populated this

    if (jwtPayload && jwtPayload.sub) {
      // Token is valid and contains a subject (userId)
      const expiresAt = jwtPayload.exp ? new Date(jwtPayload.exp * 1000).toISOString() : undefined;
      return c.json({
        valid: true,
        userId: jwtPayload.sub,
        expiresAt: expiresAt,
      });
    } else {
      // Token is not valid or missing payload
      return c.json({
        valid: false,
        userId: null,
        expiresAt: null,
      });
    }
  } catch (error: any) {
    console.error("Token validation error:", error);
    // In case of any unexpected error during validation, treat as invalid
    return c.json({
      valid: false,
      userId: null,
      expiresAt: null,
    }, 200); // Return 200 even for invalid, as per typical validation endpoint behavior
  }
}


/**
 * 处理用户登出，使一个或所有会话失效的 Hono 处理器。
 * @param c - Hono Context 对象
 * @returns Hono Response
 */
export async function handleLogout(c: Context<{ Bindings: Env }>) {
  const { refreshToken, logoutFromAllDevices } = await c.req.json();
  const db = getDrizzleDB(c.env.DB);
  let userId: string | undefined;

  if (logoutFromAllDevices) {
    // If logging out from all devices, JWT must be present to get userId
    try {
      const payload = c.get('jwtPayload'); // This assumes JWT middleware has run
      userId = payload.sub;
    } catch (e) {
      // If JWT is not present or invalid, cannot logout from all devices
      return c.json({ error: "Authentication required for logging out from all devices" }, 401);
    }
  }

  try {
    let success = false;
    if (logoutFromAllDevices && userId) {
      // 删除该 userId 在 refresh_tokens 表中的所有记录
      const result = await db.delete(refreshTokens).where(eq(refreshTokens.userId, userId)).returning({ id: refreshTokens.id });
      success = result.length > 0;
    } else if (refreshToken) {
      const tokenHash = await hashString(refreshToken);
      const result = await db.delete(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).returning({ id: refreshTokens.id });
      success = result.length > 0;
    }
    return c.json({ message: "You have been logged out successfully." });
  } catch (error) {
    console.error("Logout error:", error);
    return c.json({ error: "Failed to logout" }, 500);
  }
}
