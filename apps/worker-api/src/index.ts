import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { D1BillcraftRepository } from '@guna-yes/billcraft-adapter-d1';
import { createBillcraftApp } from '@guna-yes/billcraft-backend';
import { registerCustomerPages } from './customer-page.js';

export interface Env {
  DB: D1Database;
  API_KEY?: string;
  /** Address customers see in links, e.g. a custom domain. Defaults to this Worker's own address. */
  CUSTOMER_PAGE_URL?: string;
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

const PUBLIC_PREFIXES = ['/public/', '/q/', '/b/', '/customer-assets/'];

// Optional API key / Bearer token auth for admin routes (/health and customer pages remain open)
root.use('*', async (c, next) => {
  const configuredKey = c.env.API_KEY;
  if (!configuredKey) {
    return next();
  }

  const path = c.req.path;
  if (path === '/health' || PUBLIC_PREFIXES.some((p) => path.startsWith(p))) {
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
  {
    customerPageUrl: (c) =>
      c.env.CUSTOMER_PAGE_URL?.trim() || new URL(c.req.url).origin,
  },
);

registerCustomerPages(root, (env) => new D1BillcraftRepository(env.DB));

root.route('/', billcraftApp);

export default root;
