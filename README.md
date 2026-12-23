# Billcraft

Modular, adapter-ready **Inventory, Categories, Quote-to-Bill & Payment-Tracking** toolkit built for **Cloudflare Workers + D1** and framework-agnostic **Web Components**.

## Packages (`@guna-yes/*` on GitHub Packages)

- `@guna-yes/billcraft-core` — Pure TypeScript types, Zod schemas, decimal math, state guards, and `BillcraftRepository`.
- `@guna-yes/billcraft-backend` — Runtime-agnostic Hono router and service layer.
- `@guna-yes/billcraft-adapter-d1` — Cloudflare D1 repository and SQL migrations (`migrations/`).
- `@guna-yes/billcraft-ui` — Lit Web Components (`<billcraft-app>`, `<billcraft-public-view>`), `BillcraftClient` SDK (`@guna-yes/billcraft-ui/client`), and client-side PDF/UPI QR generator.
- `apps/worker-api` (`@guna-yes/billcraft-worker-api`) — Standalone Cloudflare Worker entrypoint.

## Installing from GitHub Packages (in 3rd-Party Projects)

Add `.npmrc` to the consumer project:
```ini
@guna-yes:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Then install what you need:
```bash
# Frontend UI only
npm install @guna-yes/billcraft-ui

# Or custom Cloudflare Worker backend
npm install @guna-yes/billcraft-backend @guna-yes/billcraft-adapter-d1
```

### 1. Frontend UI (`@guna-yes/billcraft-ui`)
```ts
import '@guna-yes/billcraft-ui';
```
```html
<billcraft-app
  api-url="https://billcraft-api-client.workers.dev"
  api-key="YOUR_API_KEY"
></billcraft-app>
```

### 2. Custom Cloudflare Worker (`@guna-yes/billcraft-backend` + `@guna-yes/billcraft-adapter-d1`)
No DB credentials are stored in Billcraft packages. The host Worker passes its `env.DB` D1 binding at runtime:
```ts
import { Hono } from 'hono';
import { D1BillcraftRepository } from '@guna-yes/billcraft-adapter-d1';
import { createBillcraftApp } from '@guna-yes/billcraft-backend';

type Env = { DB: D1Database };

const app = new Hono<{ Bindings: Env }>();
app.route(
  '/billcraft',
  createBillcraftApp<{ Bindings: Env }>((c) => new D1BillcraftRepository(c.env.DB)),
);

export default app;
```

## Customer Page & WhatsApp

`apps/worker-api` serves a page customers open without logging in: `/q/<token>` for quotes and `/b/<token>` for bills. They can download the PDF, accept or decline a quote, and pay with a UPI app. Older `/public/quotes/<token>` links redirect to it in a browser.

- **Send on WhatsApp** in `<billcraft-app>` opens a chat with the customer's number, with the message and link filled in.
- Links use the Worker's own address. To use your own domain (it must be on the same Cloudflare account), add this to `instances/<slug>/wrangler.jsonc` and deploy. Keep `workers_dev` on, because adding a route can turn off the `workers.dev` address that the admin app calls.

  ```jsonc
  "workers_dev": true,
  "routes": [{ "pattern": "bills.example.com", "custom_domain": true }],
  "vars": { "CUSTOMER_PAGE_URL": "https://bills.example.com" }
  ```
- If you embed `createBillcraftApp` in your own Worker, host `<billcraft-public-view>` yourself and pass `{ customerPageUrl: (c) => 'https://…' }`. The link button uses `<customerPageUrl>/q/<token>` and `/b/<token>`.

## Upgrading an Existing Instance

Apply migrations **before** deploying the new Worker, otherwise saving quotes fails:

1. `npm ci && npm run build`
2. `npx wrangler d1 migrations apply DB --remote --config instances/<slug>/wrangler.jsonc`
3. `npx wrangler deploy --config instances/<slug>/wrangler.jsonc`
4. Update the `@guna-yes/billcraft-ui` version in the host app.

## Run & Debug Locally

Open `Personal Projects.code-workspace` (or this folder) in VS Code and pick an entry in **Run and Debug**.

| Command | What it runs | Data |
|---|---|---|
| `npm run dev:api` | Worker on `localhost:8787`, reloads on package changes (debugger on 9230) | Local D1 |
| `npm run dev:ui` | UI preview on `localhost:5175` | Local API |
| `npm run dev:admin` | `crk-admin` on `localhost:5173` with this repo's UI instead of the published package, reloads on changes | Local, through `crk-api` |
| `npm run prod:ui` | UI preview with a red **LIVE DATA** bar | **Live** `crk-homes` Worker |
| `npm run prod:logs` | Streams live Worker logs (read-only) | **Live** `crk-homes` Worker |

`dev:admin` replaces `crk-admin`'s own dev server, so stop that one first, and keep `dev:api` and `crk-api` running. It links the package inside `crk-admin/node_modules` and puts the published copy back when you stop it. If it was force-killed, run `npm run dev:admin -- --restore`. Don't build the Android app while it runs, because that build would include your local UI.

`prod:*` needs `instances/crk-homes/` on this machine; `prod:logs` also needs `npx wrangler login`.

## Publishing & Packing

- **GitHub Actions (recommended):** Push a version tag (e.g. `git tag v0.1.0 && git push origin v0.1.0`) or run the **Publish Packages to GitHub Packages** workflow manually.
- **Manual publish:** Authenticate with `NODE_AUTH_TOKEN=<github-pat-with-write:packages>` and run `npm run publish:gh`.
- **Local tarballs:** Run `npm run pack:all` to output `.tgz` files into `./dist-tarballs/`.

## Production Cloudflare Setup

### Single Production Instance (`apps/worker-api`)
1. Authenticate with Cloudflare: `npx wrangler login`
2. Create the D1 database: `npx wrangler d1 create billcraft-prod`
3. Put the returned `database_id` into `apps/worker-api/wrangler.jsonc` under `env.production.d1_databases[0].database_id`.
4. Build, then apply migrations: `npm run build && npm run db:migrate:remote -w @guna-yes/billcraft-worker-api`
5. Set the admin API key secret: `npm run secret:api-key -w @guna-yes/billcraft-worker-api`
6. Deploy: `npm run deploy:prod -w @guna-yes/billcraft-worker-api`

### Per-Client Provisioning CLI (Phase 5)
Generate an isolated `instances/<slug>/wrangler.jsonc` + `.env.client` (and optionally create the D1 DB, migrate, set `API_KEY`, and deploy):

```bash
# Dry run (generates config files only)
npm run provision -- --name acme-furniture --dry-run

# Full provisioning + deploy to Cloudflare
npm run provision -- --name acme-furniture --deploy
```
