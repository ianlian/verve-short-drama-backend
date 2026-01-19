import { Context } from "hono";
import { Env } from "../types";
import { drizzle } from "drizzle-orm/d1";
import { subscriptions, apple_webhooks } from "../db/schema";
import { eq } from "drizzle-orm";

export async function handleAppleWebhook(c: Context<{ Bindings: Env }>) {
  try {
    const body = await c.req.json();
    
    // Store the complete webhook data first
    const db = drizzle(c.env.DB);
    
    // Extract notification info from the webhook
    const signedPayload = body.signedPayload;
    let decodedPayload: any = null;
    let originalTransactionId: string | null = null;
    let bundleId: string | null = null;
    let expiresDate: number | null = null;
    
    try {
      // Basic JWT decode (you might want to add proper verification)
      const payload = signedPayload.split('.')[1];
      const decoded = JSON.parse(atob(payload));
      decodedPayload = decoded;
      
      // Extract bundleId from the main payload
      bundleId = decoded.data?.bundleId || null;
      
      // Extract transaction info from the decoded payload
      const transactionInfo = decoded.data?.signedTransactionInfo;
      if (transactionInfo) {
        const transactionPayload = transactionInfo.split('.')[1];
        const transactionDecoded = JSON.parse(atob(transactionPayload));
        originalTransactionId = transactionDecoded.originalTransactionId;
        expiresDate = transactionDecoded.expiresDate;
      }
    } catch (decodeError) {
      console.error('Failed to decode webhook payload:', decodeError);
    }

    // Store webhook data
    await db.insert(apple_webhooks).values({
      notificationType: decodedPayload?.notificationType || null,
      subtype: decodedPayload?.subtype || null,
      bundleId: bundleId,
      originalTransactionId: originalTransactionId,
      signedPayload: signedPayload,
      decodedPayload: decodedPayload,
      processed: false,
    });

    // Update subscription if we have the necessary info
    if (originalTransactionId && expiresDate) {
      const expiresAt = new Date(expiresDate).toISOString();
      
      await db
        .update(subscriptions)
        .set({ 
          expiresAt,
          updatedAt: new Date().toISOString()
        })
        .where(eq(subscriptions.originalTransactionId, originalTransactionId));
      
      console.log(`Updated subscription for originalTransactionId: ${originalTransactionId}`);
    }

    return c.json({ success: true });
    
  } catch (error) {
    console.error('Apple webhook error:', error);
    
    // Try to store error info in webhook table
    try {
      const db = drizzle(c.env.DB);
      await db.insert(apple_webhooks).values({
        signedPayload: JSON.stringify({ error: 'Failed to process webhook' }),
        decodedPayload: { error: error instanceof Error ? error.message : 'Unknown error' },
        processed: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } catch (dbError) {
      console.error('Failed to store webhook error:', dbError);
    }
    
    return c.json({ error: 'Internal server error' }, 500);
  }
}