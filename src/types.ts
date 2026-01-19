
export interface Env {
    DB: D1Database;
    mediakv: KVNamespace;
    JWT_SECRET: string; 
    CLOUDFLARE_ACCOUNT_ID: string; // FOR IMAGE ONLY
    USERFILES: R2Bucket;
    R2_ACCOUNT_ID: string;
    R2_ACCESS_KEY_ID: string;
    R2_SECRET_ACCESS_KEY: string;
};

