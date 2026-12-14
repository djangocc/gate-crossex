import { expect, test } from '@playwright/test';

test('index follows the selected perpetual and hides old, missing or mismatched prices', async ({ page }, testInfo) => {
  await page.request.post('/__e2e/trading-mode', { data: { mode: 'readonly' } });
  let state = 'fresh';
  await page.route('**/index-price', async (route) => {
    expect(route.request().headers()['x-gct-read-intent']).toBe('index-price');
    const symbol = route.request().url().split('/').at(-2)!;
    const venue = symbol.split('_')[0];
    if (state === 'error') return route.fulfill({ status: 503, json: { error: 'index_price_unavailable' } });
    return route.fulfill({ json: {
      symbol: state === 'wrong' ? 'GATE_FUTURE_ETH_USDT' : symbol, venue, quote: 'USDT',
      indexPrice: venue === 'GATE' ? '82500.12' : '82502.58',
      sourceTimestamp: new Date(Date.now() - (state === 'old' ? 60_000 : 0)).toISOString(),
      fetchedAt: new Date().toISOString(), source: 'gate_crossex_rest', cacheStatus: 'fresh', upstreamStatus: 'healthy',
    } });
  });
  await page.goto('/');
  const index = page.locator('.headline-price .index-price-readout');
  await expect(index).toContainText('Index price');
  await expect(index.locator('b')).toHaveText('82,500.12');
  await page.locator('.market-header').screenshot({ path: testInfo.outputPath('header.png') });
  await page.getByRole('button', { name: 'Execution venue: Gate.io' }).click();
  await page.getByRole('menuitemradio', { name: /Binance/ }).click();
  await expect(index.locator('b')).toHaveText('82,502.58');
  state = 'old';
  await expect(index).toContainText('Data delayed');
  await expect(index.locator('b')).toHaveText('—');
  state = 'wrong';
  await expect(index).toContainText('Unavailable');
  await expect(index.locator('b')).toHaveText('—');
  state = 'fresh';
  await expect(index.locator('b')).toHaveText('82,502.58');
  state = 'error';
  await expect(index.locator('b')).toHaveText('—');
});

test('Chinese index remains visible for micro prices on mobile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.request.post('/__e2e/trading-mode', { data: { mode: 'readonly' } });
  await page.route('**/api/preferences', (route) => route.fulfill({ json: { preferences: { theme: 'light', language: 'zh' } } }));
  await page.route('**/index-price', (route) => route.fulfill({ json: {
    symbol: route.request().url().split('/').at(-2), venue: 'GATE', quote: 'USDT', indexPrice: '0.0000012345',
    sourceTimestamp: new Date().toISOString(), fetchedAt: new Date().toISOString(), source: 'gate_crossex_rest',
    cacheStatus: 'fresh', upstreamStatus: 'healthy',
  } }));
  await page.goto('/');
  const index = page.locator('.index-price-readout');
  await expect(index).toContainText('指数价格');
  await expect(index.locator('b')).toHaveText('0.0000012345');
  await expect(index).toBeInViewport({ ratio: 1 });
  await page.locator('.market-header').screenshot({ path: testInfo.outputPath('mobile.png') });
});
