import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { D1BillcraftRepository } from '@guna-yes/billcraft-adapter-d1';
import { createBillcraftApp } from '@guna-yes/billcraft-backend';

export interface Env {
  DB: D1Database;
  API_KEY?: string;
}

const root = new Hono<{ Bindings: Env }>();

root.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Billcraft-Key'],
  }),
);

// Optional API key / Bearer token auth for admin routes (/health and /public/* remain open)
root.use('*', async (c, next) => {
  const configuredKey = c.env.API_KEY;
  if (!configuredKey) {
    return next();
  }

  const path = c.req.path;
  if (path === '/health' || path.startsWith('/public/')) {
    return next();
  }

  const authHeader = c.req.header('Authorization');
  const bearerToken = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : null;
  const headerKey = c.req.header('X-Billcraft-Key')?.trim() ?? null;

  if (bearerToken === configuredKey || headerKey === configuredKey) {
    return next();
  }

  return c.json(
    {
      error: {
        code: 'UNAUTHORIZED',
        message: 'Missing or invalid API key',
      },
    },
    401,
  );
});

const billcraftApp = createBillcraftApp<{ Bindings: Env }>(
  (c) => new D1BillcraftRepository(c.env.DB),
);

root.route('/', billcraftApp);

export default root;
