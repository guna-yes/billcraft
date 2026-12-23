import { Hono, type Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  acceptQuoteSchema,
  adjustStockSchema,
  BillcraftError,
  buildUpiUri,
  createBillSchema,
  createCategorySchema,
  createCustomerSchema,
  createItemSchema,
  createQuoteSchema,
  declineQuoteSchema,
  finalizeBillSchema,
  recordPaymentSchema,
  updateBillSchema,
  updateCategorySchema,
  updateConfigSchema,
  updateCustomerSchema,
  updateItemSchema,
  updateQuoteSchema,
  type BillcraftRepository,
  type BillStatus,
  type InventoryConfig,
  type QuoteStatus,
} from '@guna-yes/billcraft-core';
import type { z } from 'zod';

async function parseJsonBody<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new BillcraftError('VALIDATION_ERROR', 'Invalid JSON body', 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new BillcraftError(
      'VALIDATION_ERROR',
      'Validation failed',
      400,
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

export type RepoResolver<E extends { Bindings: object } = { Bindings: object }> =
  | BillcraftRepository
  | ((c: Context<E>) => BillcraftRepository);

export interface BillcraftAppOptions<
  E extends { Bindings: object } = { Bindings: object },
> {
  /** Base URL that serves the customer pages (`/q/:token`, `/b/:token`), if the host has them. */
  customerPageUrl?: (c: Context<E>) => string;
}

export function createBillcraftApp<
  E extends { Bindings: object } = { Bindings: object },
>(repoOrResolver: RepoResolver<E>, options: BillcraftAppOptions<E> = {}): Hono<E> {
  const app = new Hono<E>();

  const withPageUrl = (c: Context<E>, config: InventoryConfig): InventoryConfig =>
    options.customerPageUrl
      ? { ...config, customerPageUrl: options.customerPageUrl(c) }
      : config;

  const getRepo = (c: Context<E>): BillcraftRepository =>
    typeof repoOrResolver === 'function' ? repoOrResolver(c) : repoOrResolver;

  app.onError((err, c) => {
    if (err instanceof BillcraftError) {
      return c.json(
        {
          error: {
            code: err.code,
            message: err.message,
            details: err.details,
          },
        },
        err.statusCode as ContentfulStatusCode,
      );
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message,
        },
      },
      500,
    );
  });

  app.get('/health', (c) => c.json({ ok: true }));

  // ── Config ──────────────────────────────────────────────────────────
  app.get('/config', async (c) => {
    const config = await getRepo(c).getConfig();
    return c.json(withPageUrl(c, config));
  });

  app.put('/config', async (c) => {
    const input = await parseJsonBody(c, updateConfigSchema);
    const config = await getRepo(c).updateConfig(input);
    return c.json(withPageUrl(c, config));
  });

  // ── Categories ──────────────────────────────────────────────────────
  app.get('/categories', async (c) => {
    const activeOnly = c.req.query('activeOnly') === 'true';
    const categories = await getRepo(c).listCategories(activeOnly);
    return c.json(categories);
  });

  app.post('/categories', async (c) => {
    const input = await parseJsonBody(c, createCategorySchema);
    const category = await getRepo(c).createCategory(input);
    return c.json(category, 201);
  });

  app.patch('/categories/:id', async (c) => {
    const input = await parseJsonBody(c, updateCategorySchema);
    const category = await getRepo(c).updateCategory(c.req.param('id'), input);
    return c.json(category);
  });

  app.delete('/categories/:id', async (c) => {
    await getRepo(c).deleteCategory(c.req.param('id'));
    return c.json({ deleted: true });
  });

  // ── Items & Stock ───────────────────────────────────────────────────
  app.get('/items', async (c) => {
    const items = await getRepo(c).listItems({
      categoryId: c.req.query('categoryId') || undefined,
      search: c.req.query('search') || undefined,
      activeOnly: c.req.query('activeOnly') === 'true',
      page: c.req.query('page') ? Number(c.req.query('page')) : undefined,
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json(items);
  });

  app.post('/items', async (c) => {
    const input = await parseJsonBody(c, createItemSchema);
    const item = await getRepo(c).createItem(input);
    return c.json(item, 201);
  });

  app.patch('/items/:id', async (c) => {
    const input = await parseJsonBody(c, updateItemSchema);
    const item = await getRepo(c).updateItem(c.req.param('id'), input);
    return c.json(item);
  });

  app.post('/items/:id/adjust-stock', async (c) => {
    const input = await parseJsonBody(c, adjustStockSchema);
    const item = await getRepo(c).adjustStock(c.req.param('id'), input);
    return c.json(item);
  });

  app.get('/items/:id/movements', async (c) => {
    const movements = await getRepo(c).listStockMovements(c.req.param('id'));
    return c.json(movements);
  });

  // ── Customers ───────────────────────────────────────────────────────
  app.get('/customers', async (c) => {
    const customers = await getRepo(c).listCustomers({
      search: c.req.query('search') || undefined,
      page: c.req.query('page') ? Number(c.req.query('page')) : undefined,
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json(customers);
  });

  app.post('/customers', async (c) => {
    const input = await parseJsonBody(c, createCustomerSchema);
    const customer = await getRepo(c).createCustomer(input);
    return c.json(customer, 201);
  });

  app.patch('/customers/:id', async (c) => {
    const input = await parseJsonBody(c, updateCustomerSchema);
    const customer = await getRepo(c).updateCustomer(c.req.param('id'), input);
    return c.json(customer);
  });

  app.get('/customers/:id/ledger', async (c) => {
    const ledger = await getRepo(c).getCustomerLedger(c.req.param('id'));
    return c.json(ledger);
  });

  // ── Quotes ──────────────────────────────────────────────────────────
  app.get('/quotes', async (c) => {
    const quotes = await getRepo(c).listQuotes({
      status: (c.req.query('status') as QuoteStatus | undefined) || undefined,
      customerId: c.req.query('customerId') || undefined,
      search: c.req.query('search') || undefined,
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
      page: c.req.query('page') ? Number(c.req.query('page')) : undefined,
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json(quotes);
  });

  app.get('/quotes/:id', async (c) => {
    const quote = await getRepo(c).getQuote(c.req.param('id'));
    if (!quote) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }
    return c.json(quote);
  });

  app.post('/quotes', async (c) => {
    const input = await parseJsonBody(c, createQuoteSchema);
    const quote = await getRepo(c).createQuote(input);
    return c.json(quote, 201);
  });

  app.patch('/quotes/:id', async (c) => {
    const input = await parseJsonBody(c, updateQuoteSchema);
    const quote = await getRepo(c).updateQuote(c.req.param('id'), input);
    return c.json(quote);
  });

  app.delete('/quotes/:id', async (c) => {
    await getRepo(c).deleteQuote(c.req.param('id'));
    return c.json({ deleted: true });
  });

  app.post('/quotes/:id/duplicate', async (c) => {
    const quote = await getRepo(c).duplicateQuote(c.req.param('id'));
    return c.json(quote, 201);
  });

  app.post('/quotes/:id/send', async (c) => {
    const quote = await getRepo(c).markQuoteSent(c.req.param('id'));
    return c.json(quote);
  });

  app.post('/quotes/:id/payments', async (c) => {
    const input = await parseJsonBody(c, recordPaymentSchema);
    const payment = await getRepo(c).recordQuotePayment(
      c.req.param('id'),
      input,
    );
    return c.json(payment, 201);
  });

  app.post('/quotes/:id/convert', async (c) => {
    const bill = await getRepo(c).convertQuoteToBill(c.req.param('id'));
    return c.json(bill, 201);
  });

  // ── Bills ───────────────────────────────────────────────────────────
  app.get('/bills', async (c) => {
    const bills = await getRepo(c).listBills({
      status: (c.req.query('status') as BillStatus | undefined) || undefined,
      customerId: c.req.query('customerId') || undefined,
      search: c.req.query('search') || undefined,
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
      page: c.req.query('page') ? Number(c.req.query('page')) : undefined,
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json(bills);
  });

  app.get('/bills/:id', async (c) => {
    const bill = await getRepo(c).getBill(c.req.param('id'));
    if (!bill) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }
    return c.json(bill);
  });

  app.post('/bills', async (c) => {
    const input = await parseJsonBody(c, createBillSchema);
    const bill = await getRepo(c).createBill(input);
    return c.json(bill, 201);
  });

  app.patch('/bills/:id', async (c) => {
    const input = await parseJsonBody(c, updateBillSchema);
    const bill = await getRepo(c).updateBill(c.req.param('id'), input);
    return c.json(bill);
  });

  app.post('/bills/:id/finalize', async (c) => {
    const input = await parseJsonBody(c, finalizeBillSchema);
    const bill = await getRepo(c).finalizeBill(c.req.param('id'), input);
    return c.json(bill);
  });

  app.post('/bills/:id/payments', async (c) => {
    const input = await parseJsonBody(c, recordPaymentSchema);
    const bill = await getRepo(c).recordBillPayment(c.req.param('id'), input);
    return c.json(bill, 201);
  });

  app.post('/bills/:id/void', async (c) => {
    const bill = await getRepo(c).voidBill(c.req.param('id'));
    return c.json(bill);
  });

  // ── Summary ─────────────────────────────────────────────────────────
  app.get('/summary', async (c) => {
    const summary = await getRepo(c).getSummary({
      from: c.req.query('from') || undefined,
      to: c.req.query('to') || undefined,
    });
    return c.json(summary);
  });

  // ── Public Share Links ──────────────────────────────────────────────
  app.get('/public/quotes/:token', async (c) => {
    const repo = getRepo(c);
    const [quote, config] = await Promise.all([
      repo.getQuoteByToken(c.req.param('token')),
      repo.getConfig(),
    ]);
    if (!quote) {
      throw new BillcraftError('NOT_FOUND', 'Quote not found', 404);
    }

    const upiUri =
      config.upiId && quote.paymentBreakdown.balanceDue > 0
        ? buildUpiUri({
            upiId: config.upiId,
            payeeName: config.upiPayeeName || config.businessName,
            amount: quote.paymentBreakdown.balanceDue,
            note: quote.quoteNumber,
            currency: config.currency,
          })
        : null;

    const { lowStockWarnings: _hiddenStock, ...publicQuote } = quote;

    return c.json({
      quote: publicQuote,
      business: {
        businessName: config.businessName,
        businessAddress: config.businessAddress,
        businessPhone: config.businessPhone,
        businessTaxId: config.businessTaxId,
        logoUrl: config.logoUrl,
        ownerName: config.ownerName,
        ownerSignatureUrl: config.ownerSignatureUrl,
        currency: config.currency,
        upiId: config.upiId,
        upiPayeeName: config.upiPayeeName,
        bankDetails: config.bankDetails,
        termsAndConditions: config.termsAndConditions,
        quoteTermsAndConditions: config.quoteTermsAndConditions,
        billTermsAndConditions: config.billTermsAndConditions,
        layoutConfig: config.layoutConfig,
      },
      upiUri,
    });
  });

  app.post('/public/quotes/:token/accept', async (c) => {
    const { lowStockWarnings: _hiddenStock, ...publicQuote } =
      await getRepo(c).acceptQuoteByToken(
        c.req.param('token'),
        await parseJsonBody(c, acceptQuoteSchema),
      );
    return c.json(publicQuote);
  });

  app.post('/public/quotes/:token/decline', async (c) => {
    const { lowStockWarnings: _hiddenStock, ...publicQuote } =
      await getRepo(c).declineQuoteByToken(
        c.req.param('token'),
        await parseJsonBody(c, declineQuoteSchema),
      );
    return c.json(publicQuote);
  });

  app.get('/public/bills/:token', async (c) => {
    const repo = getRepo(c);
    const [bill, config] = await Promise.all([
      repo.getBillByToken(c.req.param('token')),
      repo.getConfig(),
    ]);
    if (!bill) {
      throw new BillcraftError('NOT_FOUND', 'Bill not found', 404);
    }

    const upiUri =
      config.upiId &&
      bill.status !== 'void' &&
      bill.paymentBreakdown.balanceDue > 0
        ? buildUpiUri({
            upiId: config.upiId,
            payeeName: config.upiPayeeName || config.businessName,
            amount: bill.paymentBreakdown.balanceDue,
            note: bill.billNumber ?? bill.id,
            currency: config.currency,
          })
        : null;

    return c.json({
      bill,
      business: {
        businessName: config.businessName,
        businessAddress: config.businessAddress,
        businessPhone: config.businessPhone,
        businessTaxId: config.businessTaxId,
        logoUrl: config.logoUrl,
        ownerName: config.ownerName,
        ownerSignatureUrl: config.ownerSignatureUrl,
        currency: config.currency,
        upiId: config.upiId,
        upiPayeeName: config.upiPayeeName,
        bankDetails: config.bankDetails,
        termsAndConditions: config.termsAndConditions,
        quoteTermsAndConditions: config.quoteTermsAndConditions,
        billTermsAndConditions: config.billTermsAndConditions,
        layoutConfig: config.layoutConfig,
      },
      upiUri,
    });
  });

  return app;
}
