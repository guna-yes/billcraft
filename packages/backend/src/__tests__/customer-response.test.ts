import { D1BillcraftRepository, type D1DatabaseLike } from '@guna-yes/billcraft-adapter-d1';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBillcraftApp } from '../app.js';
import { createTestDb } from './test-db.js';

describe('Customer answers on shared quotes', () => {
  let db: D1DatabaseLike;
  let app: ReturnType<typeof createBillcraftApp>;

  beforeEach(async () => {
    db = await createTestDb();
    app = createBillcraftApp(new D1BillcraftRepository(db));
  });

  async function call(method: string, path: string, body?: unknown) {
    const res = await app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as any };
  }
  const post = (path: string, body?: unknown) => call('POST', path, body);
  const patch = (path: string, body: unknown) => call('PATCH', path, body);
  const getQuote = async (id: string) => (await call('GET', `/quotes/${id}`)).data;

  const sofa = { name: 'Sofa', qty: 1, unitPrice: 1000, taxRate: 18 };
  const newQuote = async (extra: object = {}) =>
    (await post('/quotes', {
      customerSnapshot: { name: 'Ravi', phone: '9876543210' },
      items: [sofa],
      ...extra,
    })).data;
  const accept = (q: any, body: object = {}) =>
    post(`/public/quotes/${q.shareToken}/accept`, {
      name: 'Ravi Kumar',
      version: q.updatedAt,
      ...body,
    });
  const decline = (q: any, body: object = {}) =>
    post(`/public/quotes/${q.shareToken}/decline`, { version: q.updatedAt, ...body });
  /** Updates are ordered by timestamp, so give the clock a moment to move on. */
  const tick = () => new Promise((r) => setTimeout(r, 3));

  it('records who accepted, when, and for how much', async () => {
    const q = await newQuote();
    expect(q.customerResponse).toBeNull();
    const res = await accept(q, { name: '  Ravi Kumar  ' });
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('accepted');
    expect(res.data).not.toHaveProperty('lowStockWarnings');

    const saved = await getQuote(q.id);
    expect(saved.customerResponse).toMatchObject({
      type: 'accepted',
      name: 'Ravi Kumar',
      totalAmount: 1180,
    });
    expect(Date.parse(saved.customerResponse.respondedAt)).not.toBeNaN();
    const list = await call('GET', '/quotes?status=accepted');
    expect(list.data.items[0].customerResponse.name).toBe('Ravi Kumar');
  });

  it('records a decline with or without a reason, and blocks billing it', async () => {
    const q = await newQuote();
    const res = await decline(q, { name: 'Ravi', reason: 'Price too high' });
    expect(res.data.status).toBe('rejected');
    expect(res.data.customerResponse).toMatchObject({ type: 'declined', reason: 'Price too high' });
    expect((await post(`/quotes/${q.id}/convert`)).status).toBe(409);

    const silent = await decline(await newQuote());
    expect(silent.status).toBe(200);
    expect(silent.data.customerResponse).toMatchObject({ name: '', reason: '' });
  });

  it('rejects incomplete or oversized answers', async () => {
    const q = await newQuote();
    expect((await post(`/public/quotes/${q.shareToken}/accept`)).status).toBe(400);
    expect((await accept(q, { name: '   ' })).status).toBe(400);
    expect((await accept(q, { name: 'x'.repeat(121) })).status).toBe(400);
    expect((await accept(q, { version: undefined })).status).toBe(400);
    expect((await decline(q, { reason: 'x'.repeat(501) })).status).toBe(400);
    expect((await post('/public/quotes/nope/accept', { name: 'A', version: 'v' })).status).toBe(404);
    expect((await post('/public/quotes/nope/decline', { version: 'v' })).status).toBe(404);
    expect((await getQuote(q.id)).status).toBe('draft');
  });

  it('refuses an answer to a version the customer is no longer looking at', async () => {
    const seen = await newQuote();
    await tick();
    await patch(`/quotes/${seen.id}`, { items: [{ ...sofa, unitPrice: 5000 }] });

    for (const res of [await accept(seen), await decline(seen)]) {
      expect(res.status).toBe(409);
      expect(res.data.error.code).toBe('CONFLICT');
    }
    const current = await getQuote(seen.id);
    expect(current.status).toBe('draft');
    expect(current.customerResponse).toBeNull();
    expect((await accept(current)).status).toBe(200);
  });

  it('keeps the first answer when two arrive', async () => {
    const q = await newQuote();
    const results = await Promise.all([
      accept(q, { name: 'First' }),
      accept(q, { name: 'Second' }),
      decline(q),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await accept(await getQuote(q.id))).status).toBe(409);
  });

  it('does not accept or decline an expired quote', async () => {
    const q = await newQuote({ validUntil: '2020-01-01' });
    for (const res of [await accept(q), await decline(q)]) {
      expect(res.status).toBe(409);
      expect(res.data.error.code).toBe('QUOTE_EXPIRED');
    }
  });

  describe('asking again after a change', () => {
    async function acceptedQuote(extra: object = {}) {
      const q = await newQuote(extra);
      const res = await accept(q);
      expect(res.data.status).toBe('accepted');
      await tick();
      return getQuote(q.id);
    }

    it.each([
      ['price', { items: [{ ...sofa, unitPrice: 1100 }] }],
      ['quantity', { items: [{ ...sofa, qty: 2 }] }],
      ['tax', { items: [{ ...sofa, taxRate: 5 }] }],
      ['item name at the same price', { items: [{ ...sofa, name: 'Bench' }] }],
      ['description', { items: [{ ...sofa, description: 'Plywood frame' }] }],
      ['extra item', { items: [sofa, { name: 'Free cushion', qty: 1, unitPrice: 0 }] }],
      ['discount', { discounts: [{ label: 'Offer', type: 'flat', value: 100 }] }],
    ])('reopens an accepted quote when the %s changes', async (_what, change) => {
      const q = await acceptedQuote();
      const edited = (await patch(`/quotes/${q.id}`, change)).data;
      expect(edited.status).toBe('sent');
      expect(edited.revisedAfterResponse).toBe(true);
      // The earlier answer stays on record until the customer replaces it
      expect(edited.customerResponse.totalAmount).toBe(1180);

      const again = await accept(edited, { name: 'Ravi again' });
      expect(again.data.status).toBe('accepted');
      expect(again.data.revisedAfterResponse).toBe(false);
      expect(again.data.customerResponse).toMatchObject({
        name: 'Ravi again',
        totalAmount: edited.totalAmount,
      });
    });

    it('keeps the acceptance when only details change', async () => {
      const q = await acceptedQuote({
        discounts: [{ label: 'Offer', type: 'percent', value: 10 }],
      });
      const edited = (await patch(`/quotes/${q.id}`, {
        customerSnapshot: { name: 'Ravi K', phone: '9999999999' },
        notes: 'Deliver after 5pm',
        validUntil: '2099-01-01',
        // The editor always sends items and discounts, even when they are the same
        items: [{ ...sofa, itemId: null, sortOrder: 0, unit: 'pcs', description: '' }],
        discounts: [{ label: 'Offer', type: 'percent', value: 10 }],
      })).data;
      expect(edited.status).toBe('accepted');
      expect(edited.revisedAfterResponse).toBe(false);
    });

    it('cannot be bypassed by sending the accepted status with the change', async () => {
      const q = await acceptedQuote();
      const edited = (await patch(`/quotes/${q.id}`, {
        status: 'accepted',
        items: [{ ...sofa, unitPrice: 9999 }],
      })).data;
      expect(edited.status).toBe('sent');
    });

    it('asks again when a declined quote gets a better price', async () => {
      const q = await newQuote();
      await decline(q, { reason: 'Too high' });
      await tick();
      const edited = (await patch(`/quotes/${q.id}`, {
        items: [{ ...sofa, unitPrice: 800 }],
      })).data;
      expect(edited.status).toBe('sent');
      expect(edited.revisedAfterResponse).toBe(true);
      expect((await accept(edited)).status).toBe(200);
    });

    it('lets the business reopen a declined quote unchanged', async () => {
      const q = await newQuote();
      await decline(q);
      await tick();
      const reopened = (await patch(`/quotes/${q.id}`, { status: 'sent' })).data;
      expect(reopened.status).toBe('sent');
      expect(reopened.revisedAfterResponse).toBe(false);
      expect((await accept(reopened)).status).toBe(200);
    });

    it('does not lose an acceptance that lands while the admin is saving', async () => {
      const q = await newQuote();
      // Accept in the gap between the admin's read of the quote and the write
      let raced = false;
      const racing: D1DatabaseLike = {
        ...db,
        async batch(statements) {
          if (!raced) {
            raced = true;
            expect((await accept(q)).status).toBe(200);
          }
          return db.batch(statements);
        },
      };
      const admin = new D1BillcraftRepository(racing);
      const saved = await admin.updateQuote(q.id, {
        items: [{ ...sofa, unitPrice: 2000 }],
      });
      expect(raced).toBe(true);
      expect(saved.status).toBe('sent');
      expect(saved.revisedAfterResponse).toBe(true);
      expect(saved.customerResponse?.totalAmount).toBe(1180);
    });

    it('asks again after discarding a bill whose quote was changed while billed', async () => {
      const q = await acceptedQuote();
      const bill = (await post(`/quotes/${q.id}/convert`)).data;
      const edited = (await patch(`/quotes/${q.id}`, {
        items: [{ ...sofa, unitPrice: 3000 }],
      })).data;
      expect(edited.status).toBe('converted');
      await post(`/bills/${bill.id}/finalize`, { paidAmount: 100 });
      await post(`/bills/${bill.id}/void`);
      expect((await getQuote(q.id)).status).toBe('sent');
    });

    it('starts a clone with no answer', async () => {
      const q = await acceptedQuote();
      const clone = (await post(`/quotes/${q.id}/duplicate`)).data;
      expect(clone).toMatchObject({
        status: 'draft',
        customerResponse: null,
        revisedAfterResponse: false,
      });
    });
  });

  it('marks only drafts as sent, and leaves other quotes untouched', async () => {
    const q = await newQuote();
    const sent = await post(`/quotes/${q.id}/send`);
    expect(sent.data.status).toBe('sent');
    const again = await post(`/quotes/${q.id}/send`);
    expect(again.data.updatedAt).toBe(sent.data.updatedAt);

    await accept(sent.data);
    expect((await post(`/quotes/${q.id}/send`)).data.status).toBe('accepted');
    expect((await post('/quotes/missing/send')).status).toBe(404);
  });

  it('reports the customer page address only when the host serves one', async () => {
    expect((await call('GET', '/config')).data).not.toHaveProperty('customerPageUrl');
    app = createBillcraftApp(new D1BillcraftRepository(db), {
      customerPageUrl: () => 'https://quotes.example',
    });
    expect((await call('GET', '/config')).data.customerPageUrl).toBe('https://quotes.example');
    expect(
      (await call('PUT', '/config', { businessName: 'Asha' })).data.customerPageUrl,
    ).toBe('https://quotes.example');
  });
});
