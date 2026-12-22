import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillcraftApiError, BillcraftClient } from '../client/billcraft-client.js';

describe('BillcraftClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends Authorization Bearer header and builds query params cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0, page: 1, limit: 20, totalPages: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new BillcraftClient({
      baseUrl: 'https://billcraft-api.workers.dev/',
      apiKey: 'my-secret',
    });

    await client.listQuotes({ status: 'draft', page: 2, limit: 10 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://billcraft-api.workers.dev/quotes?status=draft&page=2&limit=10');
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: 'Bearer my-secret',
    });
  });

  it('throws BillcraftApiError with status and error code on failed responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'OVERPAYMENT',
            message: 'Payment exceeds bill balance',
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new BillcraftClient({ baseUrl: 'http://localhost:8787' });

    await expect(
      client.recordBillPayment('b1', { amount: 5000 }),
    ).rejects.toMatchObject({
      name: 'BillcraftApiError',
      status: 422,
      code: 'OVERPAYMENT',
      message: 'Payment exceeds bill balance',
    });
    expect(BillcraftApiError).toBeDefined();
  });
});
