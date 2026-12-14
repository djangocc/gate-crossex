import { useEffect, useState } from 'react';
import type { IndexPriceResponse } from '@gate-crossex/shared-types';
import { api } from './api.js';
import { useLanguage } from './i18n.js';

export function IndexPriceReadout({ symbol, venue, quote }: { symbol: string; venue: string; quote: string }) {
  const { t } = useLanguage();
  const [snapshot, setSnapshot] = useState<IndexPriceResponse | null>(null);
  const [status, setStatus] = useState<'Loading' | 'Unavailable' | 'Data delayed' | null>('Loading');

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let expiry: number | undefined;
    const refresh = async () => {
      let delay = 2_000;
      try {
        const result = await api.indexPrice(symbol);
        if (stopped) return;
        if (result.symbol !== symbol || result.venue !== symbol.split('_')[0] || result.quote !== quote) {
          throw new Error('index_symbol_mismatch');
        }
        window.clearTimeout(expiry);
        const age = Date.now() - Date.parse(result.sourceTimestamp);
        const delayed = result.cacheStatus !== 'fresh' || result.upstreamStatus !== 'healthy' || age > 15_000 || age < -5_000;
        setSnapshot(delayed ? null : result);
        setStatus(delayed ? 'Data delayed' : null);
        if (!delayed) {
          expiry = window.setTimeout(() => {
            setStatus('Data delayed');
            setSnapshot(null);
          }, 15_000 - age);
        }
      } catch {
        if (stopped) return;
        window.clearTimeout(expiry);
        setSnapshot(null);
        setStatus('Unavailable');
        delay += Math.random() * 800;
      }
      if (!stopped) timer = window.setTimeout(refresh, delay);
    };
    void refresh();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [symbol, quote]);

  const detail = snapshot
    ? `${venue} · ${symbol} · ${snapshot.indexPrice} ${quote} · ${t('Updated')} ${new Date(snapshot.sourceTimestamp).toLocaleTimeString()} · ${t('Refreshes every 2 seconds')}`
    : `${venue} · ${symbol} · ${status && t(status)}`;
  return <div className="index-price-readout" title={detail}>
    <span>{t('Index price')}</span>
    <b>{snapshot ? Number(snapshot.indexPrice).toLocaleString('en-US', { maximumSignificantDigits: 10 }) : '—'}</b>
    {status && status !== 'Loading' && <small>{t(status)}</small>}
  </div>;
}
