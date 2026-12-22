import { describe, expect, it } from 'vitest';
import workerApp from '../index.js';

function makeMockDb() {
  const emptyResult = { results: [], success: true };
  const makeStmt = () => ({
    bind: () => makeStmt(),
    first: async () => null,
    all: async () => emptyResult,
    run: async () => emptyResult,
  });
  return {
    prepare: () => makeStmt(),
    batch: async () => [],
    exec: async () => undefined,
  } as unknown as D1Database;
}

describe('worker-api auth & routing', () => {
  it('allows /health without API_KEY even when API_KEY is configured', async () => {
    const res = await workerApp.request(
      '/health',
      { method: 'GET' },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('rejects admin routes with 401 when API_KEY is set and header is missing or invalid', async () => {
    const missing = await workerApp.request(
      '/config',
      { method: 'GET' },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    expect(missing.status).toBe(401);

    const wrong = await workerApp.request(
      '/config',
      {
        method: 'GET',
        headers: { Authorization: 'Bearer wrong-key' },
      },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    expect(wrong.status).toBe(401);
  });

  it('accepts Authorization: Bearer and X-Billcraft-Key when matching API_KEY', async () => {
    const bearerRes = await workerApp.request(
      '/categories',
      {
        method: 'GET',
        headers: { Authorization: 'Bearer secret-123' },
      },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    expect(bearerRes.status).toBe(200);

    const headerRes = await workerApp.request(
      '/categories',
      {
        method: 'GET',
        headers: { 'X-Billcraft-Key': 'secret-123' },
      },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    expect(headerRes.status).toBe(200);
  });

  it('keeps /public/* open even when API_KEY is configured', async () => {
    const res = await workerApp.request(
      '/public/quotes/missing-token',
      { method: 'GET' },
      { DB: makeMockDb(), API_KEY: 'secret-123' },
    );
    // Passes auth middleware and reaches route handler (404 for unknown token, not 401)
    expect(res.status).toBe(404);
  });
});
