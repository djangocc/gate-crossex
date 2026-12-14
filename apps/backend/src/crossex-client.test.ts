import { describe, expect, it, vi } from 'vitest';
import { GateApiError, GateCrossExClient, signGateRequest } from './crossex-client.js';

describe('Gate APIv4 signing', () => {
  it('uses the documented method, path, query, payload hash, and timestamp order', () => {
    expect(signGateRequest({
      method: 'GET',
      requestPath: '/api/v4/crossex/accounts',
      queryString: '',
      body: '',
      timestamp: '1700000000',
      secret: 'test-secret',
    })).toBe('7d6704962cf24815f78524d46ef07834d5fd5359af08ed4ed100273517d1932cd4d233335ce49c1c30abcd12ded2d8e993c0ccd93718cd68a2b0011d66a8bc04');
  });

  it('queries order history with signed GETs, stable paging and settlement filters', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/crossex/history_orders?page=2&limit=1000&symbol=ASTER_FUTURE_PTB_USDT&from=1000&to=2000&attributes=SETTLEMENT');
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      expect(new Headers(init?.headers).get('X-Gate-Channel-Id')).toBeNull();
      return new Response(JSON.stringify([{
        order_id: '9007199254740991001', text: '', symbol: 'ASTER_FUTURE_PTB_USDT', state: 'FILLED',
        side: 'SELL', type: 'MARKET', qty: '123', executed_qty: '123', executed_avg_price: '0.0006073',
        attribute: 'SETTLEMENT', reason: 'delist', position_side: 'LONG', reduce_only: 'true',
        create_time: '1500', update_time: '1500',
      }]));
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);
    const orders = await client.queryHistoryOrders({ apiKey: 'test-key', apiSecret: 'test-secret' }, {
      page: 2, limit: 1000, symbol: 'ASTER_FUTURE_PTB_USDT', from: 1000, to: 2000, attributes: 'SETTLEMENT',
    });
    expect(orders[0]).toMatchObject({ order_id: '9007199254740991001', executed_avg_price: '0.0006073', reason: 'delist' });
  });

  it('queries historical positions with signed read-only paging and keeps missing fees unknown', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/crossex/history_positions?page=2&limit=1000&symbol=ASTER_FUTURE_PTB_USDT&from=0&to=2000');
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      expect(new Headers(init?.headers).get('X-Gate-Channel-Id')).toBeNull();
      return new Response(JSON.stringify([{
        position_id: '9007199254740993001', user_id: 'private-user', symbol: 'ASTER_FUTURE_PTB_USDT',
        position_side: 'LONG', closed_type: 'COMPLETE_CLOSED', closed_pnl: '-12.345678901234567891',
        open_avg_price: '0.00124691357891234567891', closed_avg_price: '0.0011234567899', closed_qty: '100000',
        max_position_qty: '100000', closed_value: '112.34567899', create_time: '1000', update_time: '1500',
      }]));
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);
    const positions = await client.queryHistoryPositions({ apiKey: 'test-key', apiSecret: 'test-secret' }, {
      page: 2, limit: 1000, symbol: 'ASTER_FUTURE_PTB_USDT', from: 0, to: 2000,
    });
    expect(positions[0]).toMatchObject({ position_id: '9007199254740993001', closed_pnl: '-12.345678901234567891', fee: null, funding_fee: null, liq_fee: null });
    expect(positions[0]).not.toHaveProperty('user_id');
  });

  it('sends only a signed read-only account request to the documented production endpoint', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      const headers = new Headers(init?.headers);
      expect(headers.get('KEY')).toBe('test-api-key');
      expect(headers.get('Timestamp')).toBe('1700000000');
      expect(headers.get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      expect(headers.get('X-Gate-Channel-Id')).toBeNull();
      return new Response(JSON.stringify({
        available_margin: '100',
        margin_balance: '100',
        initial_margin: '0',
        maintenance_margin: '0',
        initial_margin_rate: '0',
        maintenance_margin_rate: '0',
        position_mode: 'SINGLE',
        account_mode: 'CROSS_EXCHANGE',
        exchange_type: 'CROSSEX',
        update_time: '1783689000000',
        assets: [],
      }), { status: 200 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);
    const account = await client.queryAccount({ apiKey: 'test-api-key', apiSecret: 'test-secret' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.gateio.ws/api/v4/crossex/accounts',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(account.account_mode).toBe('CROSS_EXCHANGE');
  });

  it.each(['DERIBIT', 'ASTER'])('signs the required exchange_type query for an isolated %s account', async (venue) => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe(`https://api.gateio.ws/api/v4/crossex/accounts?exchange_type=${venue}`);
      expect(new Headers(init?.headers).get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      return new Response(JSON.stringify({
        available_margin: '250', margin_balance: '300', initial_margin: '50', maintenance_margin: '20',
        initial_margin_rate: '6', maintenance_margin_rate: '15', position_mode: 'SINGLE',
        account_mode: 'ISOLATED_EXCHANGE', exchange_type: venue, update_time: '1783689000000', assets: [],
      }), { status: 200 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);

    await expect(client.queryAccount(
      { apiKey: 'test-api-key', apiSecret: 'test-secret' },
      venue.toLowerCase(),
    )).resolves.toMatchObject({ account_mode: 'ISOLATED_EXCHANGE', exchange_type: venue });
  });

  it('queries exact Gate Spot available balances with the same signed credentials', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/spot/accounts');
      const headers = new Headers(init?.headers);
      expect(headers.get('KEY')).toBe('test-api-key');
      expect(headers.get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      return new Response(JSON.stringify([{ currency: 'USDC', available: '42.50000001', locked: '0' }]));
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);

    await expect(client.querySpotAccounts({ apiKey: 'test-api-key', apiSecret: 'test-secret' })).resolves.toEqual([
      { currency: 'USDC', available: '42.50000001', locked: '0' },
    ]);
  });

  it('surfaces only the documented Gate error label', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      label: 'INVALID_SIGNATURE',
      message: 'sensitive upstream detail',
    }), { status: 401 }));
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);

    await expect(client.queryAccount({ apiKey: 'test-api-key', apiSecret: 'test-secret' }))
      .rejects.toEqual(new GateApiError(401, 'INVALID_SIGNATURE'));
  });

  it('signs CrossEx order create and cancel requests without broker attribution', async () => {
    const calls: Array<{ url: string; method: string; body: string | null; sign: string | null; channel: string | null }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(url), method: init?.method ?? '', body: init?.body ? String(init.body) : null, sign: headers.get('SIGN'), channel: headers.get('X-Gate-Channel-Id') });
      return new Response(JSON.stringify({ order_id: '123456', text: 'gct-order-1' }), { status: 200 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };
    await client.createOrder(credentials, { text: 'gct-order-1', symbol: 'OKX_FUTURE_BTC_USDT', side: 'BUY',
      type: 'LIMIT', time_in_force: 'POC', qty: '0.01', price: '62000', reduce_only: 'false', position_side: 'NONE' });
    await client.cancelOrder(credentials, '123456');

    expect(calls).toEqual([
      expect.objectContaining({ url: 'https://api.gateio.ws/api/v4/crossex/orders', method: 'POST', body: expect.stringContaining('OKX_FUTURE_BTC_USDT'), sign: expect.stringMatching(/^[a-f0-9]{128}$/), channel: null }),
      expect.objectContaining({ url: 'https://api.gateio.ws/api/v4/crossex/orders/123456', method: 'DELETE', body: null, sign: expect.stringMatching(/^[a-f0-9]{128}$/), channel: null }),
    ]);
  });

  it('enriches the five portfolio reads with the documented per-symbol ADL ranks', async () => {
    const account = {
      available_margin: '100', margin_balance: '100', initial_margin: '0', maintenance_margin: '0',
      initial_margin_rate: '0', maintenance_margin_rate: '0', position_mode: 'SINGLE',
      account_mode: 'CROSS_EXCHANGE', exchange_type: 'CROSSEX', update_time: '1783689000000', assets: [],
    };
    const position = {
      position_id: 'p1', symbol: 'BINANCE_FUTURE_BTC_USDT', position_side: 'LONG', initial_margin: '10',
      maintenance_margin: '2', position_qty: '0.01', position_value: '640', upnl: '2', upnl_rate: '0.01',
      entry_price: '63000', mark_price: '64000', leverage: '3', max_leverage: '20', risk_limit: '1',
      fee: '0.1', funding_fee: '0', funding_time: '0', create_time: '1783600000000',
      update_time: '1783689000000', closed_pnl: '0',
    };
    const order = {
      order_id: 'o1', client_order_id: 'c1', state: 'OPEN', symbol: 'OKX_FUTURE_BTC_USDT', side: 'SELL',
      type: 'LIMIT', attribute: 'COMMON', exchange_type: 'OKX', business_type: 'FUTURE', qty: '0.01',
      quote_qty: '0', price: '65000', time_in_force: 'GTC', executed_qty: '0', executed_amount: '0',
      executed_avg_price: '0', fee_coin: 'USDT', fee: '0', reduce_only: 'false', leverage: '3', reason: '',
      last_executed_qty: '0', last_executed_price: '0', last_executed_amount: '0', position_side: 'NONE',
      create_time: '1783600000000', update_time: '1783600000000',
    };
    const trade = {
      transaction_id: 't1', order_id: 'o0', text: 'c0', symbol: 'BINANCE_FUTURE_BTC_USDT',
      exchange_type: 'BINANCE', business_type: 'FUTURE', side: 'BUY', qty: '0.01', price: '63000',
      fee: '0.1', fee_coin: 'USDT', fee_rate: '0.0005', match_role: 'TAKER', rpnl: '0',
      position_mode: 'BOTH', position_side: 'LONG', create_time: '1783600000000',
    };
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      const headers = new Headers(init?.headers);
      expect(headers.get('KEY')).toBe('test-api-key');
      expect(headers.get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      const value = String(url);
      if (value.endsWith('/crossex/accounts')) return new Response(JSON.stringify(account));
      if (value.endsWith('/crossex/positions')) return new Response(JSON.stringify([position]));
      if (value.endsWith('/crossex/adl_rank?symbol=BINANCE_FUTURE_BTC_USDT')) return new Response(JSON.stringify({
        user_id: 'user-1', symbol: 'BINANCE_FUTURE_BTC_USDT',
        crossex_adl_rank: '4', exchange_adl_rank: '3',
      }));
      if (value.endsWith('/crossex/margin_positions')) return new Response('[]');
      if (value.endsWith('/crossex/open_orders')) return new Response(JSON.stringify([order]));
      if (value.endsWith('/crossex/history_trades?page=1&limit=100')) return new Response(JSON.stringify([trade]));
      return new Response('{}', { status: 404 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);

    const portfolio = await client.queryPortfolio({ apiKey: 'test-api-key', apiSecret: 'test-secret' });

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(portfolio.positions[0]?.position_id).toBe('p1');
    expect(portfolio.adlRanks).toEqual([expect.objectContaining({
      symbol: 'BINANCE_FUTURE_BTC_USDT', crossex_adl_rank: '4', exchange_adl_rank: '3',
    })]);
    expect(portfolio.openOrders[0]?.client_order_id).toBe('c1');
    expect(portfolio.recentTrades[0]?.transaction_id).toBe('t1');
  });

  it('also accepts an array-shaped ADL response', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{
      user_id: 'user-1', symbol: 'OKX_FUTURE_BTC_USDT',
      crossex_adl_rank: '2', exchange_adl_rank: '1',
    }])));
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);

    await expect(client.queryAdlRanks(
      { apiKey: 'test-api-key', apiSecret: 'test-secret' },
      ['OKX_FUTURE_BTC_USDT'],
    )).resolves.toEqual([expect.objectContaining({
      symbol: 'OKX_FUTURE_BTC_USDT', crossex_adl_rank: '2', exchange_adl_rank: '1',
    })]);
  });

  it('keeps the portfolio usable when supplemental ADL data is unavailable', async () => {
    const account = {
      available_margin: '100', margin_balance: '100', initial_margin: '0', maintenance_margin: '0',
      initial_margin_rate: '0', maintenance_margin_rate: '0', position_mode: 'SINGLE',
      account_mode: 'CROSS_EXCHANGE', exchange_type: 'CROSSEX', update_time: '1783689000000', assets: [],
    };
    const position = {
      position_id: 'p1', symbol: 'OKX_FUTURE_BTC_USDT', position_side: 'LONG', initial_margin: '10',
      maintenance_margin: '2', position_qty: '0.01', position_value: '640', upnl: '2', upnl_rate: '0.01',
      entry_price: '63000', mark_price: '64000', leverage: '3', max_leverage: '20', risk_limit: '1',
      fee: '0.1', funding_fee: '0', funding_time: '0', create_time: '1783600000000',
      update_time: '1783689000000', closed_pnl: '0',
    };
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const value = String(url);
      if (value.endsWith('/crossex/accounts')) return new Response(JSON.stringify(account));
      if (value.endsWith('/crossex/positions')) return new Response(JSON.stringify([position]));
      if (value.includes('/crossex/adl_rank?')) return new Response(JSON.stringify({ label: 'ADL_UNAVAILABLE' }), { status: 503 });
      return new Response('[]');
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);

    await expect(client.queryPortfolio({ apiKey: 'test-api-key', apiSecret: 'test-secret' }))
      .resolves.toMatchObject({ positions: [position], adlRanks: [] });
  });

  it('stops supplemental ADL enrichment after the first rate limit', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ label: 'RATE_LIMITED' }),
      { status: 429, headers: { 'Retry-After': '30' } },
    ));
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);

    await expect(client.queryAdlRanks(
      { apiKey: 'test-api-key', apiSecret: 'test-secret' },
      ['BINANCE_FUTURE_BTC_USDT', 'OKX_FUTURE_BTC_USDT', 'BYBIT_FUTURE_BTC_USDT'],
    )).resolves.toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('validates nullable fields from the public CrossEx symbol catalog', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{
      symbol: 'GATE_FUTURE_BTC_USDT', exchange_type: 'GATE', business_type: 'FUTURE', state: 'live',
      min_size: '0.0001', min_notional: null, lot_size: '0.0001', tick_size: '0.1',
      max_num_orders: '50', max_market_size: null, max_limit_size: '1200', contract_size: null,
      liquidation_fee: '0.005', default_leverage: '5', delist_time: '0',
    }]), { status: 200 }));
    const client = new GateCrossExClient(fetchMock as typeof fetch);

    const symbols = await client.querySymbols();

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.gateio.ws/api/v4/crossex/rule/symbols',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(symbols[0]).toMatchObject({ symbol: 'GATE_FUTURE_BTC_USDT', min_notional: null });
  });

  it('queries a single order by id or client text with the documented GET route', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/crossex/orders/gct-abc_1');
      return new Response(JSON.stringify({
        order_id: '2048522992198912', text: 'gct-abc_1', state: 'FILLED', symbol: 'BINANCE_FUTURE_BTC_USDT',
        side: 'BUY', type: 'MARKET', attribute: 'COMMON', exchange_type: 'BINANCE', business_type: 'FUTURE',
        qty: '0.01', quote_qty: '0', price: '0', time_in_force: 'IOC', executed_qty: '0.01',
        executed_amount: '640', executed_avg_price: '64000', fee_coin: 'USDT', fee: '0.32',
        reduce_only: 'false', leverage: '3', reason: '', last_executed_qty: '0.01',
        last_executed_price: '64000', last_executed_amount: '640', position_side: 'NONE',
        create_time: '1783600000000', update_time: '1783600001000',
      }), { status: 200 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);

    const order = await client.queryOrder({ apiKey: 'test-api-key', apiSecret: 'test-secret' }, 'gct-abc_1');

    expect(order.state).toBe('FILLED');
    expect(order.executed_qty).toBe('0.01');
    await expect(client.queryOrder({ apiKey: 'k', apiSecret: 's' }, 'bad id!'))
      .rejects.toEqual(new GateApiError(0, 'INVALID_ORDER_ID'));
  });

  it('queries and updates leverage through the documented CrossEx routes', async () => {
    const calls: Array<{ url: string; method: string; body: string | null; channel: string | null }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(url),
        method: init?.method ?? '',
        body: init?.body ? String(init.body) : null,
        channel: headers.get('X-Gate-Channel-Id'),
      });
      if (init?.method === 'GET') return new Response(JSON.stringify({ BINANCE_FUTURE_BTC_USDT: '5' }));
      return new Response(JSON.stringify({ symbol: 'BINANCE_FUTURE_BTC_USDT', leverage: '10' }), { status: 202 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };

    const current = await client.queryLeverages(credentials, ['BINANCE_FUTURE_BTC_USDT']);
    const updated = await client.setLeverage(credentials, 'BINANCE_FUTURE_BTC_USDT', '10');

    expect(current.BINANCE_FUTURE_BTC_USDT).toBe('5');
    expect(updated).toEqual({ symbol: 'BINANCE_FUTURE_BTC_USDT', leverage: '10' });
    expect(calls).toEqual([
      {
        url: 'https://api.gateio.ws/api/v4/crossex/positions/leverage?symbols=BINANCE_FUTURE_BTC_USDT',
        method: 'GET',
        body: null,
        channel: null,
      },
      {
        url: 'https://api.gateio.ws/api/v4/crossex/positions/leverage',
        method: 'POST',
        body: '{"symbol":"BINANCE_FUTURE_BTC_USDT","leverage":"10"}',
        channel: null,
      },
    ]);
  });

  it('serializes authenticated workflows so independent callers cannot burst Gate', async () => {
    let releaseFirst: (() => void) | undefined;
    const firstBlocked = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let active = 0;
    let maxActive = 0;
    let calls = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      calls += 1;
      active += 1;
      maxActive = Math.max(maxActive, active);
      if (calls === 1) await firstBlocked;
      active -= 1;
      if (String(url).endsWith('/crossex/accounts')) {
        return new Response(JSON.stringify({
          available_margin: '100', margin_balance: '100', initial_margin: '0', maintenance_margin: '0',
          initial_margin_rate: '0', maintenance_margin_rate: '0', position_mode: 'SINGLE',
          account_mode: 'CROSS_EXCHANGE', exchange_type: 'CROSSEX', update_time: '1783689000000', assets: [],
        }));
      }
      return new Response(JSON.stringify({ BINANCE_FUTURE_BTC_USDT: '5' }));
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };

    const account = client.queryAccount(credentials);
    const leverage = client.queryLeverages(credentials, ['BINANCE_FUTURE_BTC_USDT']);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    releaseFirst?.();
    await Promise.all([account, leverage]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it('runs urgent order cancellation ahead of queued portfolio reads', async () => {
    let releaseFirst: (() => void) | undefined;
    const firstBlocked = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const calls: string[] = [];
    const account = {
      available_margin: '100', margin_balance: '100', initial_margin: '0', maintenance_margin: '0',
      initial_margin_rate: '0', maintenance_margin_rate: '0', position_mode: 'SINGLE',
      account_mode: 'CROSS_EXCHANGE', exchange_type: 'CROSSEX', update_time: '1783689000000', assets: [],
    };
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      calls.push(path);
      if (calls.length === 1) await firstBlocked;
      if (path.endsWith('/accounts')) return new Response(JSON.stringify(account));
      if (path.endsWith('/orders/cancel-me')) {
        return new Response(JSON.stringify({ order_id: 'cancel-me', text: 'gct-cancel-me' }));
      }
      return new Response('[]');
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };

    const portfolio = client.queryPortfolio(credentials);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const cancellation = client.cancelOrder(credentials, 'cancel-me');
    releaseFirst?.();
    await Promise.all([portfolio, cancellation]);

    expect(calls.slice(0, 2)).toEqual([
      '/api/v4/crossex/accounts',
      '/api/v4/crossex/orders/cancel-me',
    ]);
  });

  it('stops reading an oversized authenticated response stream at the byte limit', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600_000));
        controller.enqueue(new Uint8Array(600_000));
      },
      cancel() {
        cancelled = true;
      },
    });
    const client = new GateCrossExClient(
      vi.fn(async () => new Response(stream, { status: 200 })) as typeof fetch,
      () => 1_700_000_000_000,
      undefined,
      0,
    );

    await expect(client.queryAccount({ apiKey: 'test-api-key', apiSecret: 'test-secret' }))
      .rejects.toEqual(new GateApiError(200, 'RESPONSE_TOO_LARGE'));
    expect(cancelled).toBe(true);
  });

  it('validates authenticated per-venue fee rates', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/crossex/fee');
      return new Response(JSON.stringify([
        { exchange_type: 'BINANCE', spot_maker_fee: '0.0001', spot_taker_fee: '0.00025', future_maker_fee: '0.00006', future_taker_fee: '0.00022', special_fee_list: [{ symbol: 'BINANCE_FUTURE_BTC_USDT', maker_fee_rate: '0.00001', taker_fee_rate: '0.00002' }] },
        { exchange_type: 'KRAKEN', spot_maker_fee: '0.0001', spot_taker_fee: '0.00025', future_maker_fee: '0.00006', future_taker_fee: '0.00022' },
      ]), { status: 200 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000);

    const fees = await client.queryFeeRates({ apiKey: 'test-api-key', apiSecret: 'test-secret' });

    expect(fees).toHaveLength(2);
    expect(fees[0]?.special_fee_list).toEqual([{ symbol: 'BINANCE_FUTURE_BTC_USDT', maker_fee_rate: '0.00001', taker_fee_rate: '0.00002' }]);
    expect(fees[1]).toMatchObject({ exchange_type: 'KRAKEN', future_taker_fee: '0.00022' });
  });

  it('validates public risk tiers and encodes the requested symbol list', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{
      symbol: 'BINANCE_FUTURE_BTC_USDT',
      tiers: [{
        min_risk_limit_value: '0', max_risk_limit_value: '3000000', quick_cal_amount: '0',
        leverage_max: '20', maintenance_rate: '0.0065', tier: '1',
      }],
    }]), { status: 200 }));
    const client = new GateCrossExClient(fetchMock as typeof fetch);

    const limits = await client.queryRiskLimits(['BINANCE_FUTURE_BTC_USDT']);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.gateio.ws/api/v4/crossex/rule/risk_limits?symbols=BINANCE_FUTURE_BTC_USDT',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(limits[0]?.tiers[0]?.quick_cal_amount).toBe('0');
  });

  it('uses the documented CrossEx transfer, history, currency, and account-book routes', async () => {
    const calls: Array<{ url: string; method: string; body: string | null; channel: string | null }> = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const value = String(url);
      const headers = new Headers(init?.headers);
      calls.push({
        url: value,
        method: init?.method ?? '',
        body: init?.body ? String(init.body) : null,
        channel: headers.get('X-Gate-Channel-Id'),
      });
      if (value.endsWith('/crossex/transfers/coin')) return new Response(JSON.stringify([
        { coin: 'USDT', min_trans_amount: '0.00000001', est_fee: '0', precision: 8, is_disabled: 0 },
      ]));
      if (init?.method === 'POST') return new Response(JSON.stringify({ tx_id: 'tx-1', text: 'portfolio_1' }));
      if (value.includes('/crossex/transfers?')) return new Response(JSON.stringify([{
        id: 'tx-1', text: 'portfolio_1', from_account_type: 'SPOT', to_account_type: 'CROSSEX', coin: 'USDT',
        amount: '25', actual_receive: '25', status: 'SUCCESS', fail_reason: null,
        create_time: 1783689000000, update_time: 1783689001000,
      }]));
      if (value.includes('/crossex/account_book?')) return new Response(JSON.stringify([{
        id: 'book-1', business_id: 'tx-1', statement_type: 'TRANSFER_IN', exchange_type: 'GATE', coin: 'USDT',
        symbol: null, change: '25', balance: '125', create_time: '1783689001000',
      }]));
      return new Response('{}', { status: 404 });
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_700_000_000_000, undefined, 0);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };

    const coins = await client.queryTransferCoins();
    const transfer = await client.createTransfer(credentials, {
      coin: 'USDT', amount: '25', from: 'SPOT', to: 'CROSSEX', text: 'portfolio_1',
    });
    const history = await client.queryTransfers(credentials, { coin: 'USDT', limit: 50 });
    const book = await client.queryAccountBook(credentials, { coin: 'USDT', limit: 50 });
    const fundingFees = await client.queryAccountBook(credentials, {
      coin: 'USDT', limit: 50, statementType: 'FUNDING_FEE',
    });
    await client.queryAccountBook(credentials, { coin: 'USDT', limit: 100, page: 3, to: 1783689000000 });
    await client.queryTransfers(credentials, { limit: 100, page: 2, to: 1783689000000 });

    expect(coins[0]).toMatchObject({ coin: 'USDT', min_trans_amount: '0.00000001', est_fee: '0', precision: 8 });
    expect(transfer).toEqual({ tx_id: 'tx-1', text: 'portfolio_1' });
    expect(history[0]).toMatchObject({ id: 'tx-1', status: 'SUCCESS' });
    expect(book[0]).toMatchObject({ id: 'book-1', statement_type: 'TRANSFER_IN' });
    expect(fundingFees[0]).toMatchObject({ id: 'book-1' });
    expect(calls).toEqual([
      { url: 'https://api.gateio.ws/api/v4/crossex/transfers/coin', method: 'GET', body: null, channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/transfers', method: 'POST', body: '{"coin":"USDT","amount":"25","from":"SPOT","to":"CROSSEX","text":"portfolio_1"}', channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/transfers?coin=USDT&page=1&limit=50', method: 'GET', body: null, channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/account_book?coin=USDT&page=1&limit=50', method: 'GET', body: null, channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/account_book?coin=USDT&statement_type=FUNDING_FEE&page=1&limit=50', method: 'GET', body: null, channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/account_book?coin=USDT&page=3&limit=100&to=1783689000000', method: 'GET', body: null, channel: null },
      { url: 'https://api.gateio.ws/api/v4/crossex/transfers?page=2&limit=100&to=1783689000000', method: 'GET', body: null, channel: null },
    ]);
  });
});

describe('CrossEx contract index prices', () => {
  it('keeps a ticker cooldown out of the account request queue', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => String(url).includes('/market/tickers')
      ? new Response('{}', { status: 429, headers: { 'Retry-After': '30' } })
      : new Response('[]'));
    const client = new GateCrossExClient(fetchMock as typeof fetch);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };
    await expect(client.queryMarketTickers(credentials, ['GATE_FUTURE_BTC_USDT'])).rejects.toMatchObject({ statusCode: 429 });
    await expect(client.querySpotAccounts(credentials)).resolves.toEqual([]);
  });

  it('spaces concurrent ticker reads without dropping the second asset', async () => {
    const times: number[] = [];
    const client = new GateCrossExClient(async () => {
      times.push(Date.now());
      return new Response('[]');
    });
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };
    await Promise.all(['BTC', 'MOVR'].map((asset) => client.queryMarketTickers(credentials, [`GATE_FUTURE_${asset}_USDT`])));
    expect(times).toHaveLength(2);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(1_000);
  });

  it('signs a narrowly scoped read and validates symbols', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://api.gateio.ws/api/v4/crossex/market/tickers?symbols=ASTER_FUTURE_BTC_USDT');
      expect(init?.method).toBe('GET');
      expect(init?.body).toBeUndefined();
      const headers = new Headers(init?.headers);
      expect(headers.get('KEY')).toBe('test-api-key');
      expect(headers.get('SIGN')).toMatch(/^[a-f0-9]{128}$/);
      expect(headers.get('X-Gate-Channel-Id')).toBeNull();
      return new Response(JSON.stringify([{ symbol: 'ASTER_FUTURE_BTC_USDT', index_price: '82500.12', timestamp: '1792650000000' }]));
    });
    const client = new GateCrossExClient(fetchMock as typeof fetch, () => 1_790_000_000_000, undefined, 0);
    const credentials = { apiKey: 'test-api-key', apiSecret: 'test-secret' };
    expect(await client.queryMarketTickers(credentials, ['ASTER_FUTURE_BTC_USDT'])).toEqual([
      { symbol: 'ASTER_FUTURE_BTC_USDT', index_price: '82500.12', timestamp: '1792650000000' },
    ]);
    await expect(client.queryMarketTickers(credentials, ['../accounts'])).rejects.toMatchObject({ label: 'INVALID_MARKET_TICKER_SYMBOLS' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
