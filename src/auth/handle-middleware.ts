import { Context, Next } from 'hono';
import { jwt } from 'hono/jwt';
import { Env } from '../types';

// JWT Middleware Handler
export const jwtMiddlewareHandler = async (c: Context<{ Bindings: Env }>, next: Next) => {
  //console.log("Incoming Request Headers:", Object.fromEntries(c.req.raw.headers.entries())); // Log request headers
  const jwtMiddleware = jwt({
    secret: c.env.JWT_SECRET,
    alg: 'HS256',
  });
  try {
    const result = await jwtMiddleware(c, next); // Await the middleware execution
    return result;
  } catch (error: any) {
    console.error("JWT middleware error:", error.message);
    // Re-throw the error to ensure Hono's error handling or subsequent middleware can catch it.
    throw error;
  }
};
