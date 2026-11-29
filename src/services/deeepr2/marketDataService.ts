import {
  AggTradeSample,
  DataFeedMeta,
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  FeedHealthStatus,
  LiveQuoteSnapshot,
  MacroMarketSnapshot,
  MultiTimeframeBundle,
  OhlcCandle,
  OrderBookLevel,
  RawDerivativesSnapshot,
  RawOrderBookSnapshot,
  TimeframeCandles,
} from './types';

export function getTimeframeSeconds(tf: DeeeprTimeframe): number {
  switch (tf) {
    case '15M':
      return 15 * 60;
    case '30M':
      return 30 * 60;
    case '1H':
      return 60 * 60;
    case '4H':
      return 4 * 60 * 60;
    case '1D':
      return 24 * 60 * 60;
    case '1W':
      return 7 * 24 * 60 * 60;
  }
}

function emptyMeta(source: string, reason: string | null = null): DataFeedMeta {
  return {
    source,
    status: 'UNAVAILABLE',
    lastUpdatedMs: null,
    stale: false,
    staleReason: reason,
    proxyNote: null,
    latencyMs: null,
  };
}

function isWeekendTraditionalMarketClosed(nowMs: number = Date.now()): boolean {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  // CME/Spot Metals & Oil closed Fri 22:00 UTC to Sun 22:00 UTC
  if (day === 6) return true;
  if (day === 5 && mins >= 22 * 60) return true;
  if (day === 0 && mins < 22 * 60) return true;
  return false;
}

// ---------- PURE TECHNICAL INDICATOR MATH (CLOSED CANDLES PRIORITY) ----------

export function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = [];
  let prev = values[0];
  result.push(prev);
  for (let i = 1; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    result.push(prev);
  }
  return result;
}

export function computeAtr14(candles: OhlcCandle[], period: number = 14): number | null {
  if (candles.length < period + 1) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return Number.isFinite(atr) ? atr : null;
}

export function computeRsi14(closes: number[], period: number = 14): number | null {
  if (closes.length < period + 1) return null;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta >= 0) avgGain += delta;
    else avgLoss += Math.abs(delta);
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  const rsi = 100 - 100 / (1 + rs);
  return Number.isFinite(rsi) ? Number(rsi.toFixed(2)) : null;
}

export function computeAdx14(candles: OhlcCandle[], period: number = 14): number | null {
  if (candles.length < period * 2 + 1) return null;
  const tr: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;
    plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);
    tr.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close)
      )
    );
  }

  let smoothTr = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlusDm = plusDm.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinusDm = minusDm.slice(0, period).reduce((a, b) => a + b, 0);
  const dxList: number[] = [];

  const pushDx = () => {
    if (smoothTr <= 0) return;
    const plusDi = (100 * smoothPlusDm) / smoothTr;
    const minusDi = (100 * smoothMinusDm) / smoothTr;
    const diSum = plusDi + minusDi;
    if (diSum > 0) {
      dxList.push((100 * Math.abs(plusDi - minusDi)) / diSum);
    }
  };
  pushDx();

  for (let i = period; i < tr.length; i++) {
    smoothTr = smoothTr - smoothTr / period + tr[i];
    smoothPlusDm = smoothPlusDm - smoothPlusDm / period + plusDm[i];
    smoothMinusDm = smoothMinusDm - smoothMinusDm / period + minusDm[i];
    pushDx();
  }

  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }
  return Number.isFinite(adx) ? Number(adx.toFixed(2)) : null;
}

export function computeBbWidthPct(
  closes: number[],
  period: number = 20,
  stdMult: number = 2
): number | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  if (mean <= 0) return null;
  const variance =
    slice.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / period;
  const std = Math.sqrt(variance);
  const upper = mean + stdMult * std;
  const lower = mean - stdMult * std;
  const widthPct = ((upper - lower) / mean) * 100;
  return Number.isFinite(widthPct) ? Number(widthPct.toFixed(2)) : null;
}

export function buildTimeframeCandles(
  symbol: DeeeprAssetSymbol,
  tf: DeeeprTimeframe,
  rawCandles: OhlcCandle[],
  meta: DataFeedMeta,
  nowMs: number = Date.now()
): TimeframeCandles {
  const sorted = [...rawCandles]
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.open > 0 &&
        c.close > 0
    )
    .sort((a, b) => a.time - b.time);

  // Deduplicate identical bar timestamps, keeping the latest record
  const deduped: OhlcCandle[] = [];
  for (const c of sorted) {
    if (deduped.length > 0 && deduped[deduped.length - 1].time === c.time) {
      deduped[deduped.length - 1] = c;
    } else {
      deduped.push(c);
    }
  }

  const tfSec = getTimeframeSeconds(tf);
  const nowSec = Math.floor(nowMs / 1000);
  const normalized = deduped.map((c) => ({
    ...c,
    closed: c.closed && nowSec >= c.time + tfSec ? true : nowSec >= c.time + tfSec,
  }));

  const closedCandles = normalized.filter((c) => c.closed);
  const liveCandle =
    normalized.length > 0 && !normalized[normalized.length - 1].closed
      ? normalized[normalized.length - 1]
      : null;

  const evalSet = closedCandles.length >= 20 ? closedCandles : normalized;
  const closes = evalSet.map((c) => c.close);
  const ema20Arr = computeEmaSeries(closes, 20);
  const ema50Arr = computeEmaSeries(closes, 50);
  const ema200Arr = computeEmaSeries(closes, 200);

  let stale = false;
  let staleReason: string | null = meta.staleReason;
  let finalStatus: FeedHealthStatus = meta.status;

  if (normalized.length === 0) {
    finalStatus = 'UNAVAILABLE';
    stale = true;
    staleReason = staleReason ?? 'No candles returned';
  } else {
    const lastTime = normalized[normalized.length - 1].time;
    const ageSec = nowSec - lastTime;
    const isTraditional = DEEEPR_ASSET_SPECS[symbol].category !== 'CRYPTO';
    const marketClosedWeekend = isTraditional && isWeekendTraditionalMarketClosed(nowMs);
    // Tolerance: 2.5x TF on active market; up to 72h if COMEX/NYMEX weekend closure
    const maxAllowedAge = marketClosedWeekend ? 75 * 3600 : Math.max(tfSec * 2.5, 3600);
    if (ageSec > maxAllowedAge) {
      stale = true;
      staleReason = `Last ${tf} candle is ${(ageSec / 60).toFixed(0)}m old`;
      if (finalStatus === 'LIVE') finalStatus = 'DELAYED';
    } else if (marketClosedWeekend && finalStatus === 'LIVE') {
      finalStatus = 'DELAYED';
      staleReason = 'Traditional market weekend session closed';
    }
  }

  return {
    tf,
    candles: normalized,
    closedCandles,
    liveCandle,
    atr14: computeAtr14(evalSet, 14),
    ema20: evalSet.length >= 20 ? ema20Arr[ema20Arr.length - 1] : null,
    ema50: evalSet.length >= 50 ? ema50Arr[ema50Arr.length - 1] : null,
    ema200: evalSet.length >= 120 ? ema200Arr[ema200Arr.length - 1] : null,
    rsi14: computeRsi14(closes, 14),
    adx14: computeAdx14(evalSet, 14),
    bbWidthPct: computeBbWidthPct(closes, 20, 2),
    meta: {
      ...meta,
      status: finalStatus,
      stale,
      staleReason,
    },
  };
}

// ---------- NETWORK HELPERS ----------

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number = 4500
): Promise<{ ok: boolean; data: T | null; latencyMs: number; error: string | null }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return {
        ok: false,
        data: null,
        latencyMs: Date.now() - started,
        error: `HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as T;
    return { ok: true, data: json, latencyMs: Date.now() - started, error: null };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      data: null,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

async function fetchViaCorsProxy<T>(
  targetUrl: string,
  timeoutMs: number = 6000
): Promise<{ ok: boolean; data: T | null; latencyMs: number; proxyUsed: string | null }> {
  const candidates = [
    {
      label: 'allorigins',
      url: `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    },
    {
      label: 'corsproxy',
      url: `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
    },
  ];
  for (const c of candidates) {
    const res = await fetchJsonWithTimeout<T>(c.url, timeoutMs);
    if (res.ok && res.data !== null) {
      return { ok: true, data: res.data, latencyMs: res.latencyMs, proxyUsed: c.label };
    }
  }
  return { ok: false, data: null, latencyMs: 0, proxyUsed: null };
}

function resampleCandles(
  candles: OhlcCandle[],
  bucketSeconds: number
): OhlcCandle[] {
  const buckets = new Map<number, OhlcCandle>();
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const nowSec = Math.floor(Date.now() / 1000);
  for (const c of sorted) {
    const bTime = Math.floor(c.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bTime);
    if (!existing) {
      buckets.set(bTime, {
        time: bTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
        closed: nowSec >= bTime + bucketSeconds,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

// ---------- EXCHANGE SPECIFIC KLINE FETCHERS ----------

function mapBinanceInterval(tf: DeeeprTimeframe): string {
  switch (tf) {
    case '15M':
      return '15m';
    case '30M':
      return '30m';
    case '1H':
      return '1h';
    case '4H':
      return '4h';
    case '1D':
      return '1d';
    case '1W':
      return '1w';
  }
}

function mapOkxBar(tf: DeeeprTimeframe): string {
  switch (tf) {
    case '15M':
      return '15m';
    case '30M':
      return '30m';
    case '1H':
      return '1H';
    case '4H':
      return '4H';
    case '1D':
      return '1Dutc';
    case '1W':
      return '1Wutc';
  }
}

function mapKrakenInterval(tf: DeeeprTimeframe): number {
  switch (tf) {
    case '15M':
      return 15;
    case '30M':
      return 30;
    case '1H':
      return 60;
    case '4H':
      return 240;
    case '1D':
      return 1440;
    case '1W':
      return 10080;
  }
}

async function fetchBinanceKlines(
  binanceSym: string,
  tf: DeeeprTimeframe,
  limit: number = 320
): Promise<{ candles: OhlcCandle[]; meta: DataFeedMeta } | null> {
  const interval = mapBinanceInterval(tf);
  const url = `https://api.binance.com/api/v3/klines?symbol=${binanceSym}&interval=${interval}&limit=${limit}`;
  const res = await fetchJsonWithTimeout<Array<[number, string, string, string, string, string, number]>>(url, 4200);
  if (!res.ok || !Array.isArray(res.data) || res.data.length < 20) return null;
  const nowMs = Date.now();
  const candles: OhlcCandle[] = res.data.map((row) => ({
    time: Math.floor(Number(row[0]) / 1000),
    open: parseFloat(row[1]),
    high: parseFloat(row[2]),
    low: parseFloat(row[3]),
    close: parseFloat(row[4]),
    volume: parseFloat(row[5]),
    closed: nowMs >= Number(row[6]),
  }));
  return {
    candles,
    meta: {
      source: `Binance Spot (${binanceSym} ${interval})`,
      status: 'LIVE',
      lastUpdatedMs: nowMs,
      stale: false,
      staleReason: null,
      proxyNote: null,
      latencyMs: res.latencyMs,
    },
  };
}

async function fetchOkxKlines(
  instId: string,
  tf: DeeeprTimeframe,
  limit: number = 300
): Promise<{ candles: OhlcCandle[]; meta: DataFeedMeta } | null> {
  const bar = mapOkxBar(tf);
  const url = `https://www.okx.com/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=${limit}`;
  const res = await fetchJsonWithTimeout<{
    code: string;
    data?: Array<[string, string, string, string, string, string, string, string, string]>;
  }>(url, 4500);
  if (!res.ok || !res.data || res.data.code !== '0' || !Array.isArray(res.data.data) || res.data.data.length < 20) {
    return null;
  }
  const nowMs = Date.now();
  const tfSec = getTimeframeSeconds(tf);
  const candles: OhlcCandle[] = res.data.data
    .map((r) => {
      const tSec = Math.floor(Number(r[0]) / 1000);
      return {
        time: tSec,
        open: parseFloat(r[1]),
        high: parseFloat(r[2]),
        low: parseFloat(r[3]),
        close: parseFloat(r[4]),
        volume: parseFloat(r[5]),
        closed: r[8] === '1' || Math.floor(nowMs / 1000) >= tSec + tfSec,
      };
    })
    .sort((a, b) => a.time - b.time);

  return {
    candles,
    meta: {
      source: `OKX Market API (${instId} ${bar})`,
      status: 'LIVE',
      lastUpdatedMs: nowMs,
      stale: false,
      staleReason: null,
      proxyNote: null,
      latencyMs: res.latencyMs,
    },
  };
}

async function fetchCoinbaseKlines(
  productId: string,
  tf: DeeeprTimeframe
): Promise<{ candles: OhlcCandle[]; meta: DataFeedMeta } | null> {
  let gran = 900;
  let needsResample4H = false;
  let needsResample30M = false;
  let needsResample1W = false;

  if (tf === '15M') gran = 900;
  else if (tf === '30M') {
    gran = 900;
    needsResample30M = true;
  } else if (tf === '1H') gran = 3600;
  else if (tf === '4H') {
    gran = 3600;
    needsResample4H = true;
  } else if (tf === '1D') gran = 86400;
  else if (tf === '1W') {
    gran = 86400;
    needsResample1W = true;
  }

  const url = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=${gran}`;
  const res = await fetchJsonWithTimeout<Array<[number, number, number, number, number, number]>>(url, 4500);
  if (!res.ok || !Array.isArray(res.data) || res.data.length < 20) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  let candles: OhlcCandle[] = res.data
    .map((r) => ({
      time: Number(r[0]),
      low: Number(r[1]),
      high: Number(r[2]),
      open: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      closed: nowSec >= Number(r[0]) + gran,
    }))
    .sort((a, b) => a.time - b.time);

  let note: string | null = null;
  if (needsResample30M) {
    candles = resampleCandles(candles, 1800);
    note = 'Resampled from Coinbase 15M';
  } else if (needsResample4H) {
    candles = resampleCandles(candles, 4 * 3600);
    note = 'Resampled from Coinbase 1H';
  } else if (needsResample1W) {
    candles = resampleCandles(candles, 7 * 86400);
    note = 'Resampled from Coinbase 1D';
  }

  return {
    candles,
    meta: {
      source: `Coinbase Exchange (${productId})`,
      status: 'LIVE',
      lastUpdatedMs: Date.now(),
      stale: false,
      staleReason: null,
      proxyNote: note,
      latencyMs: res.latencyMs,
    },
  };
}

async function fetchKrakenKlines(
  krakenPair: string,
  tf: DeeeprTimeframe
): Promise<{ candles: OhlcCandle[]; meta: DataFeedMeta } | null> {
  const interval = mapKrakenInterval(tf);
  const url = `https://api.kraken.com/0/public/OHLC?pair=${krakenPair}&interval=${interval}`;
  const res = await fetchJsonWithTimeout<{
    error: string[];
    result?: Record<string, Array<[number, string, string, string, string, string, string, number]>>;
  }>(url, 4500);
  if (!res.ok || !res.data || (res.data.error && res.data.error.length > 0) || !res.data.result) {
    return null;
  }
  const pairKey = Object.keys(res.data.result).find((k) => k !== 'last');
  if (!pairKey) return null;
  const rows = res.data.result[pairKey];
  if (!Array.isArray(rows) || rows.length < 15) return null;

  const tfSec = getTimeframeSeconds(tf);
  const nowSec = Math.floor(Date.now() / 1000);
  const candles: OhlcCandle[] = rows.map((r) => {
    const t = Number(r[0]);
    return {
      time: t,
      open: parseFloat(r[1]),
      high: parseFloat(r[2]),
      low: parseFloat(r[3]),
      close: parseFloat(r[4]),
      volume: parseFloat(r[6]),
      closed: nowSec >= t + tfSec,
    };
  });

  return {
    candles,
    meta: {
      source: `Kraken Public OHLC (${krakenPair})`,
      status: 'LIVE',
      lastUpdatedMs: Date.now(),
      stale: false,
      staleReason: null,
      proxyNote: null,
      latencyMs: res.latencyMs,
    },
  };
}

async function fetchYahooKlines(
  yahooSymbol: string,
  tf: DeeeprTimeframe
): Promise<{ candles: OhlcCandle[]; regularPrice: number | null; prevClose: number | null; meta: DataFeedMeta } | null> {
  let yInterval = '1h';
  let yRange = '1mo';
  let resample4H = false;

  if (tf === '15M') {
    yInterval = '15m';
    yRange = '10d';
  } else if (tf === '30M') {
    yInterval = '30m';
    yRange = '1mo';
  } else if (tf === '1H') {
    yInterval = '1h';
    yRange = '2mo';
  } else if (tf === '4H') {
    yInterval = '1h';
    yRange = '3mo';
    resample4H = true;
  } else if (tf === '1D') {
    yInterval = '1d';
    yRange = '2y';
  } else if (tf === '1W') {
    yInterval = '1wk';
    yRange = '5y';
  }

  const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    yahooSymbol
  )}?interval=${yInterval}&range=${yRange}`;

  const proxyRes = await fetchViaCorsProxy<{
    chart?: {
      result?: Array<{
        meta?: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  }>(targetUrl, 6000);

  const result = proxyRes.data?.chart?.result?.[0];
  const timestamps = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!proxyRes.ok || !result || !timestamps || !quote) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const tfSec = getTimeframeSeconds(tf);
  let candles: OhlcCandle[] = [];

  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (
      typeof t === 'number' &&
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      Number.isFinite(o) &&
      Number.isFinite(c)
    ) {
      candles.push({
        time: t,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
        closed: nowSec >= t + (resample4H ? 3600 : tfSec),
      });
    }
  }

  if (candles.length < 15) return null;

  let proxyNote = `Yahoo Finance via ${proxyRes.proxyUsed}`;
  if (resample4H) {
    candles = resampleCandles(candles, 4 * 3600);
    proxyNote = `Resampled 4H from Yahoo 1H (${proxyRes.proxyUsed})`;
  }

  return {
    candles,
    regularPrice:
      typeof result.meta?.regularMarketPrice === 'number'
        ? result.meta.regularMarketPrice
        : null,
    prevClose:
      typeof result.meta?.chartPreviousClose === 'number'
        ? result.meta.chartPreviousClose
        : typeof result.meta?.previousClose === 'number'
          ? result.meta.previousClose
          : null,
    meta: {
      source: `Yahoo Finance (${yahooSymbol})`,
      status: 'DELAYED', // Public Yahoo quotes are ~10-15m delayed or feed-proxied
      lastUpdatedMs: Date.now(),
      stale: false,
      staleReason: null,
      proxyNote,
      latencyMs: proxyRes.latencyMs,
    },
  };
}

// ---------- UNIFIED TIMEFRAME FETCHER WITH CACHE ----------

interface CachedTfEntry {
  data: TimeframeCandles;
  fetchedAtMs: number;
}

const tfCache = new Map<string, CachedTfEntry>();
const TF_CACHE_TTL_MS = 45_000;

export async function fetchAssetTimeframeCandles(
  symbol: DeeeprAssetSymbol,
  tf: DeeeprTimeframe,
  forceRefresh: boolean = false
): Promise<TimeframeCandles> {
  const cacheKey = `${symbol}:${tf}`;
  const cached = tfCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < TF_CACHE_TTL_MS) {
    return cached.data;
  }

  const spec = DEEEPR_ASSET_SPECS[symbol];

  if (spec.category === 'CRYPTO') {
    if (spec.binanceSpotSymbol) {
      const bin = await fetchBinanceKlines(spec.binanceSpotSymbol, tf);
      if (bin) {
        const built = buildTimeframeCandles(symbol, tf, bin.candles, bin.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    if (spec.okxInstId) {
      const okx = await fetchOkxKlines(spec.okxInstId, tf);
      if (okx) {
        const built = buildTimeframeCandles(symbol, tf, okx.candles, okx.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    if (spec.coinbaseProductId) {
      const cb = await fetchCoinbaseKlines(spec.coinbaseProductId, tf);
      if (cb) {
        const built = buildTimeframeCandles(symbol, tf, cb.candles, cb.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    if (spec.krakenPair) {
      const kr = await fetchKrakenKlines(spec.krakenPair, tf);
      if (kr) {
        const built = buildTimeframeCandles(symbol, tf, kr.candles, kr.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
  } else {
    // Metals & Energy: Try Yahoo Finance first (exact futures/spot), then Kraken/Binance PAXG/XAGUSD
    if (spec.yahooSymbols) {
      for (const ySym of spec.yahooSymbols) {
        const yh = await fetchYahooKlines(ySym, tf);
        if (yh && yh.candles.length >= 20) {
          const built = buildTimeframeCandles(symbol, tf, yh.candles, yh.meta);
          tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
          return built;
        }
      }
    }
    if (spec.krakenPair) {
      const kr = await fetchKrakenKlines(spec.krakenPair, tf);
      if (kr && kr.candles.length >= 20) {
        const meta: DataFeedMeta = {
          ...kr.meta,
          source: `${kr.meta.source}${symbol === 'XAUUSD' ? ' [PAXG Proxy]' : ''}`,
          proxyNote:
            symbol === 'XAUUSD'
              ? 'Kraken PAXG/USD tokenized gold proxy used for OHLC history'
              : kr.meta.proxyNote,
        };
        const built = buildTimeframeCandles(symbol, tf, kr.candles, meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    if (symbol === 'XAUUSD' && spec.binanceSpotSymbol) {
      const bin = await fetchBinanceKlines(spec.binanceSpotSymbol, tf);
      if (bin) {
        const meta: DataFeedMeta = {
          ...bin.meta,
          source: `Binance PAXGUSDT [Tokenized Gold Proxy]`,
          proxyNote: 'Binance PAXGUSDT tokenized gold candles used for Gold OHLC structure',
        };
        const built = buildTimeframeCandles(symbol, tf, bin.candles, meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
  }

  return buildTimeframeCandles(
    symbol,
    tf,
    [],
    emptyMeta(`${spec.displayName}`, `All historical OHLC feeds unreachable for ${symbol} ${tf}`)
  );
}

// ---------- LIVE QUOTES, ORDER BOOK, AGGTRADES, DERIVATIVES, MACRO ----------

export async function fetchLiveQuoteSnapshot(
  symbol: DeeeprAssetSymbol
): Promise<LiveQuoteSnapshot> {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  const nowMs = Date.now();

  if (spec.category === 'CRYPTO') {
    if (spec.binanceSpotSymbol) {
      const bin = await fetchJsonWithTimeout<{
        lastPrice: string;
        bidPrice: string;
        askPrice: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        quoteVolume: string;
      }>(`https://api.binance.com/api/v3/ticker/24hr?symbol=${spec.binanceSpotSymbol}`, 3500);

      if (bin.ok && bin.data && parseFloat(bin.data.lastPrice) > 0) {
        const price = parseFloat(bin.data.lastPrice);
        const bid = parseFloat(bin.data.bidPrice) || null;
        const ask = parseFloat(bin.data.askPrice) || null;
        const spreadPct =
          bid && ask && price > 0 ? Number((((ask - bid) / price) * 100).toFixed(4)) : null;
        return {
          symbol,
          price,
          bid,
          ask,
          spreadPct,
          change24hPct: Number(parseFloat(bin.data.priceChangePercent).toFixed(2)),
          high24h: parseFloat(bin.data.highPrice) || null,
          low24h: parseFloat(bin.data.lowPrice) || null,
          volume24hUsd: parseFloat(bin.data.quoteVolume) || null,
          meta: {
            source: `Binance Spot Ticker (${spec.binanceSpotSymbol})`,
            status: 'LIVE',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: null,
            proxyNote: null,
            latencyMs: bin.latencyMs,
          },
        };
      }
    }

    if (spec.okxInstId) {
      const okx = await fetchJsonWithTimeout<{
        code: string;
        data?: Array<{
          last: string;
          bidPx: string;
          askPx: string;
          open24h: string;
          high24h: string;
          low24h: string;
          volCcy24h: string;
        }>;
      }>(`https://www.okx.com/api/v5/market/ticker?instId=${spec.okxInstId}`, 3500);
      const t = okx.data?.data?.[0];
      if (okx.ok && t && parseFloat(t.last) > 0) {
        const price = parseFloat(t.last);
        const open24 = parseFloat(t.open24h);
        const bid = parseFloat(t.bidPx) || null;
        const ask = parseFloat(t.askPx) || null;
        return {
          symbol,
          price,
          bid,
          ask,
          spreadPct:
            bid && ask && price > 0 ? Number((((ask - bid) / price) * 100).toFixed(4)) : null,
          change24hPct:
            open24 > 0 ? Number((((price - open24) / open24) * 100).toFixed(2)) : null,
          high24h: parseFloat(t.high24h) || null,
          low24h: parseFloat(t.low24h) || null,
          volume24hUsd: parseFloat(t.volCcy24h) || null,
          meta: {
            source: `OKX Live Ticker (${spec.okxInstId})`,
            status: 'LIVE',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: null,
            proxyNote: null,
            latencyMs: okx.latencyMs,
          },
        };
      }
    }
  } else {
    // Metals (Gold-API) & Oil (Yahoo)
    if (spec.goldApiCode) {
      const gRes = await fetchJsonWithTimeout<{ price?: number; updatedAt?: string }>(
        `https://api.gold-api.com/price/${spec.goldApiCode}`,
        3500
      );
      if (gRes.ok && typeof gRes.data?.price === 'number' && gRes.data.price > 0) {
        return {
          symbol,
          price: gRes.data.price,
          bid: null,
          ask: null,
          spreadPct: null,
          change24hPct: null, // Enriched from daily candle if available
          high24h: null,
          low24h: null,
          volume24hUsd: null,
          meta: {
            source: `Gold-API Real-Time Spot (${spec.goldApiCode}/USD)`,
            status: isWeekendTraditionalMarketClosed(nowMs) ? 'DELAYED' : 'LIVE',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: isWeekendTraditionalMarketClosed(nowMs)
              ? 'Weekend session closed'
              : null,
            proxyNote: null,
            latencyMs: gRes.latencyMs,
          },
        };
      }
    }

    if (spec.yahooSymbols) {
      for (const ySym of spec.yahooSymbols) {
        const yh = await fetchYahooKlines(ySym, '1D');
        if (yh && yh.regularPrice && yh.regularPrice > 0) {
          const chg =
            yh.prevClose && yh.prevClose > 0
              ? Number((((yh.regularPrice - yh.prevClose) / yh.prevClose) * 100).toFixed(2))
              : null;
          const lastBar = yh.candles[yh.candles.length - 1];
          return {
            symbol,
            price: yh.regularPrice,
            bid: null,
            ask: null,
            spreadPct: null,
            change24hPct: chg,
            high24h: lastBar?.high ?? null,
            low24h: lastBar?.low ?? null,
            volume24hUsd: null,
            meta: yh.meta,
          };
        }
      }
    }

    // Last resort for XAUUSD: Binance PAXGUSDT
    if (symbol === 'XAUUSD') {
      const paxg = await fetchJsonWithTimeout<{ lastPrice: string; priceChangePercent: string }>(
        `https://api.binance.com/api/v3/ticker/24hr?symbol=PAXGUSDT`,
        3500
      );
      if (paxg.ok && paxg.data && parseFloat(paxg.data.lastPrice) > 0) {
        return {
          symbol,
          price: parseFloat(paxg.data.lastPrice),
          bid: null,
          ask: null,
          spreadPct: null,
          change24hPct: Number(parseFloat(paxg.data.priceChangePercent).toFixed(2)),
          high24h: null,
          low24h: null,
          volume24hUsd: null,
          meta: {
            source: 'Binance PAXGUSDT [Tokenized Gold Proxy]',
            status: 'ESTIMATED',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: null,
            proxyNote: 'PAXG proxy used because XAU spot endpoints unavailable',
            latencyMs: paxg.latencyMs,
          },
        };
      }
    }
  }

  return {
    symbol,
    price: null,
    bid: null,
    ask: null,
    spreadPct: null,
    change24hPct: null,
    high24h: null,
    low24h: null,
    volume24hUsd: null,
    meta: emptyMeta(spec.displayName, 'All live quote sources unavailable'),
  };
}

export async function fetchOrderBookSnapshot(
  symbol: DeeeprAssetSymbol,
  prevSnapshot?: RawOrderBookSnapshot | null
): Promise<RawOrderBookSnapshot> {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  if (!spec.capabilities.l2OrderBook || !spec.binanceSpotSymbol) {
    return {
      symbol,
      bids: [],
      asks: [],
      bestBid: null,
      bestAsk: null,
      prevBestBidVolumeUsd: null,
      prevBestAskVolumeUsd: null,
      meta: emptyMeta(
        `${spec.shortLabel} Spot/CFD`,
        'No public centralized L2 order book for OTC/Commodity markets'
      ),
    };
  }

  const prevBidVol = prevSnapshot
    ? prevSnapshot.bids.slice(0, 20).reduce((s, b) => s + b.notionalUsd, 0)
    : null;
  const prevAskVol = prevSnapshot
    ? prevSnapshot.asks.slice(0, 20).reduce((s, a) => s + a.notionalUsd, 0)
    : null;

  const res = await fetchJsonWithTimeout<{
    bids: Array<[string, string]>;
    asks: Array<[string, string]>;
  }>(`https://api.binance.com/api/v3/depth?symbol=${spec.binanceSpotSymbol}&limit=100`, 3500);

  if (res.ok && res.data && Array.isArray(res.data.bids) && Array.isArray(res.data.asks)) {
    const bids: OrderBookLevel[] = res.data.bids.map(([p, q]) => {
      const price = parseFloat(p);
      const quantity = parseFloat(q);
      return { price, quantity, notionalUsd: price * quantity };
    });
    const asks: OrderBookLevel[] = res.data.asks.map(([p, q]) => {
      const price = parseFloat(p);
      const quantity = parseFloat(q);
      return { price, quantity, notionalUsd: price * quantity };
    });
    return {
      symbol,
      bids,
      asks,
      bestBid: bids[0]?.price ?? null,
      bestAsk: asks[0]?.price ?? null,
      prevBestBidVolumeUsd: prevBidVol,
      prevBestAskVolumeUsd: prevAskVol,
      meta: {
        source: `Binance L2 Depth (${spec.binanceSpotSymbol})`,
        status: 'LIVE',
        lastUpdatedMs: Date.now(),
        stale: false,
        staleReason: null,
        proxyNote: null,
        latencyMs: res.latencyMs,
      },
    };
  }

  if (spec.okxInstId) {
    const okx = await fetchJsonWithTimeout<{
      code: string;
      data?: Array<{ bids: Array<[string, string, string, string]>; asks: Array<[string, string, string, string]> }>;
    }>(`https://www.okx.com/api/v5/market/books?instId=${spec.okxInstId}&sz=50`, 3500);
    const book = okx.data?.data?.[0];
    if (okx.ok && book) {
      const bids: OrderBookLevel[] = book.bids.map(([p, q]) => {
        const price = parseFloat(p);
        const quantity = parseFloat(q);
        return { price, quantity, notionalUsd: price * quantity };
      });
      const asks: OrderBookLevel[] = book.asks.map(([p, q]) => {
        const price = parseFloat(p);
        const quantity = parseFloat(q);
        return { price, quantity, notionalUsd: price * quantity };
      });
      return {
        symbol,
        bids,
        asks,
        bestBid: bids[0]?.price ?? null,
        bestAsk: asks[0]?.price ?? null,
        prevBestBidVolumeUsd: prevBidVol,
        prevBestAskVolumeUsd: prevAskVol,
        meta: {
          source: `OKX L2 Book (${spec.okxInstId})`,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: okx.latencyMs,
        },
      };
    }
  }

  return {
    symbol,
    bids: [],
    asks: [],
    bestBid: null,
    bestAsk: null,
    prevBestBidVolumeUsd: prevBidVol,
    prevBestAskVolumeUsd: prevAskVol,
    meta: emptyMeta(`${spec.shortLabel} Order Book`, 'Order book endpoint unreachable'),
  };
}

export async function fetchAggTradesSnapshot(
  symbol: DeeeprAssetSymbol
): Promise<{ trades: AggTradeSample[]; meta: DataFeedMeta }> {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  if (!spec.capabilities.aggTradesCvd || !spec.binanceSpotSymbol) {
    return {
      trades: [],
      meta: emptyMeta(
        `${spec.shortLabel} Trade Tape`,
        'No public tick-by-tick exchange tape for spot OTC metals/energy'
      ),
    };
  }

  const res = await fetchJsonWithTimeout<
    Array<{ a: number; p: string; q: string; T: number; m: boolean }>
  >(`https://api.binance.com/api/v3/aggTrades?symbol=${spec.binanceSpotSymbol}&limit=400`, 3800);

  if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
    const trades: AggTradeSample[] = res.data.map((t) => {
      const price = parseFloat(t.p);
      const quantity = parseFloat(t.q);
      return {
        id: String(t.a),
        price,
        quantity,
        notionalUsd: price * quantity,
        isBuyerMaker: t.m,
        timestampMs: t.T,
      };
    });
    return {
      trades,
      meta: {
        source: `Binance aggTrades (${spec.binanceSpotSymbol})`,
        status: 'LIVE',
        lastUpdatedMs: Date.now(),
        stale: false,
        staleReason: null,
        proxyNote: null,
        latencyMs: res.latencyMs,
      },
    };
  }

  return {
    trades: [],
    meta: emptyMeta(`${spec.shortLabel} Trade Tape`, 'AggTrades feed unavailable'),
  };
}

export async function fetchDerivativesSnapshot(
  symbol: DeeeprAssetSymbol,
  spotPrice: number | null,
  observedForceOrders: RawDerivativesSnapshot['forceOrders'] = []
): Promise<RawDerivativesSnapshot> {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  if (!spec.capabilities.futuresOiFunding || !spec.binanceFuturesSymbol) {
    return {
      symbol,
      openInterestContracts: null,
      openInterestUsd: null,
      openInterestChangePct24h: null,
      fundingRate: null,
      fundingRateAnnualizedPct: null,
      markPrice: null,
      indexPrice: null,
      perpSpotBasisPct: null,
      longShortAccountRatio: null,
      takerBuySellRatio: null,
      forceOrders: [],
      meta: emptyMeta(
        `${spec.shortLabel} Futures`,
        'No public perpetual futures OI/Funding feed for this asset'
      ),
    };
  }

  const fSym = spec.binanceFuturesSymbol;
  const [oiRes, oiHistRes, premRes, lsRes, takerRes] = await Promise.all([
    fetchJsonWithTimeout<{ openInterest: string }>(
      `https://fapi.binance.com/fapi/v1/openInterest?symbol=${fSym}`,
      3800
    ),
    fetchJsonWithTimeout<Array<{ sumOpenInterestValue: string; timestamp: number }>>(
      `https://fapi.binance.com/futures/data/openInterestHist?symbol=${fSym}&period=1h&limit=25`,
      3800
    ),
    fetchJsonWithTimeout<{
      markPrice: string;
      indexPrice: string;
      lastFundingRate: string;
    }>(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${fSym}`, 3800),
    fetchJsonWithTimeout<Array<{ longShortRatio: string }>>(
      `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${fSym}&period=1h&limit=2`,
      3800
    ),
    fetchJsonWithTimeout<Array<{ buySellRatio: string }>>(
      `https://fapi.binance.com/futures/data/takerlongshortRatio?symbol=${fSym}&period=1h&limit=2`,
      3800
    ),
  ]);

  const markPrice = premRes.ok && premRes.data ? parseFloat(premRes.data.markPrice) : null;
  const indexPrice = premRes.ok && premRes.data ? parseFloat(premRes.data.indexPrice) : null;
  const fundingRate =
    premRes.ok && premRes.data ? parseFloat(premRes.data.lastFundingRate) : null;
  const oiContracts =
    oiRes.ok && oiRes.data ? parseFloat(oiRes.data.openInterest) : null;
  const refPrice = markPrice || spotPrice;
  const oiUsd =
    oiContracts !== null && refPrice !== null ? oiContracts * refPrice : null;

  let oiChangePct24h: number | null = null;
  if (oiHistRes.ok && Array.isArray(oiHistRes.data) && oiHistRes.data.length >= 2) {
    const firstVal = parseFloat(oiHistRes.data[0].sumOpenInterestValue);
    const lastVal = parseFloat(
      oiHistRes.data[oiHistRes.data.length - 1].sumOpenInterestValue
    );
    if (firstVal > 0 && Number.isFinite(lastVal)) {
      oiChangePct24h = Number((((lastVal - firstVal) / firstVal) * 100).toFixed(2));
    }
  }

  const lsRow = lsRes.ok && Array.isArray(lsRes.data) ? lsRes.data[lsRes.data.length - 1] : null;
  const takerRow =
    takerRes.ok && Array.isArray(takerRes.data) ? takerRes.data[takerRes.data.length - 1] : null;

  const basisPct =
    markPrice && spotPrice && spotPrice > 0
      ? Number((((markPrice - spotPrice) / spotPrice) * 100).toFixed(4))
      : null;

  const anyOk = oiRes.ok || premRes.ok;
  return {
    symbol,
    openInterestContracts: oiContracts,
    openInterestUsd: oiUsd,
    openInterestChangePct24h: oiChangePct24h,
    fundingRate,
    fundingRateAnnualizedPct:
      fundingRate !== null ? Number((fundingRate * 3 * 365 * 100).toFixed(2)) : null,
    markPrice,
    indexPrice,
    perpSpotBasisPct: basisPct,
    longShortAccountRatio: lsRow ? parseFloat(lsRow.longShortRatio) : null,
    takerBuySellRatio: takerRow ? parseFloat(takerRow.buySellRatio) : null,
    forceOrders: observedForceOrders,
    meta: anyOk
      ? {
          source: `Binance USD-M Futures (${fSym})`,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: premRes.latencyMs || oiRes.latencyMs,
        }
      : emptyMeta(`Binance USD-M Futures (${fSym})`, 'Derivatives endpoint unreachable'),
  };
}

let cachedMacro: { data: MacroMarketSnapshot; fetchedAtMs: number } | null = null;

export async function fetchMacroMarketSnapshot(
  forceRefresh: boolean = false
): Promise<MacroMarketSnapshot> {
  if (!forceRefresh && cachedMacro && Date.now() - cachedMacro.fetchedAtMs < 60_000) {
    return cachedMacro.data;
  }

  const [dxyRes, us10yRes, cgGlobalRes] = await Promise.all([
    fetchYahooKlines('DX-Y.NYB', '1D'),
    fetchYahooKlines('^TNX', '1D'),
    fetchJsonWithTimeout<{
      data?: {
        total_market_cap?: { usd?: number };
        market_cap_percentage?: { btc?: number; usdt?: number };
        updated_at?: number;
      };
    }>('https://api.coingecko.com/api/v3/global', 4500),
  ]);

  const dxyPrice = dxyRes?.regularPrice ?? null;
  const dxyPrev = dxyRes?.prevClose ?? null;
  const dxyChangePct =
    dxyPrice && dxyPrev && dxyPrev > 0
      ? Number((((dxyPrice - dxyPrev) / dxyPrev) * 100).toFixed(2))
      : null;

  const us10yYield = us10yRes?.regularPrice ?? null;
  const us10yPrev = us10yRes?.prevClose ?? null;
  const us10yChangePct =
    us10yYield && us10yPrev && us10yPrev > 0
      ? Number((((us10yYield - us10yPrev) / us10yPrev) * 100).toFixed(2))
      : null;

  const btcDom = cgGlobalRes.ok ? cgGlobalRes.data?.data?.market_cap_percentage?.btc ?? null : null;
  const usdtDom = cgGlobalRes.ok
    ? cgGlobalRes.data?.data?.market_cap_percentage?.usdt ?? null
    : null;
  const totalMcap = cgGlobalRes.ok
    ? cgGlobalRes.data?.data?.total_market_cap?.usd ?? null
    : null;

  const snapshot: MacroMarketSnapshot = {
    dxyPrice,
    dxyChangePct,
    dxyMeta: dxyRes
      ? dxyRes.meta
      : emptyMeta('Yahoo Finance (DX-Y.NYB)', 'DXY live feed unavailable'),
    us10yYield,
    us10yChangePct,
    us10yMeta: us10yRes
      ? us10yRes.meta
      : emptyMeta('Yahoo Finance (^TNX)', 'US10Y yield feed unavailable'),
    btcDominancePct: btcDom !== null ? Number(btcDom.toFixed(2)) : null,
    usdtDominancePct: usdtDom !== null ? Number(usdtDom.toFixed(2)) : null,
    cryptoTotalMcapUsd: totalMcap,
    cryptoGlobalMeta: cgGlobalRes.ok && btcDom !== null
      ? {
          source: 'CoinGecko /api/v3/global',
          status: 'DELAYED', // CoinGecko global updates every ~1-5m
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: 'Global crypto dominance snapshot (CoinGecko)',
          latencyMs: cgGlobalRes.latencyMs,
        }
      : emptyMeta('CoinGecko /api/v3/global', 'Crypto global dominance rate-limited or offline'),
  };

  cachedMacro = { data: snapshot, fetchedAtMs: Date.now() };
  return snapshot;
}

// ---------- FULL MULTI-TIMEFRAME BUNDLE ORCHESTRATOR ----------

export async function fetchMultiTimeframeBundle(
  symbol: DeeeprAssetSymbol,
  activeTimeframe: DeeeprTimeframe,
  forceRefresh: boolean = false,
  prevOrderBook?: RawOrderBookSnapshot | null,
  observedForceOrders: RawDerivativesSnapshot['forceOrders'] = []
): Promise<MultiTimeframeBundle> {
  // Always load hierarchy 1D, 4H, 1H, 15M + activeTimeframe if it is 30M or 1W
  const tfsToFetch = Array.from(
    new Set<DeeeprTimeframe>(['1D', '4H', '1H', '15M', activeTimeframe])
  );

  const [tfResults, quote, orderBook, aggTrades, macro] = await Promise.all([
    Promise.all(
      tfsToFetch.map((tf) => fetchAssetTimeframeCandles(symbol, tf, forceRefresh))
    ),
    fetchLiveQuoteSnapshot(symbol),
    fetchOrderBookSnapshot(symbol, prevOrderBook),
    fetchAggTradesSnapshot(symbol),
    fetchMacroMarketSnapshot(forceRefresh),
  ]);

  const candlesByTf: Partial<Record<DeeeprTimeframe, TimeframeCandles>> = {};
  for (const r of tfResults) {
    candlesByTf[r.tf] = r;
  }

  // Enrich quote price/24h% from daily candle ONLY if spot quote returned null
  const dailyCandles = candlesByTf['1D']?.candles ?? [];
  const activeCandles = candlesByTf[activeTimeframe]?.candles ?? [];
  const enrichedQuote: LiveQuoteSnapshot = { ...quote };

  if (enrichedQuote.price === null && activeCandles.length > 0) {
    enrichedQuote.price = activeCandles[activeCandles.length - 1].close;
    enrichedQuote.meta = {
      ...candlesByTf[activeTimeframe]!.meta,
      source: `${candlesByTf[activeTimeframe]!.meta.source} (Last Candle Close)`,
    };
  }
  if (enrichedQuote.change24hPct === null && dailyCandles.length >= 2) {
    const prevDailyClose = dailyCandles[dailyCandles.length - 2].close;
    const refClose = enrichedQuote.price ?? dailyCandles[dailyCandles.length - 1].close;
    if (prevDailyClose > 0) {
      enrichedQuote.change24hPct = Number(
        (((refClose - prevDailyClose) / prevDailyClose) * 100).toFixed(2)
      );
    }
  }

  const derivatives = await fetchDerivativesSnapshot(
    symbol,
    enrichedQuote.price,
    observedForceOrders
  );

  const missingData: string[] = [];
  const warnings: string[] = [];

  for (const tf of ['1D', '4H', '1H', '15M'] as DeeeprTimeframe[]) {
    const bucket = candlesByTf[tf];
    if (!bucket || bucket.candles.length < 20) {
      missingData.push(`${symbol} ${tf} OHLC candles`);
    } else if (bucket.meta.stale && bucket.meta.staleReason) {
      warnings.push(`${tf}: ${bucket.meta.staleReason}`);
    }
  }

  if (enrichedQuote.price === null) missingData.push(`${symbol} live quote`);
  if (orderBook.meta.status === 'UNAVAILABLE') {
    missingData.push(`L2 Order Book (${orderBook.meta.staleReason || 'Unavailable'})`);
  }
  if (aggTrades.meta.status === 'UNAVAILABLE') {
    missingData.push(`AggTrades/CVD (${aggTrades.meta.staleReason || 'Unavailable'})`);
  }
  if (derivatives.meta.status === 'UNAVAILABLE') {
    missingData.push(`Derivatives OI/Funding (${derivatives.meta.staleReason || 'Unavailable'})`);
  }
  if (macro.dxyMeta.status === 'UNAVAILABLE') {
    missingData.push('DXY live index');
  }

  const activeMetaStatus = candlesByTf[activeTimeframe]?.meta.status ?? 'UNAVAILABLE';
  let dataHealthOverall: FeedHealthStatus = activeMetaStatus;
  if (enrichedQuote.meta.status === 'LIVE' && activeMetaStatus === 'LIVE') {
    dataHealthOverall = 'LIVE';
  } else if (enrichedQuote.price === null && activeMetaStatus === 'UNAVAILABLE') {
    dataHealthOverall = 'DISCONNECTED';
  }

  return {
    symbol,
    activeTimeframe,
    quote: enrichedQuote,
    candlesByTf,
    orderBook,
    aggTrades,
    derivatives,
    macro,
    dataHealthOverall,
    missingData,
    warnings,
    fetchedAtMs: Date.now(),
  };
}

// ---------- LIVE WEBSOCKET STREAMING SUBSCRIPTION ----------

export interface LiveStreamUpdate {
  symbol: DeeeprAssetSymbol;
  price?: number;
  bid?: number;
  ask?: number;
  change24hPct?: number;
  high24h?: number;
  low24h?: number;
  volume24hUsd?: number;
  candleTick?: { time: number; price: number; volumeDelta: number };
  forceOrder?: { side: 'BUY' | 'SELL'; price: number; notionalUsd: number; timestampMs: number };
  depthBestBidUsd?: number;
  depthBestAskUsd?: number;
  connected: boolean;
}

export function subscribeLiveMarketStream(
  symbol: DeeeprAssetSymbol,
  activeTimeframe: DeeeprTimeframe,
  onUpdate: (update: LiveStreamUpdate) => void
): () => void {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  let disposed = false;
  let spotWs: WebSocket | null = null;
  let forceWs: WebSocket | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const tfSec = getTimeframeSeconds(activeTimeframe);

  if (spec.binanceSpotSymbol) {
    const symLower = spec.binanceSpotSymbol.toLowerCase();
    const interval = mapBinanceInterval(activeTimeframe);
    const streams = `${symLower}@ticker/${symLower}@kline_${interval}/${symLower}@bookTicker`;
    try {
      spotWs = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      spotWs.onopen = () => {
        if (!disposed) onUpdate({ symbol, connected: true });
      };
      spotWs.onmessage = (evt) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse(evt.data);
          const streamName: string = parsed.stream || '';
          const d = parsed.data;
          if (!d) return;

          if (streamName.endsWith('@ticker')) {
            const last = parseFloat(d.c);
            const chg = parseFloat(d.P);
            if (symbol === 'XAUUSD') {
              // For Gold, PAXG WS provides high-frequency directional tick updates;
              // we pass candleTick ONLY if XAU spot quote isn't being polled faster.
              onUpdate({
                symbol,
                price: last,
                change24hPct: Number(chg.toFixed(2)),
                connected: true,
              });
            } else {
              onUpdate({
                symbol,
                price: last,
                change24hPct: Number(chg.toFixed(2)),
                high24h: parseFloat(d.h) || undefined,
                low24h: parseFloat(d.l) || undefined,
                volume24hUsd: parseFloat(d.q) || undefined,
                connected: true,
              });
            }
          } else if (streamName.endsWith('@bookTicker')) {
            const bid = parseFloat(d.b);
            const ask = parseFloat(d.a);
            if (bid > 0 && ask > 0) {
              onUpdate({ symbol, bid, ask, connected: true });
            }
          } else if (streamName.includes('@kline_')) {
            const k = d.k;
            if (k && symbol !== 'XAUUSD') {
              const barTime = Math.floor(Number(k.t) / 1000);
              const closePrice = parseFloat(k.c);
              onUpdate({
                symbol,
                candleTick: {
                  time: Math.floor(barTime / tfSec) * tfSec,
                  price: closePrice,
                  volumeDelta: parseFloat(k.v) || 0,
                },
                connected: true,
              });
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };
      spotWs.onerror = () => {
        if (!disposed) onUpdate({ symbol, connected: false });
      };
    } catch {
      // Fallback polling handles updates
    }
  }

  if (spec.capabilities.forceOrderLiquidationWs && spec.binanceFuturesSymbol) {
    const fLower = spec.binanceFuturesSymbol.toLowerCase();
    try {
      forceWs = new WebSocket(`wss://fstream.binance.com/ws/${fLower}@forceOrder`);
      forceWs.onmessage = (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(evt.data);
          const o = msg?.o;
          if (!o) return;
          const p = parseFloat(o.ap || o.p);
          const q = parseFloat(o.q);
          if (p > 0 && q > 0) {
            onUpdate({
              symbol,
              forceOrder: {
                side: o.S === 'BUY' ? 'BUY' : 'SELL',
                price: p,
                notionalUsd: p * q,
                timestampMs: Number(msg.E) || Date.now(),
              },
              connected: true,
            });
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore
    }
  }

  // Polling loop for Metals/Energy & fallback when WebSocket unavailable
  if (spec.category !== 'CRYPTO' || !spotWs) {
    const pollInterval = spec.category === 'CRYPTO' ? 12_000 : 20_000;
    pollTimer = setInterval(async () => {
      if (disposed) return;
      const q = await fetchLiveQuoteSnapshot(symbol);
      if (!disposed && q.price !== null) {
        onUpdate({
          symbol,
          price: q.price,
          change24hPct: q.change24hPct ?? undefined,
          connected: q.meta.status === 'LIVE' || q.meta.status === 'DELAYED',
        });
      }
    }, pollInterval);
  }

  return () => {
    disposed = true;
    try {
      spotWs?.close();
    } catch {
      // ignore
    }
    try {
      forceWs?.close();
    } catch {
      // ignore
    }
    if (pollTimer) clearInterval(pollTimer);
  };
}
