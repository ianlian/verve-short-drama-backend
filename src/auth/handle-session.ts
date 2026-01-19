import { Context } from "hono";
import { Env } from "../types";
import { getDrizzleDB, DrizzleDB } from '../db'; // 假设你的 Drizzle 实例类型为 DrizzleDb
import { users, devices, subscriptions, apps } from "../db/schema";
import { handleLogin, TokenPair } from './handle-auth';
import { eq, sql, and, between, gte, lte, isNotNull } from 'drizzle-orm';
import { checkTransactionStatus } from '../apple/check';

// Helper function to extract domain from request
export function getDomainFromRequest(c: Context): string {
  try {
    const host = c.req.header('host');
    if (!host) return 'unknown';

    // Remove port if present and return the domain
    return host.split(':')[0];
  } catch (error) {
    console.error('Error getting domain from request:', error);
    return 'unknown';
  }
}

export async function handleSessionStart(c: Context<{ Bindings: Env }>) {
  try {
    //console.log('Step 1: Parsing request body');
    const { idfv, bundleId, appVersion, language, country } = await c.req.json();
    //console.log('Step 2: Request body parsed successfully');

    if (!idfv) {
      return c.json({ error: "IDFV is required" }, 400);
    }

    //console.log('Step 3: Getting database connection');
    const db = getDrizzleDB(c.env.DB);
    //console.log('Step 4: Database connection obtained');

    let userId: string;

    // 1. 查找设备
    //console.log('Step 5: Querying devices table');
    let existingDevice;
    try {
      existingDevice = await db.query.devices.findFirst({
        where: eq(devices.idfv, idfv),
      });
      //console.log('Step 6: Devices query completed');
    } catch (error) {
      console.error('Error querying devices:', error);
      return c.json({ error: "Database error while querying devices" }, 500);
    }

    //console.log('Step 7: Getting app domain');
    const appDomain = getDomainFromRequest(c);
    //console.log('Step 8: App domain obtained:', appDomain);

    // 获取 isTesting 设置从 apps 表
    //console.log('Step 9: Querying apps table');
    let appSetting;
    let isTesting = false;
    try {
      appSetting = await db.query.apps.findFirst({
        where: eq(apps.appDomain, appDomain),
      });
      //console.log('Step 10: Apps query completed');
      isTesting = appSetting?.isTesting === true;
    } catch (error) {
      console.error('Error querying apps table:', error);
      isTesting = false;
    }

    if (existingDevice) {
      //console.log('Step 11: Existing device found, updating');
      // 情况A：找到设备 (老用户，新安装/清数据)
      userId = existingDevice.userId;
      // 更新 lastSeenAt
      await db.update(devices)
        .set({ lastSeenAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(devices.idfv, idfv));

      // 更新用户的语言和国家设置（如果提供）
      if (language || country) {
        const updateData: any = { updatedAt: sql`CURRENT_TIMESTAMP` };
        if (language) updateData.language = language;
        if (country) updateData.country = country;

        await db.update(users)
          .set(updateData)
          .where(eq(users.id, userId));
      }
      //console.log('Step 12: Device and user updated');
    } else {
      //console.log('Step 11: No existing device, creating new user');

      // 情况B：未找到设备 (全新用户/新设备)
      // Cloudflare D1 不支持事务，所以这里改为顺序执行
      // a. 在 users 表中创建一个新的、appleUserId 为 NULL 的记录
      //console.log('Step 12a: Creating new user');
      const newUser = await db.insert(users).values({
        language: language || null,
        country: country || null,
        bundleId: bundleId,
        appDomain: getDomainFromRequest(c),
        isTestUser: isTesting,
      }).returning({ id: users.id });
      //console.log('Step 12b: New user created');
      const newUserId = newUser[0].id;

      // b. 在 devices 表中创建一个新记录
      //console.log('Step 12c: Creating new device');
      await db.insert(devices).values({
        idfv: idfv,
        userId: newUserId,
        appVersion: appVersion,
        bundleId: bundleId,
      });
      console.log('Step 12d: New device created');
      userId = newUserId;
    }

    // 3. 签发令牌
    //console.log('Step 13: Getting user record for token generation');
    const userRecord = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!userRecord) {
      return c.json({ error: "User not found after session start" }, 500);
    }

    //console.log('Step 14: Generating token pair');
    const tokenPair = await handleLogin(db, userRecord, c.env.JWT_SECRET);
    //console.log('Step 15: Token pair generated');

    // 4. 返回响应
    return c.json({ tokenPair });
    // 4. 返回响应
    //return c.json(tokenPair);
  } catch (error) {
    console.error('Error in handleSessionStart:', error);
    return c.json({ error: "Internal server error" }, 500);
  }
}

export async function handleSubscriptionApple(c: Context<{ Bindings: Env }>) {
  //console.log("handleSubscriptionApple: Route hit!");
  const requestBody = await c.req.json();
  //console.log("handleSubscriptionApple: Request Body:", JSON.stringify(requestBody));
  const { originalTransactionId, latestTransactionId, productId, status, expiresAt, purchasedAt, isTrialPeriod } = requestBody;
  const payload = c.get('jwtPayload');
  const userId = payload.sub; // 从 JWT 中获取的用户 ID
  //console.log("handleSubscriptionApple: User ID:", userId);

  if (!originalTransactionId || !latestTransactionId || !productId || !status || !expiresAt || !purchasedAt) {
    console.error("handleSubscriptionApple: Missing required fields in request body.");
    return c.json({ error: "Missing required subscription fields" }, 400);
  }

  const db = getDrizzleDB(c.env.DB);

  try {
    //console.log(`handleSubscriptionApple: Searching for existing subscription with originalTransactionId: ${originalTransactionId}`);
    const existingSubscription = await db.query.subscriptions.findFirst({
      where: eq(subscriptions.originalTransactionId, originalTransactionId),
    });

    let subscriptionUserId: string;

    if (existingSubscription) {
      //console.log(`handleSubscriptionApple: Existing subscription found (ID: ${existingSubscription.id}). Performing update.`);
      await db.update(subscriptions)
        .set({
          latestTransactionId: latestTransactionId,
          productId: productId,
          status: status,
          expiresAt: expiresAt,
          purchasedAt: purchasedAt,
          isTrialPeriod: isTrialPeriod,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(subscriptions.id, existingSubscription.id));
        //
      console.log("updateSubs: Request Body:", JSON.stringify(requestBody));

      //console.log("handleSubscriptionApple: Update result:", updateResult);
      subscriptionUserId = existingSubscription.userId;
    } else {
      //console.log(`handleSubscriptionApple: No existing subscription found. Performing insert for userId: ${userId}, originalTransactionId: ${originalTransactionId}`);
      await db.insert(subscriptions).values({
        userId: userId,
        originalTransactionId: originalTransactionId,
        latestTransactionId: latestTransactionId,
        productId: productId,
        status: status,
        expiresAt: expiresAt,
        purchasedAt: purchasedAt,
        isTrialPeriod: isTrialPeriod,
      });
      //console.log("handleSubscriptionApple: Insert result:", insertResult);
      subscriptionUserId = userId;
    }

    // 获取用户信息并重新生成token
    const userRecord = await db.query.users.findFirst({
      where: eq(users.id, subscriptionUserId),
    });

    if (!userRecord) {
      return c.json({ error: "User not found" }, 500);
    }

    // 生成新的token pair
    const newTokenPair: TokenPair = await handleLogin(db, userRecord, c.env.JWT_SECRET);

    // 检查是否是Apple登录用户
    const isAppleLogin = userRecord.isAppleLogin;

    // 异步验证交易状态
    c.executionCtx.waitUntil(checkTransactionStatus(getDomainFromRequest(c), originalTransactionId, c.env));

    return c.json({
      message: "Subscription processed successfully",
      ...newTokenPair,
      subscriptionStatus: status,
      subscriptionExpiresAt: expiresAt,
      isAppleLogin
    });
  } catch (error) {
    console.error("Error processing subscription:", error);
    return c.json({ error: "Failed to process subscription" }, 500);
  }
}
export async function handleAuthAppleLink(c: Context<{ Bindings: Env }>) {
  const { identityToken, fullName, email: providedEmail, authorizationCode } = await c.req.json();
  const payload = c.get('jwtPayload');
  let currentUserId = payload.sub; // 从 JWT 中获取的当前用户 ID

  if (!identityToken) {
    return c.json({ error: "Identity token is required" }, 400);
  }

  const db = getDrizzleDB(c.env.DB);

  let appleUserId: string;
  let email: string | null = providedEmail || null;
  let name: string | null = fullName || null;

  try {
    // Validate Apple Identity Token and extract user identifier
    const decodedToken = await verifyAppleIdentityToken(identityToken, c.env);

    if (!decodedToken) {
      return c.json({ error: "Invalid Apple Identity Token" }, 401);
    }

    appleUserId = decodedToken.sub;

    // Use email from token if not provided by client
    if (!email && decodedToken.email) {
      email = decodedToken.email;
    }

    console.log(`Validated Apple Identity Token for appleUserId: ${appleUserId}`);

  } catch (error) {
    console.error("Error validating Apple Identity Token:", error);
    return c.json({ error: "Invalid Apple Identity Token" }, 401);
  }

  try {
    // 核心账户链接逻辑
    // 查找冲突：用 appleUserId 查询 users 表，看它是否已经被另一个 userId 占用了。
    const conflictingUser = await db.query.users.findFirst({
      where: eq(users.appleUserId, appleUserId),
    });

    if (conflictingUser && conflictingUser.id !== currentUserId) {
      // 如果被占用且不是当前用户，则存在冲突
      // 1. 把当前用户在subscription对应的记录更新为 conflictingUser.id。
      await db.update(subscriptions)
        .set({ userId: conflictingUser.id, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(subscriptions.userId, currentUserId));

      // 2. 删除当前用户
      await db.delete(users).where(eq(users.id, currentUserId));

      // 3. 后面都用这个conflictingUser
      currentUserId = conflictingUser.id;
    }

    // 更新用户记录 (使用最终的 currentUserId)
    await db.update(users)
      .set({
        appleUserId: appleUserId,
        email: email,
        name: name,
        isAppleLogin: true, // Mark as Apple login
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(users.id, currentUserId));

    // 保存 authorizationCode 到 KV
    if (authorizationCode) {
      await c.env.mediakv.put(`authorozationcode:user:${currentUserId}`, authorizationCode);
    }

    // 重新签发token并return
    const userRecord = await db.query.users.findFirst({ where: eq(users.id, currentUserId) });
    if (!userRecord) {
      return c.json({ error: "User not found after linking Apple account" }, 500);
    }

    const newTokenPair = await handleLogin(db, userRecord, c.env.JWT_SECRET);

    return c.json({
      message: "Account linked successfully",
      success: true,
      userId: userRecord.id,
      accessToken: newTokenPair.accessToken,
      refreshToken: newTokenPair.refreshToken,
      isAppleLogin: true,
      user: {
        id: userRecord.id,
        email: userRecord.email,
        fullName: userRecord.name,
        avatarUrl: userRecord.profileImageUrl,
      },
    });

  } catch (error) {
    console.error("Error linking Apple account:", error);
    return c.json({ error: "Failed to link Apple account" }, 500);
  }
}

// Apple JWKS and token validation functions
interface AppleJWKS {
  keys: Array<{
    kty: string;
    kid: string;
    use: string;
    alg: string;
    n: string;
    e: string;
  }>;
}

interface AppleTokenPayload {
  sub: string;
  email?: string;
  email_verified?: boolean;
  iss: string;
  aud: string;
  exp: number;
  iat: number;
}

async function getAppleJWKS(env: Env): Promise<AppleJWKS | null> {
  const cacheKey = 'apple_jwks';

  try {
    // Try to get from cache first
    const cached = await env.mediakv.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    // Fetch from Apple if not cached
    const response = await fetch('https://appleid.apple.com/auth/keys');
    if (!response.ok) {
      console.error('Failed to fetch Apple JWKS:', response.status);
      return null;
    }

    const jwks: AppleJWKS = await response.json();

    // Cache for 24 hours (86400 seconds)
    await env.mediakv.put(cacheKey, JSON.stringify(jwks), { expirationTtl: 86400 });

    return jwks;
  } catch (error) {
    console.error('Error fetching Apple JWKS:', error);
    return null;
  }
}

async function verifyAppleIdentityToken(token: string, env: Env): Promise<AppleTokenPayload | null> {
  try {
    // Decode JWT header to get kid
    const [headerB64] = token.split('.');
    const header = JSON.parse(atob(headerB64));
    const kid = header.kid;

    if (!kid) {
      console.error('No kid found in token header');
      return null;
    }

    // Get Apple JWKS
    const jwks = await getAppleJWKS(env);
    if (!jwks) {
      console.error('Failed to get Apple JWKS');
      return null;
    }

    // Find the key with matching kid
    const key = jwks.keys.find(k => k.kid === kid);
    if (!key) {
      console.error('No matching key found for kid:', kid);
      return null;
    }

    // Import the public key
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: key.kty,
        n: key.n,
        e: key.e,
        alg: key.alg,
        use: key.use,
      },
      {
        name: 'RSASSA-PKCS1-v1_5',
        hash: 'SHA-256',
      },
      false,
      ['verify']
    );

    // Verify the signature
    const tokenParts = token.split('.');
    const payloadB64 = tokenParts[1];
    const signatureB64 = tokenParts[2];
    const signatureData = new Uint8Array(
      atob(signatureB64.replace(/-/g, '+').replace(/_/g, '/'))
        .split('')
        .map(c => c.charCodeAt(0))
    );

    const signedData = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

    const isValid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      signatureData,
      signedData
    );

    if (!isValid) {
      console.error('Token signature verification failed');
      return null;
    }

    // Decode and validate payload
    const payload: AppleTokenPayload = JSON.parse(atob(payloadB64));

    // Validate issuer
    if (payload.iss !== 'https://appleid.apple.com') {
      console.error('Invalid issuer:', payload.iss);
      return null;
    }

    // Validate expiration
    if (payload.exp < Math.floor(Date.now() / 1000)) {
      console.error('Token expired');
      return null;
    }

    return payload;
  } catch (error) {
    console.error('Error verifying Apple identity token:', error);
    return null;
  }
}
