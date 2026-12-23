import type { Hono } from 'hono';
import type { D1BillcraftRepository } from '@guna-yes/billcraft-adapter-d1';
import {
  customerPageEntry,
  customerPageFiles,
} from '@guna-yes/billcraft-ui/customer-page';
import type { Env } from './index.js';

const ASSET_PATH = '/customer-assets';

const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  // The address holds the share token, so it must not leak to other sites or search engines
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'unsafe-inline'",
    'img-src data: https:',
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );
}

function renderShell(options: { title: string; description: string; body: string }): string {
  const title = escapeHtml(options.title);
  const description = escapeHtml(options.description);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<style>
body{margin:0;background:#f8fafc;color:#0f172a;font-family:Inter,system-ui,-apple-system,sans-serif}
.message{max-width:420px;margin:18vh auto 0;padding:0 24px;text-align:center;color:#64748b;line-height:1.5}
.message h1{font-size:1.25rem;color:#0f172a}
</style>
</head>
<body>
${options.body}
</body>
</html>`;
}

/** Page a customer sees when they open a shared quote or bill link. */
export function registerCustomerPages(
  app: Hono<{ Bindings: Env }>,
  getRepo: (env: Env) => D1BillcraftRepository,
): void {
  app.get(`${ASSET_PATH}/:file`, (c) => {
    const name = c.req.param('file');
    if (!Object.hasOwn(customerPageFiles, name)) {
      return c.text('Not found', 404);
    }
    return c.body(customerPageFiles[name]!, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  // Links shared before the customer page existed point at the data endpoints
  for (const [path, page] of [
    ['/public/quotes/:token', '/q'],
    ['/public/bills/:token', '/b'],
  ] as const) {
    app.get(path, async (c, next) => {
      if (c.req.header('Accept')?.includes('text/html')) {
        c.header('Vary', 'Accept');
        c.header('Cache-Control', 'no-store');
        return c.redirect(`${page}/${encodeURIComponent(c.req.param('token'))}`, 302);
      }
      await next();
      c.res.headers.append('Vary', 'Accept');
    });
  }

  for (const kind of ['quote', 'bill'] as const) {
    app.get(kind === 'quote' ? '/q/:token' : '/b/:token', async (c) => {
      const repo = getRepo(c.env);
      const token = c.req.param('token');
      const [doc, config] = await Promise.all([
        kind === 'quote' ? repo.getQuoteByToken(token) : repo.getBillByToken(token),
        repo.getConfig(),
      ]);

      if (!doc) {
        return c.body(
          renderShell({
            title: 'Link not found',
            description: 'This link is not valid.',
            body: `<div class="message"><h1>This link does not work</h1><p>It may be incomplete, or the ${
              kind === 'quote' ? 'quotation' : 'bill'
            } may have been removed. Please ask the business to send it again.</p></div>`,
          }),
          404,
          PAGE_HEADERS,
        );
      }

      const label = kind === 'quote' ? 'Quotation' : 'Bill';
      const number =
        'quoteNumber' in doc ? doc.quoteNumber : (doc.billNumber ?? '');
      const origin = new URL(c.req.url).origin;
      return c.body(
        renderShell({
          title: `${label} ${number} from ${config.businessName}`.replace(/\s+/g, ' '),
          description:
            kind === 'quote'
              ? 'View the quotation, download the PDF, and accept or decline.'
              : 'View the bill, download the PDF, and see what is due.',
          body: `<billcraft-public-view kind="${kind}" token="${escapeHtml(token)}" api-url="${escapeHtml(origin)}"><div class="message">Loading…</div></billcraft-public-view>
<noscript><div class="message">Please turn on JavaScript to view this ${label.toLowerCase()}.</div></noscript>
<script type="module" src="${ASSET_PATH}/${customerPageEntry}"></script>`,
        }),
        200,
        PAGE_HEADERS,
      );
    });
  }
}
