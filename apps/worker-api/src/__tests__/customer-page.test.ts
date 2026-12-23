import { describe, expect, it } from 'vitest';
import {
  customerPageEntry,
  customerPageFiles,
} from '@guna-yes/billcraft-ui/customer-page';
import workerApp from '../index.js';

const ROWS: Record<string, Record<string, unknown>> = {
  quotes: {
    id: 'q1',
    quote_number: 'QT-0001',
    customer_snapshot_json: '{"name":"Ravi"}',
    status: 'sent',
    share_token: 'good',
  },
  bills: {
    id: 'b1',
    bill_number: 'INV-0001',
    customer_snapshot_json: '{"name":"Ravi"}',
    status: 'finalized',
    share_token: 'good',
  },
  inventory_config: { id: 'default', business_name: 'Asha <script>"x"</script> & Sons' },
};

function mockDb() {
  const stmt = (sql: string, args: unknown[] = []): object => ({
    bind: (...next: unknown[]) => stmt(sql, next),
    first: async () => {
      const table = /FROM (\w+)/.exec(sql)?.[1] ?? '';
      if (sql.includes('share_token = ?') && args[0] !== 'good') return null;
      return ROWS[table] ?? null;
    },
    all: async () => ({ results: [], success: true }),
    run: async () => ({ results: [], success: true }),
  });
  return { prepare: (sql: string) => stmt(sql) } as unknown as D1Database;
}

const open = (path: string, headers: Record<string, string> = {}, env: object = {}) =>
  workerApp.request(`https://api.example${path}`, { headers }, {
    DB: mockDb(),
    API_KEY: 'secret',
    ...env,
  });

describe('customer page', () => {
  it.each([
    ['/q/good', 'Quotation QT-0001', 'kind="quote"'],
    ['/b/good', 'Bill INV-0001', 'kind="bill"'],
  ])('opens %s without a login', async (path, title, kind) => {
    const res = await open(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    const body = await res.text();
    expect(body).toContain(title);
    expect(body).toContain(kind);
    expect(body).toContain('api-url="https://api.example"');
    expect(body).toContain(`/customer-assets/${customerPageEntry}`);
  });

  it('escapes business details and keeps the private link private', async () => {
    const res = await open('/q/good');
    const body = await res.text();
    expect(body).not.toContain('<script>"x"');
    expect(body).toContain('Asha &lt;script&gt;');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
  });

  it('shows a readable page, not JSON, for a wrong link', async () => {
    for (const path of ['/q/bad', '/b/bad', '/q/%22%3E%3Cscript%3E']) {
      const res = await open(path);
      expect(res.status).toBe(404);
      expect(await res.text()).toContain('This link does not work');
    }
  });

  it('sends browsers from old links to the page, and still gives apps the data', async () => {
    const browser = await open('/public/quotes/good', {
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    });
    expect(browser.status).toBe(302);
    expect(browser.headers.get('Location')).toBe('/q/good');
    const bill = await open('/public/bills/good', { Accept: 'text/html' });
    expect(bill.headers.get('Location')).toBe('/b/good');

    const app = await open('/public/quotes/good', { Accept: '*/*' });
    expect(app.status).toBe(200);
    expect(app.headers.get('Vary')).toContain('Accept');
    expect(((await app.json()) as any).quote.quoteNumber).toBe('QT-0001');
  });

  it('serves its scripts with long caching and nothing else', async () => {
    expect(Object.keys(customerPageFiles)).toContain(customerPageEntry);
    for (const name of Object.keys(customerPageFiles)) {
      const res = await open(`/customer-assets/${name}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toContain('text/javascript');
      expect(res.headers.get('Cache-Control')).toContain('immutable');
    }
    expect((await open('/customer-assets/constructor')).status).toBe(404);
  });

  it('ships complete scripts: nothing unfinished, and every file they load is served', () => {
    const loaded = new Set<string>();
    for (const source of Object.values(customerPageFiles)) {
      expect(source).not.toMatch(/__VITE_\w+__/);
      for (const m of source.matchAll(/(?:from|import\()\s*"\.\/([^"]+)"/g)) {
        loaded.add(m[1]!);
      }
    }
    // The PDF code is loaded on demand, so there is always more than one file
    expect(loaded.size).toBeGreaterThan(0);
    for (const file of loaded) {
      expect(Object.keys(customerPageFiles)).toContain(file);
    }
  });

  it('keeps admin routes locked and tells the admin app where the page is', async () => {
    expect((await open('/config')).status).toBe(401);
    expect((await open('/quotes/q1/send')).status).toBe(401);
    const auth = { Authorization: 'Bearer secret' };
    const config = (await (await open('/config', auth)).json()) as any;
    expect(config.customerPageUrl).toBe('https://api.example');
    const custom = (await (
      await open('/config', auth, { CUSTOMER_PAGE_URL: 'https://quotes.asha.example' })
    ).json()) as any;
    expect(custom.customerPageUrl).toBe('https://quotes.asha.example');
  });
});
