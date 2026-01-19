import { Env } from "../types";
import { drizzle } from "drizzle-orm/d1";
import { subscriptions, apps } from "../db/schema";
import { eq } from "drizzle-orm";

interface AppleTransactionStatus {
    status: number;
    signedTransactionInfo?: string;
    signedRenewalInfo?: string;
}

interface TransactionInfo {
    originalTransactionId: string;
    expiresDate?: number;
    revocationDate?: number;
    transactionId: string;
    productId: string;
}

export async function checkTransactionStatus(appDomain: string, originalTid: string, env: Env): Promise<boolean> {
    try {
        const db = drizzle(env.DB);

        // Get app credentials from database
        const app = await db
            .select()
            .from(apps)
            .where(eq(apps.appDomain, appDomain))
            .get();

        if (!app) {
            console.error(`App not found for domain: ${appDomain}`);
            return false;
        }

        // Generate JWT for Apple API authentication
        const jwt = await generateAppleJWT(app, env);

        // Call Apple's Get Transaction Status API
        const response = await fetch(
            `https://api.storekit.itunes.apple.com/inApps/v1/subscriptions/${originalTid}`,
            {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${jwt}`,
                    'Content-Type': 'application/json',
                },
            }
        );

        if (!response.ok) {
            console.error(`Apple API error: ${response.status} ${response.statusText}`);
            return false;
        }

        const data: AppleTransactionStatus = await response.json();

        if (data.signedTransactionInfo) {
            // Decode the signed transaction info
            const transactionInfo = decodeJWT(data.signedTransactionInfo) as TransactionInfo;

            // Determine subscription status
            let status: 'active' | 'expired' | 'canceled' = 'active';
            let expiresAt: string;

            if (transactionInfo.revocationDate) {
                status = 'canceled';
                expiresAt = new Date(transactionInfo.revocationDate).toISOString();
            } else if (transactionInfo.expiresDate) {
                const expirationDate = new Date(transactionInfo.expiresDate);
                expiresAt = expirationDate.toISOString();
                status = expirationDate > new Date() ? 'active' : 'expired';
            } else {
                // Fallback - shouldn't happen for subscriptions
                expiresAt = new Date().toISOString();
                status = 'expired';
            }

            // Update subscription in database
            const result = await db
                .update(subscriptions)
                .set({
                    status,
                    expiresAt,
                    latestTransactionId: transactionInfo.transactionId,
                    updatedAt: new Date().toISOString(),
                })
                .where(eq(subscriptions.originalTransactionId, originalTid));

            console.log(`Updated subscription status for ${originalTid}: ${status}, expires: ${expiresAt}`);
            return true;
        }

        return false;

    } catch (error) {
        console.error('Error checking transaction status:', error);
        return false;
    }
}

async function generateAppleJWT(app: any, env: Env): Promise<string> {
    try {
        const header = {
            alg: 'ES256',
            kid: app.keyId,
            typ: 'JWT'
        };

        const payload = {
            iss: app.issuerId,
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + 3600, // 1 hour expiration
            aud: 'appstoreconnect-v1',
            bid: app.bundleId
        };

        // Validate required app credentials
        if (!app.keyId || !app.issuerId || !app.privateKey) {
            throw new Error('Missing required Apple App Store credentials in database');
        }

        // Import the private key
        const privateKey = await crypto.subtle.importKey(
            'pkcs8',
            pemToBinary(app.privateKey),
            {
                name: 'ECDSA',
                namedCurve: 'P-256',
            },
            false,
            ['sign']
        );

        // Create the JWT
        const encodedHeader = btoa(JSON.stringify(header)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
        const encodedPayload = btoa(JSON.stringify(payload)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
        const signingInput = `${encodedHeader}.${encodedPayload}`;

        const signature = await crypto.subtle.sign(
            {
                name: 'ECDSA',
                hash: 'SHA-256',
            },
            privateKey,
            new TextEncoder().encode(signingInput)
        );

        const encodedSignature = btoa(String.fromCharCode(...new Uint8Array(signature)))
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');

        return `${signingInput}.${encodedSignature}`;
    } catch (error) {
        console.error('Error generating Apple JWT:', error);
        throw error;
    }
}

function decodeJWT(token: string): any {
    try {
        const payload = token.split('.')[1];
        return JSON.parse(atob(payload));
    } catch (error) {
        console.error('Failed to decode JWT:', error);
        return null;
    }
}

function pemToBinary(pem: string): ArrayBuffer {
    const base64 = pem
        .replace(/-----BEGIN PRIVATE KEY-----/, '')
        .replace(/-----END PRIVATE KEY-----/, '')
        .replace(/\s/g, '');
    const raw = atob(base64);
    const rawLength = raw.length;
    const array = new Uint8Array(new ArrayBuffer(rawLength));
    for (let i = 0; i < rawLength; i++) {
        array[i] = raw.charCodeAt(i);
    }
    return array.buffer;
}