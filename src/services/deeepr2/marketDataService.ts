import {
  AggTradeSample,
  DataFeedMeta,
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  FeedHealthStatus,
  LiveQuoteSnapshot,
  MacroMarketSnapshot,
  MarketFundamentalsSnapshot,
  MultiTimeframeBundle,
  OhlcCandle,
  OrderBookLevel,
  RawDerivativesSnapshot,
  RawOrderBookSnapshot,
  TimeframeCandles,
} from './types';

export function getTimeframeSeconds(tf: DeeeprTimeframe): number {
  switch (tf) {
    case '5M':
      return 5 * 60;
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
  timeoutMs: number = 2800
): Promise<{ ok: boolean; data: T | null; latencyMs: number; proxyUsed: string | null }> {
  const candidates = [
    {
      label: 'allorigins',
      url: `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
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
    case '5M':
      return '5m';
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
    case '5M':
      return '5m';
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
    case '5M':
      return 5;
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

  if (tf === '5M') gran = 300;
  else if (tf === '15M') gran = 900;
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

async function fetchBybitKlines(
  bybitSym: string,
  tf: DeeeprTimeframe,
  limit: number = 200
): Promise<{ candles: OhlcCandle[]; meta: DataFeedMeta } | null> {
  let interval = '60';
  if (tf === '5M') interval = '5';
  else if (tf === '15M') interval = '15';
  else if (tf === '30M') interval = '30';
  else if (tf === '1H') interval = '60';
  else if (tf === '4H') interval = '240';
  else if (tf === '1D') interval = 'D';
  else if (tf === '1W') interval = 'W';

  const url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${bybitSym}&interval=${interval}&limit=${limit}`;
  const res = await fetchJsonWithTimeout<{
    retCode: number;
    result?: { list?: Array<[string, string, string, string, string, string, string]> };
  }>(url, 3500);

  if (!res.ok || res.data?.retCode !== 0 || !Array.isArray(res.data?.result?.list) || res.data.result.list.length < 15) {
    return null;
  }
  const nowMs = Date.now();
  const tfSec = getTimeframeSeconds(tf);
  const candles: OhlcCandle[] = res.data.result.list
    .slice()
    .reverse()
    .map((r) => {
      const t = Math.floor(Number(r[0]) / 1000);
      return {
        time: t,
        open: parseFloat(r[1]),
        high: parseFloat(r[2]),
        low: parseFloat(r[3]),
        close: parseFloat(r[4]),
        volume: parseFloat(r[5]),
        closed: Math.floor(nowMs / 1000) >= t + tfSec,
      };
    });

  return {
    candles,
    meta: {
      source: `Bybit Linear (${bybitSym})`,
      status: 'LIVE',
      lastUpdatedMs: nowMs,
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

  if (tf === '5M') {
    yInterval = '5m';
    yRange = '5d';
  } else if (tf === '15M') {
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
  }>(targetUrl, 2600);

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
    // 1. Coinbase first (fastest and unblocked across all regions)
    if (spec.coinbaseProductId) {
      const cb = await fetchCoinbaseKlines(spec.coinbaseProductId, tf);
      if (cb && cb.candles.length >= 20) {
        const built = buildTimeframeCandles(symbol, tf, cb.candles, cb.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    // 2. Kraken second
    if (spec.krakenPair) {
      const kr = await fetchKrakenKlines(spec.krakenPair, tf);
      if (kr && kr.candles.length >= 20) {
        const built = buildTimeframeCandles(symbol, tf, kr.candles, kr.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    // 3. Bybit linear klines
    const by = await fetchBybitKlines(spec.symbol, tf);
    if (by && by.candles.length >= 20) {
      const built = buildTimeframeCandles(symbol, tf, by.candles, by.meta);
      tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
      return built;
    }
    // 4. Binance with fast timeout
    if (spec.binanceSpotSymbol) {
      const bin = await fetchBinanceKlines(spec.binanceSpotSymbol, tf);
      if (bin && bin.candles.length >= 20) {
        const built = buildTimeframeCandles(symbol, tf, bin.candles, bin.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
    // 5. OKX
    if (spec.okxInstId) {
      const okx = await fetchOkxKlines(spec.okxInstId, tf);
      if (okx && okx.candles.length >= 20) {
        const built = buildTimeframeCandles(symbol, tf, okx.candles, okx.meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
  } else {
    // Metals & Energy: Try Kraken PAXG first for Gold, then Yahoo, then Binance PAXG
    if (spec.krakenPair) {
      const kr = await fetchKrakenKlines(spec.krakenPair, tf);
      if (kr && kr.candles.length >= 20) {
        const meta: DataFeedMeta = {
          ...kr.meta,
          source: `${kr.meta.source}${symbol === 'XAUUSD' ? ' [PAXG Proxy]' : ''}`,
          proxyNote:
            symbol === 'XAUUSD'
              ? 'Kraken PAXG/USD tokenized gold proxy used for real-time OHLC history'
              : kr.meta.proxyNote,
        };
        const built = buildTimeframeCandles(symbol, tf, kr.candles, meta);
        tfCache.set(cacheKey, { data: built, fetchedAtMs: Date.now() });
        return built;
      }
    }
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
    if (symbol === 'XAUUSD' && spec.binanceSpotSymbol) {
      const bin = await fetchBinanceKlines(spec.binanceSpotSymbol, tf);
      if (bin && bin.candles.length >= 20) {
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
    // 1. Coinbase Ticker first (reliable, sub-300ms latency, zero geo-blocking)
    if (spec.coinbaseProductId) {
      const cb = await fetchJsonWithTimeout<{
        price?: string;
        best_bid?: string;
        best_ask?: string;
        volume_24h?: string;
        time?: string;
      }>(`https://api.exchange.coinbase.com/products/${spec.coinbaseProductId}/ticker`, 3000);

      if (cb.ok && cb.data?.price && parseFloat(cb.data.price) > 0) {
        const price = parseFloat(cb.data.price);
        const bid = parseFloat(cb.data.best_bid || '0') || null;
        const ask = parseFloat(cb.data.best_ask || '0') || null;
        const vol = parseFloat(cb.data.volume_24h || '0') || null;
        const spreadPct =
          bid && ask && price > 0 ? Number((((ask - bid) / price) * 100).toFixed(4)) : null;

        return {
          symbol,
          price,
          bid,
          ask,
          spreadPct,
          change24hPct: null, // enriched from daily bar
          high24h: null,
          low24h: null,
          volume24hUsd: vol ? vol * price : null,
          meta: {
            source: `Coinbase Exchange (${spec.coinbaseProductId})`,
            status: 'LIVE',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: null,
            proxyNote: null,
            latencyMs: cb.latencyMs,
          },
        };
      }
    }

    // 2. Kraken Ticker second
    if (spec.krakenPair) {
      const kr = await fetchJsonWithTimeout<{
        result?: Record<string, { c?: [string, string]; b?: [string, string, string]; a?: [string, string, string]; p?: [string, string]; v?: [string, string] }>;
      }>(`https://api.kraken.com/0/public/Ticker?pair=${spec.krakenPair}`, 3000);
      const key = kr.data?.result ? Object.keys(kr.data.result)[0] : null;
      const t = key ? kr.data?.result?.[key] : null;
      if (kr.ok && t?.c?.[0] && parseFloat(t.c[0]) > 0) {
        const price = parseFloat(t.c[0]);
        const bid = parseFloat(t.b?.[0] || '0') || null;
        const ask = parseFloat(t.a?.[0] || '0') || null;
        const spreadPct =
          bid && ask && price > 0 ? Number((((ask - bid) / price) * 100).toFixed(4)) : null;

        return {
          symbol,
          price,
          bid,
          ask,
          spreadPct,
          change24hPct: null,
          high24h: null,
          low24h: null,
          volume24hUsd: null,
          meta: {
            source: `Kraken Spot Ticker (${spec.krakenPair})`,
            status: 'LIVE',
            lastUpdatedMs: nowMs,
            stale: false,
            staleReason: null,
            proxyNote: null,
            latencyMs: kr.latencyMs,
          },
        };
      }
    }

    // 3. Binance Ticker
    if (spec.binanceSpotSymbol) {
      const bin = await fetchJsonWithTimeout<{
        lastPrice: string;
        bidPrice: string;
        askPrice: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        quoteVolume: string;
      }>(`https://api.binance.com/api/v3/ticker/24hr?symbol=${spec.binanceSpotSymbol}`, 2500);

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
          const prevCandleClose =
            yh.candles.length >= 2 ? yh.candles[yh.candles.length - 2].close : yh.prevClose;
          const chg =
            prevCandleClose && prevCandleClose > 0
              ? Number((((yh.regularPrice - prevCandleClose) / prevCandleClose) * 100).toFixed(2))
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

  // Fallback to Coinbase L2 Book
  if (spec.coinbaseProductId) {
    const cb = await fetchJsonWithTimeout<{
      bids?: Array<[string, string, number]>;
      asks?: Array<[string, string, number]>;
    }>(`https://api.exchange.coinbase.com/products/${spec.coinbaseProductId}/book?level=2`, 3500);

    if (cb.ok && cb.data && Array.isArray(cb.data.bids) && Array.isArray(cb.data.asks)) {
      const bids: OrderBookLevel[] = cb.data.bids.slice(0, 50).map(([p, q]) => {
        const price = parseFloat(p);
        const quantity = parseFloat(q);
        return { price, quantity, notionalUsd: price * quantity };
      });
      const asks: OrderBookLevel[] = cb.data.asks.slice(0, 50).map(([p, q]) => {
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
          source: `Coinbase L2 Depth (${spec.coinbaseProductId})`,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: cb.latencyMs,
        },
      };
    }
  }

  // Fallback to Kraken Depth
  if (spec.krakenPair) {
    const kr = await fetchJsonWithTimeout<{
      result?: Record<string, { bids?: Array<[string, string, number]>; asks?: Array<[string, string, number]> }>;
    }>(`https://api.kraken.com/0/public/Depth?pair=${spec.krakenPair}&count=50`, 3500);
    const key = kr.data?.result ? Object.keys(kr.data.result)[0] : null;
    const book = key ? kr.data?.result?.[key] : null;
    if (kr.ok && book && Array.isArray(book.bids) && Array.isArray(book.asks)) {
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
          source: `Kraken L2 Depth (${spec.krakenPair})`,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: kr.latencyMs,
        },
      };
    }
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

  // Fallback to Coinbase Trades
  if (spec.coinbaseProductId) {
    const cb = await fetchJsonWithTimeout<
      Array<{ trade_id: number; price: string; size: string; time: string; side: string }>
    >(`https://api.exchange.coinbase.com/products/${spec.coinbaseProductId}/trades?limit=100`, 3500);

    if (cb.ok && Array.isArray(cb.data) && cb.data.length > 0) {
      const trades: AggTradeSample[] = cb.data.map((t) => {
        const price = parseFloat(t.price);
        const quantity = parseFloat(t.size);
        return {
          id: String(t.trade_id),
          price,
          quantity,
          notionalUsd: price * quantity,
          isBuyerMaker: t.side === 'sell',
          timestampMs: new Date(t.time).getTime(),
        };
      });
      return {
        trades,
        meta: {
          source: `Coinbase Trades (${spec.coinbaseProductId})`,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: cb.latencyMs,
        },
      };
    }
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

  let markPrice = premRes.ok && premRes.data ? parseFloat(premRes.data.markPrice) : null;
  let indexPrice = premRes.ok && premRes.data ? parseFloat(premRes.data.indexPrice) : null;
  let fundingRate =
    premRes.ok && premRes.data ? parseFloat(premRes.data.lastFundingRate) : null;
  const oiContracts =
    oiRes.ok && oiRes.data ? parseFloat(oiRes.data.openInterest) : null;
  const refPrice = markPrice || spotPrice;
  let oiUsd =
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

  let anyOk = oiRes.ok || premRes.ok;
  let sourceLabel = `Binance USD-M Futures (${fSym})`;

  // Bybit Linear Futures Fallback when Binance Futures endpoints are blocked/unavailable
  if (!anyOk) {
    const byRes = await fetchJsonWithTimeout<{
      retCode: number;
      result?: {
        list?: Array<{
          markPrice?: string;
          indexPrice?: string;
          openInterestValue?: string;
          fundingRate?: string;
        }>;
      };
    }>(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${fSym}`, 3200);
    const item = byRes.ok && byRes.data?.retCode === 0 ? byRes.data.result?.list?.[0] : null;
    if (item) {
      markPrice = item.markPrice ? parseFloat(item.markPrice) : markPrice;
      indexPrice = item.indexPrice ? parseFloat(item.indexPrice) : indexPrice;
      oiUsd = item.openInterestValue ? parseFloat(item.openInterestValue) : oiUsd;
      fundingRate = item.fundingRate ? parseFloat(item.fundingRate) : fundingRate;
      anyOk = true;
      sourceLabel = `Bybit Linear Perps (${fSym})`;
    }
  }

  const basisPct =
    markPrice && spotPrice && spotPrice > 0
      ? Number((((markPrice - spotPrice) / spotPrice) * 100).toFixed(4))
      : null;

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
          source: sourceLabel,
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: premRes.latencyMs || oiRes.latencyMs || 150,
        }
      : emptyMeta(`Binance USD-M Futures (${fSym})`, 'Derivatives endpoint unreachable'),
  };
}

// ---------- MACRO MARKET SNAPSHOT (DXY, 10Y Yields, FX, BTC.D, USDT.D, FEAR & GREED) ----------

function computeIceDxyFromUsdRates(r: Record<string, number>): number | null {
  const eurUsd = r.EUR ? 1 / r.EUR : null;
  const usdJpy = r.JPY ?? null;
  const gbpUsd = r.GBP ? 1 / r.GBP : null;
  const usdCad = r.CAD ?? null;
  const usdSek = r.SEK ?? null;
  const usdChf = r.CHF ?? null;
  if (!eurUsd || !usdJpy || !gbpUsd || !usdCad || !usdSek || !usdChf) return null;
  const dxy =
    50.14348112 *
    Math.pow(eurUsd, -0.576) *
    Math.pow(usdJpy, 0.136) *
    Math.pow(gbpUsd, -0.119) *
    Math.pow(usdCad, 0.091) *
    Math.pow(usdSek, 0.042) *
    Math.pow(usdChf, 0.036);
  return Number.isFinite(dxy) ? Number(dxy.toFixed(2)) : null;
}

async function fetchFrankfurterDxySeries(): Promise<{
  dxy: number;
  changePct: number | null;
  change5dPct: number | null;
  ma10: number | null;
  eurUsd: number | null;
  eurUsdChangePct: number | null;
  usdJpy: number | null;
  usdJpyChangePct: number | null;
  usdInr: number | null;
  meta: DataFeedMeta;
} | null> {
  const dEnd = new Date().toISOString().slice(0, 10);
  const dStart = new Date(Date.now() - 21 * 86400 * 1000).toISOString().slice(0, 10);
  const res = await fetchJsonWithTimeout<{
    start_date?: string;
    end_date?: string;
    rates?: Record<string, Record<string, number>>;
  }>(
    `https://api.frankfurter.app/${dStart}..${dEnd}?from=USD&to=EUR,JPY,GBP,CAD,SEK,CHF,INR`,
    3800
  );

  if (res.ok && res.data?.rates) {
    const dates = Object.keys(res.data.rates).sort();
    const dxySeries: Array<{
      date: string;
      dxy: number;
      eurUsd: number;
      usdJpy: number;
      usdInr: number | null;
    }> = [];

    for (const dt of dates) {
      const r = res.data.rates[dt];
      const val = computeIceDxyFromUsdRates(r);
      if (val !== null && r.EUR && r.JPY) {
        dxySeries.push({
          date: dt,
          dxy: val,
          eurUsd: Number((1 / r.EUR).toFixed(4)),
          usdJpy: Number(r.JPY.toFixed(2)),
          usdInr: r.INR ? Number(r.INR.toFixed(2)) : null,
        });
      }
    }

    if (dxySeries.length > 0) {
      const last = dxySeries[dxySeries.length - 1];
      const prev = dxySeries.length >= 2 ? dxySeries[dxySeries.length - 2] : null;
      const d5 = dxySeries.length >= 6 ? dxySeries[dxySeries.length - 6] : dxySeries[0];
      const maSlice = dxySeries.slice(-10);
      const ma10 = Number(
        (maSlice.reduce((s, x) => s + x.dxy, 0) / maSlice.length).toFixed(2)
      );

      const changePct =
        prev && prev.dxy > 0
          ? Number((((last.dxy - prev.dxy) / prev.dxy) * 100).toFixed(2))
          : null;
      const change5dPct =
        d5 && d5.dxy > 0
          ? Number((((last.dxy - d5.dxy) / d5.dxy) * 100).toFixed(2))
          : null;
      const eurUsdChangePct =
        prev && prev.eurUsd > 0
          ? Number((((last.eurUsd - prev.eurUsd) / prev.eurUsd) * 100).toFixed(2))
          : null;
      const usdJpyChangePct =
        prev && prev.usdJpy > 0
          ? Number((((last.usdJpy - prev.usdJpy) / prev.usdJpy) * 100).toFixed(2))
          : null;

      return {
        dxy: last.dxy,
        changePct,
        change5dPct,
        ma10,
        eurUsd: last.eurUsd,
        eurUsdChangePct,
        usdJpy: last.usdJpy,
        usdJpyChangePct,
        usdInr: last.usdInr,
        meta: {
          source: 'Frankfurter Official ECB FX Basket (ICE Formula)',
          status: 'LIVE',
          lastUpdatedMs: Date.now(),
          stale: false,
          staleReason: null,
          proxyNote: `DXY & Global FX computed through ${last.date} (vs 10D MA ${ma10})`,
          latencyMs: res.latencyMs,
        },
      };
    }
  }

  // Single-day fallback
  const latestRes = await fetchJsonWithTimeout<{
    date: string;
    rates: Record<string, number>;
  }>('https://api.frankfurter.app/latest?from=USD&to=EUR,JPY,GBP,CAD,SEK,CHF,INR', 3200);
  if (!latestRes.ok || !latestRes.data?.rates) return null;
  const r = latestRes.data.rates;
  const dxy = computeIceDxyFromUsdRates(r);
  if (dxy === null) return null;
  return {
    dxy,
    changePct: null,
    change5dPct: null,
    ma10: null,
    eurUsd: r.EUR ? Number((1 / r.EUR).toFixed(4)) : null,
    eurUsdChangePct: null,
    usdJpy: r.JPY ? Number(r.JPY.toFixed(2)) : null,
    usdJpyChangePct: null,
    usdInr: r.INR ? Number(r.INR.toFixed(2)) : null,
    meta: {
      source: 'Frankfurter Official FX Basket (ICE Formula)',
      status: 'LIVE',
      lastUpdatedMs: Date.now(),
      stale: false,
      staleReason: null,
      proxyNote: `Computed from EUR, JPY, GBP, CAD, SEK, CHF (${latestRes.data.date})`,
      latencyMs: latestRes.latencyMs,
    },
  };
}

async function fetchCryptoDominancePaprika(): Promise<{
  btcDom: number | null;
  usdtDom: number | null;
  usdtDomChange24hPct: number | null;
  totalMcap: number | null;
  mcapChange24hPct: number | null;
  meta: DataFeedMeta;
} | null> {
  const [globalRes, usdtRes] = await Promise.all([
    fetchJsonWithTimeout<{
      market_cap_usd?: number;
      market_cap_change_24h?: number;
      bitcoin_percentage_of_market_cap?: number;
    }>('https://api.coinpaprika.com/v1/global', 3500),
    fetchJsonWithTimeout<{
      quotes?: {
        USD?: {
          market_cap?: number;
          market_cap_change_24h?: number;
          percent_change_24h?: number;
        };
      };
    }>('https://api.coinpaprika.com/v1/tickers/usdt-tether', 3500),
  ]);

  const totalMcap = globalRes.ok ? globalRes.data?.market_cap_usd ?? null : null;
  const mcapChange24hPct =
    globalRes.ok && typeof globalRes.data?.market_cap_change_24h === 'number'
      ? Number(globalRes.data.market_cap_change_24h.toFixed(2))
      : null;
  const btcDom = globalRes.ok
    ? globalRes.data?.bitcoin_percentage_of_market_cap ?? null
    : null;
  const usdtMcap = usdtRes.ok ? usdtRes.data?.quotes?.USD?.market_cap ?? null : null;
  const usdtMcapChg =
    usdtRes.ok && typeof usdtRes.data?.quotes?.USD?.market_cap_change_24h === 'number'
      ? usdtRes.data.quotes.USD.market_cap_change_24h
      : null;

  let usdtDom: number | null = null;
  if (totalMcap && usdtMcap && totalMcap > 0) {
    usdtDom = Number(((usdtMcap / totalMcap) * 100).toFixed(2));
  }

  let usdtDomChange24hPct: number | null = null;
  if (mcapChange24hPct !== null) {
    const usdtChg = usdtMcapChg ?? 0;
    // Exact relative dominance shift: (1 + usdtChg)/(1 + totalChg) - 1
    const ratioChange = ((1 + usdtChg / 100) / Math.max(0.1, 1 + mcapChange24hPct / 100) - 1) * 100;
    usdtDomChange24hPct = Number(ratioChange.toFixed(2));
  }

  if (btcDom !== null) {
    return {
      btcDom: Number(btcDom.toFixed(2)),
      usdtDom,
      usdtDomChange24hPct,
      totalMcap,
      mcapChange24hPct,
      meta: {
        source: 'CoinPaprika Public Global & USDT Feed',
        status: 'LIVE',
        lastUpdatedMs: Date.now(),
        stale: false,
        staleReason: null,
        proxyNote: 'Live global market cap & Tether dominance flow',
        latencyMs: globalRes.latencyMs,
      },
    };
  }
  return null;
}

let cachedMacro: { data: MacroMarketSnapshot; fetchedAtMs: number } | null = null;

export async function fetchMacroMarketSnapshot(
  forceRefresh: boolean = false
): Promise<MacroMarketSnapshot> {
  if (!forceRefresh && cachedMacro && Date.now() - cachedMacro.fetchedAtMs < 60_000) {
    return cachedMacro.data;
  }

  const [
    frankDxy,
    cgPaprika,
    fngRes,
    treasuryRes,
    goldSpotRes,
    silverSpotRes,
    cgGlobalRes,
    us10yRes,
    sp500Res,
  ] = await Promise.all([
    fetchFrankfurterDxySeries(),
    fetchCryptoDominancePaprika(),
    fetchJsonWithTimeout<{
      data?: Array<{ value?: string; value_classification?: string }>;
    }>('https://api.alternative.me/fng/?limit=2', 2800),
    fetchJsonWithTimeout<{
      data?: Array<{ security_desc?: string; avg_interest_rate_amt?: string }>;
    }>(
      'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=8',
      3000
    ),
    fetchJsonWithTimeout<{ price?: number }>('https://api.gold-api.com/price/XAU', 2500),
    fetchJsonWithTimeout<{ price?: number }>('https://api.gold-api.com/price/XAG', 2500),
    fetchJsonWithTimeout<{
      data?: {
        total_market_cap?: { usd?: number };
        market_cap_change_percentage_24h_usd?: number;
        market_cap_percentage?: { btc?: number; usdt?: number };
      };
    }>('https://api.coingecko.com/api/v3/global', 2800),
    fetchYahooKlines('^TNX', '1D'),
    fetchYahooKlines('^GSPC', '1D'),
  ]);

  // DXY Resolution: Frankfurter official FX basket time series (primary, fast, CORS-free)
  let dxyPrice: number | null = null;
  let dxyChangePct: number | null = null;
  let dxy5dChangePct: number | null = null;
  let dxyMa10: number | null = null;
  let dxyMeta: DataFeedMeta;

  if (frankDxy) {
    dxyPrice = frankDxy.dxy;
    dxyChangePct = frankDxy.changePct;
    dxy5dChangePct = frankDxy.change5dPct;
    dxyMa10 = frankDxy.ma10;
    dxyMeta = frankDxy.meta;
  } else {
    dxyMeta = emptyMeta('ICE US Dollar Index', 'DXY live feed unavailable');
  }

  let usTreasuryAvgRatePct: number | null = null;
  if (treasuryRes.ok && Array.isArray(treasuryRes.data?.data)) {
    const notesRow =
      treasuryRes.data.data.find((r) =>
        (r.security_desc ?? '').toLowerCase().includes('treasury notes')
      ) ??
      treasuryRes.data.data.find((r) =>
        (r.security_desc ?? '').toLowerCase().includes('treasury bonds')
      );
    if (notesRow?.avg_interest_rate_amt) {
      const parsed = parseFloat(notesRow.avg_interest_rate_amt);
      if (Number.isFinite(parsed)) usTreasuryAvgRatePct = Number(parsed.toFixed(2));
    }
  }

  const us10yYield = us10yRes?.regularPrice ?? null;
  const us10yPrev =
    us10yRes && us10yRes.candles.length >= 2
      ? us10yRes.candles[us10yRes.candles.length - 2].close
      : null;
  const us10yChangePct =
    us10yYield && us10yPrev && us10yPrev > 0
      ? Number((((us10yYield - us10yPrev) / us10yPrev) * 100).toFixed(2))
      : null;

  const sp500Price = sp500Res?.regularPrice ?? null;
  const sp500Prev =
    sp500Res && sp500Res.candles.length >= 2
      ? sp500Res.candles[sp500Res.candles.length - 2].close
      : null;
  const sp500ChangePct =
    sp500Price && sp500Prev && sp500Prev > 0
      ? Number((((sp500Price - sp500Prev) / sp500Prev) * 100).toFixed(2))
      : null;

  // Fear & Greed Index
  const fngItems = fngRes.ok && Array.isArray(fngRes.data?.data) ? fngRes.data.data : [];
  const fearGreedIndex = fngItems[0]?.value ? parseInt(fngItems[0].value, 10) : null;
  const fearGreedLabel = fngItems[0]?.value_classification ?? null;
  const fearGreedPrev = fngItems[1]?.value ? parseInt(fngItems[1].value, 10) : null;

  // Gold/Silver ratio
  const xauPx = goldSpotRes.ok && goldSpotRes.data?.price ? goldSpotRes.data.price : null;
  const xagPx = silverSpotRes.ok && silverSpotRes.data?.price ? silverSpotRes.data.price : null;
  const goldSilverRatio =
    xauPx && xagPx && xagPx > 0 ? Number((xauPx / xagPx).toFixed(2)) : null;

  // Dominance Resolution: CoinPaprika (first) or CoinGecko (second)
  let btcDom: number | null = null;
  let usdtDom: number | null = null;
  let usdtDomChange24hPct: number | null = null;
  let totalMcap: number | null = null;
  let cryptoMcapChange24hPct: number | null = null;
  let cryptoMeta: DataFeedMeta;

  if (cgPaprika) {
    btcDom = cgPaprika.btcDom;
    usdtDom = cgPaprika.usdtDom;
    usdtDomChange24hPct = cgPaprika.usdtDomChange24hPct;
    totalMcap = cgPaprika.totalMcap;
    cryptoMcapChange24hPct = cgPaprika.mcapChange24hPct;
    cryptoMeta = cgPaprika.meta;
  } else if (cgGlobalRes.ok && cgGlobalRes.data?.data) {
    btcDom = cgGlobalRes.data.data.market_cap_percentage?.btc ?? null;
    usdtDom = cgGlobalRes.data.data.market_cap_percentage?.usdt ?? null;
    totalMcap = cgGlobalRes.data.data.total_market_cap?.usd ?? null;
    cryptoMcapChange24hPct =
      typeof cgGlobalRes.data.data.market_cap_change_percentage_24h_usd === 'number'
        ? Number(cgGlobalRes.data.data.market_cap_change_percentage_24h_usd.toFixed(2))
        : null;
    // Do NOT synthesize usdtDomChange24hPct from CoinGecko aggregate MCap change
    usdtDomChange24hPct = null;
    cryptoMeta = {
      source: 'CoinGecko /api/v3/global',
      status: 'DELAYED',
      lastUpdatedMs: Date.now(),
      stale: false,
      staleReason: null,
      proxyNote: 'Global crypto dominance snapshot (CoinGecko)',
      latencyMs: cgGlobalRes.latencyMs,
    };
  } else {
    cryptoMeta = emptyMeta('Global Crypto Cap', 'Crypto global dominance offline');
  }

  const snapshot: MacroMarketSnapshot = {
    dxyPrice,
    dxyChangePct,
    dxy5dChangePct,
    dxyMa10,
    dxyMeta,
    us10yYield,
    us10yChangePct,
    us10yMeta: us10yRes
      ? us10yRes.meta
      : emptyMeta(
          usTreasuryAvgRatePct !== null
            ? 'US Treasury Fiscal Data'
            : 'Yahoo Finance (^TNX)',
          usTreasuryAvgRatePct !== null
            ? `Treasury Avg Note Rate ${usTreasuryAvgRatePct}% (10Y live quote deferred)`
            : 'US10Y yield feed unavailable'
        ),
    btcDominancePct: btcDom !== null ? Number(btcDom.toFixed(2)) : null,
    usdtDominancePct: usdtDom !== null ? Number(usdtDom.toFixed(2)) : null,
    usdtDomChange24hPct,
    cryptoTotalMcapUsd: totalMcap,
    cryptoMcapChange24hPct,
    cryptoGlobalMeta: cryptoMeta,
    fearGreedIndex: Number.isFinite(fearGreedIndex) ? fearGreedIndex : null,
    fearGreedLabel,
    fearGreedPrev: Number.isFinite(fearGreedPrev) ? fearGreedPrev : null,
    eurUsd: frankDxy?.eurUsd ?? null,
    eurUsdChangePct: frankDxy?.eurUsdChangePct ?? null,
    usdJpy: frankDxy?.usdJpy ?? null,
    usdJpyChangePct: frankDxy?.usdJpyChangePct ?? null,
    usdInr: frankDxy?.usdInr ?? null,
    sp500Price,
    sp500ChangePct,
    goldSilverRatio,
    usTreasuryAvgRatePct,
  };

  cachedMacro = { data: snapshot, fetchedAtMs: Date.now() };
  return snapshot;
}

// ---------- FUNDAMENTALS FETCHER (LIVE ON-CHAIN / SUPPLY / MACRO VALUATION) ----------

const COINPAPRIKA_IDS: Partial<Record<DeeeprAssetSymbol, string>> = {
  BTCUSDT: 'btc-bitcoin',
  ETHUSDT: 'eth-ethereum',
  SOLUSDT: 'sol-solana',
  BNBUSDT: 'bnb-binance-coin',
  XRPUSDT: 'xrp-xrp',
};

const fundamentalsCache = new Map<string, { data: MarketFundamentalsSnapshot; ts: number }>();

export async function fetchAssetFundamentalsSnapshot(
  symbol: DeeeprAssetSymbol,
  dailyCandles: OhlcCandle[],
  quotePrice: number | null,
  macro: MacroMarketSnapshot,
  forceRefresh: boolean = false
): Promise<MarketFundamentalsSnapshot> {
  const cached = fundamentalsCache.get(symbol);
  if (!forceRefresh && cached && Date.now() - cached.ts < 90_000) {
    return cached.data;
  }

  const spec = DEEEPR_ASSET_SPECS[symbol];
  const cpId = COINPAPRIKA_IDS[symbol];

  if (spec.category === 'CRYPTO' && cpId) {
    const [tickerRes, mempoolFeesRes, mempoolDiffRes] = await Promise.all([
      fetchJsonWithTimeout<{
        total_supply?: number;
        max_supply?: number;
        beta_value?: number;
        quotes?: {
          USD?: {
            volume_24h?: number;
            market_cap?: number;
            market_cap_change_24h?: number;
            percent_change_7d?: number;
            percent_change_30d?: number;
            ath_price?: number;
            percent_from_price_ath?: number;
          };
        };
      }>(`https://api.coinpaprika.com/v1/tickers/${cpId}`, 3200),
      symbol === 'BTCUSDT'
        ? fetchJsonWithTimeout<{ fastestFee?: number; hourFee?: number }>(
            'https://mempool.space/api/v1/fees/recommended',
            2500
          )
        : Promise.resolve({ ok: false, data: null, latencyMs: 0, error: null }),
      symbol === 'BTCUSDT'
        ? fetchJsonWithTimeout<{ difficultyChange?: number }>(
            'https://mempool.space/api/v1/difficulty-adjustment',
            2500
          )
        : Promise.resolve({ ok: false, data: null, latencyMs: 0, error: null }),
    ]);

    const qUsd = tickerRes.ok ? tickerRes.data?.quotes?.USD : null;
    const marketCapUsd = qUsd?.market_cap ?? null;
    const volume24hUsd = qUsd?.volume_24h ?? null;
    const volumeToMcapPct =
      marketCapUsd && volume24hUsd && marketCapUsd > 0
        ? Number(((volume24hUsd / marketCapUsd) * 100).toFixed(2))
        : null;
    const circulatingSupply = tickerRes.ok ? tickerRes.data?.total_supply ?? null : null;
    const maxSupply =
      tickerRes.ok && tickerRes.data?.max_supply && tickerRes.data.max_supply > 0
        ? tickerRes.data.max_supply
        : null;
    const supplyIssuedPct =
      circulatingSupply && maxSupply
        ? Number(((circulatingSupply / maxSupply) * 100).toFixed(1))
        : null;
    const athPrice = qUsd?.ath_price ?? null;
    const pctFromAth = qUsd?.percent_from_price_ath ?? null;
    const change7dPct = qUsd?.percent_change_7d ?? null;
    const change30dPct = qUsd?.percent_change_30d ?? null;
    const betaValue =
      tickerRes.ok && typeof tickerRes.data?.beta_value === 'number'
        ? Number(tickerRes.data.beta_value.toFixed(2))
        : null;
    const marketCapChange24hPct =
      typeof qUsd?.market_cap_change_24h === 'number'
        ? Number(qUsd.market_cap_change_24h.toFixed(2))
        : null;

    const btcMempoolFeeSatVb =
      mempoolFeesRes.ok && typeof mempoolFeesRes.data?.fastestFee === 'number'
        ? mempoolFeesRes.data.fastestFee
        : null;
    const btcDifficultyRetargetPct =
      mempoolDiffRes.ok && typeof mempoolDiffRes.data?.difficultyChange === 'number'
        ? Number(mempoolDiffRes.data.difficultyChange.toFixed(2))
        : null;

    let fundamentalBias: MarketFundamentalsSnapshot['fundamentalBias'] = 'NEUTRAL';
    if (
      (marketCapChange24hPct !== null && marketCapChange24hPct >= 1.0 && (volumeToMcapPct ?? 0) >= 2.0) ||
      (typeof macro.usdtDomChange24hPct === 'number' && macro.usdtDomChange24hPct <= -0.5)
    ) {
      fundamentalBias = 'BULLISH';
    } else if (
      marketCapChange24hPct !== null &&
      marketCapChange24hPct <= -1.5 &&
      (change7dPct ?? 0) < -3
    ) {
      fundamentalBias = 'BEARISH';
    }

    const fngTxt =
      macro.fearGreedIndex !== null && macro.fearGreedIndex !== undefined
        ? `Fear&Greed ${macro.fearGreedIndex} (${macro.fearGreedLabel})`
        : 'Sentiment live loading';
    const athTxt =
      athPrice && pctFromAth !== null
        ? `ATH $${athPrice.toLocaleString()} se ${pctFromAth.toFixed(1)}% neeche`
        : '';
    const btcChainTxt =
      symbol === 'BTCUSDT' && btcMempoolFeeSatVb !== null
        ? ` • Mempool ${btcMempoolFeeSatVb} sat/vB, Difficulty adj ${btcDifficultyRetargetPct ?? '—'}%`
        : '';

    const hinglishSummary = marketCapUsd
      ? `${spec.shortLabel} MCap $${(marketCapUsd / 1e9).toFixed(1)}B (${(marketCapChange24hPct ?? 0) >= 0 ? '+' : ''}${marketCapChange24hPct ?? 0}% 24h), Vol/MCap ${volumeToMcapPct ?? '—'}%, 7D ${change7dPct !== null ? `${change7dPct.toFixed(1)}%` : '—'}. ${athTxt}. ${fngTxt}${btcChainTxt}.`
      : 'Fundamental feed unavailable right now.';

    const out: MarketFundamentalsSnapshot = {
      symbol,
      status: tickerRes.ok ? 'LIVE' : 'UNAVAILABLE',
      source:
        symbol === 'BTCUSDT'
          ? 'CoinPaprika Tickers + Mempool.space On-Chain'
          : 'CoinPaprika Fundamental Telemetry',
      fetchedAtMs: tickerRes.ok ? Date.now() : null,
      marketCapUsd,
      marketCapChange24hPct,
      volume24hUsd,
      volumeToMcapPct,
      circulatingSupply,
      maxSupply,
      supplyIssuedPct,
      athPrice,
      pctFromAth,
      change7dPct,
      change30dPct,
      betaValue,
      btcMempoolFeeSatVb,
      btcDifficultyRetargetPct,
      goldSilverRatio: macro.goldSilverRatio ?? null,
      realizedVol30dPct: null,
      high30d: null,
      low30d: null,
      pctFrom30dHigh: null,
      mcxParityInrNote: null,
      fundamentalBias,
      hinglishSummary,
    };
    fundamentalsCache.set(symbol, { data: out, ts: Date.now() });
    return out;
  }

  // Metals & Energy Fundamentals derived from Live Daily OHLC + Gold-API + FX USD/INR + Treasury
  const last30 = dailyCandles.slice(-30);
  const high30d = last30.length > 0 ? Math.max(...last30.map((c) => c.high)) : null;
  const low30d = last30.length > 0 ? Math.min(...last30.map((c) => c.low)) : null;
  const pctFrom30dHigh =
    quotePrice && high30d && high30d > 0
      ? Number((((quotePrice - high30d) / high30d) * 100).toFixed(2))
      : null;

  let realizedVol30dPct: number | null = null;
  if (last30.length >= 10) {
    const rets: number[] = [];
    for (let i = 1; i < last30.length; i++) {
      if (last30[i - 1].close > 0) {
        rets.push((last30[i].close - last30[i - 1].close) / last30[i - 1].close);
      }
    }
    if (rets.length > 2) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / rets.length;
      realizedVol30dPct = Number((Math.sqrt(variance * 252) * 100).toFixed(1));
    }
  }

  const mcxParityInrNote =
    symbol === 'XAUUSD' && quotePrice && macro.usdInr
      ? `Spot MCX Base Eq: ₹${Math.round((quotePrice / 31.1035) * macro.usdInr * 10).toLocaleString()}/10g (USD/INR ${macro.usdInr}, excl. custom duty/MCX prem)`
      : null;

  let fundamentalBias: MarketFundamentalsSnapshot['fundamentalBias'] = 'NEUTRAL';
  if ((macro.dxyChangePct ?? 0) <= -0.2) fundamentalBias = 'BULLISH';
  else if ((macro.dxyChangePct ?? 0) >= 0.3) fundamentalBias = 'BEARISH';

  const ratioNote =
    macro.goldSilverRatio !== null ? `Gold/Silver Ratio ${macro.goldSilverRatio}x` : 'Spot Fundamentals';
  const dxyNote =
    macro.dxyPrice !== null
      ? `DXY ${macro.dxyPrice.toFixed(2)} (${macro.dxyChangePct !== null ? `${macro.dxyChangePct >= 0 ? '+' : ''}${macro.dxyChangePct}%` : 'flat'})`
      : '';
  const hinglishSummary = `${spec.shortLabel} 30D Range [${low30d?.toFixed(2) ?? '—'} – ${high30d?.toFixed(2) ?? '—'}] (${pctFrom30dHigh !== null ? `${pctFrom30dHigh}%` : '—'} from 30D High), 30D Vol ${realizedVol30dPct ?? '—'}%. ${ratioNote}${dxyNote ? ` • ${dxyNote}` : ''}${mcxParityInrNote ? ` • ${mcxParityInrNote}` : ''}.`;

  const out: MarketFundamentalsSnapshot = {
    symbol,
    status: last30.length > 0 || macro.goldSilverRatio !== null ? 'LIVE' : 'UNAVAILABLE',
    source: 'Gold-API + Frankfurter FX + Daily Realized OHLC + US Treasury',
    fetchedAtMs: Date.now(),
    marketCapUsd: null,
    marketCapChange24hPct: null,
    volume24hUsd: null,
    volumeToMcapPct: null,
    circulatingSupply: null,
    maxSupply: null,
    supplyIssuedPct: null,
    athPrice: null,
    pctFromAth: null,
    change7dPct: null,
    change30dPct: null,
    betaValue: null,
    btcMempoolFeeSatVb: null,
    btcDifficultyRetargetPct: null,
    goldSilverRatio: macro.goldSilverRatio ?? null,
    realizedVol30dPct,
    high30d,
    low30d,
    pctFrom30dHigh,
    mcxParityInrNote,
    fundamentalBias,
    hinglishSummary,
  };
  fundamentalsCache.set(symbol, { data: out, ts: Date.now() });
  return out;
}

// ---------- FULL MULTI-TIMEFRAME BUNDLE ORCHESTRATOR ----------

// Tracks live XAU spot vs PAXG proxy ratio so Gold chart candles & WS ticks stay 100% aligned
let latestXauPaxgRatio = 1;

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
  const activeCandlesPre = candlesByTf[activeTimeframe]?.candles ?? [];
  const enrichedQuote: LiveQuoteSnapshot = { ...quote };

  if (enrichedQuote.price === null && activeCandlesPre.length > 0) {
    enrichedQuote.price = activeCandlesPre[activeCandlesPre.length - 1].close;
    enrichedQuote.meta = {
      ...candlesByTf[activeTimeframe]!.meta,
      source: `${candlesByTf[activeTimeframe]!.meta.source} (Last Candle Close)`,
    };
  }

  // Calibrate XAUUSD PAXG proxy candles onto exact Spot XAU/USD scale so quote & OB zones never diverge!
  if (symbol === 'XAUUSD' && enrichedQuote.price !== null) {
    const activeBucket = candlesByTf[activeTimeframe] ?? candlesByTf['1H'] ?? candlesByTf['15M'];
    const refCandleClose =
      activeBucket?.candles[activeBucket.candles.length - 1]?.close ?? null;
    if (
      activeBucket &&
      activeBucket.meta.source.includes('PAXG') &&
      refCandleClose &&
      refCandleClose > 0
    ) {
      const ratio = enrichedQuote.price / refCandleClose;
      if (Math.abs(ratio - 1) > 0.0005 && ratio >= 0.97 && ratio <= 1.03) {
        latestXauPaxgRatio = ratio;
        const spreadPts = Number((enrichedQuote.price - refCandleClose).toFixed(2));
        for (const tfKey of tfsToFetch) {
          const b = candlesByTf[tfKey];
          if (!b || !b.meta.source.includes('PAXG') || b.candles.length === 0) continue;
          const scaledRaw = b.candles.map((c) => ({
            ...c,
            open: Number((c.open * ratio).toFixed(2)),
            high: Number((c.high * ratio).toFixed(2)),
            low: Number((c.low * ratio).toFixed(2)),
            close: Number((c.close * ratio).toFixed(2)),
          }));
          candlesByTf[tfKey] = buildTimeframeCandles(
            symbol,
            tfKey,
            scaledRaw,
            {
              ...b.meta,
              proxyNote: `PAXG/USD candles basis-calibrated to live XAU/USD spot (${spreadPts >= 0 ? '+' : ''}$${spreadPts})`,
            }
          );
        }
      } else {
        latestXauPaxgRatio = 1;
      }
    }
  }

  const dailyCandles = candlesByTf['1D']?.candles ?? [];
  if (enrichedQuote.change24hPct === null && dailyCandles.length >= 2) {
    const prevDailyClose = dailyCandles[dailyCandles.length - 2].close;
    const refClose = enrichedQuote.price ?? dailyCandles[dailyCandles.length - 1].close;
    if (prevDailyClose > 0) {
      enrichedQuote.change24hPct = Number(
        (((refClose - prevDailyClose) / prevDailyClose) * 100).toFixed(2)
      );
    }
  }

  const [derivatives, fundamentals] = await Promise.all([
    fetchDerivativesSnapshot(symbol, enrichedQuote.price, observedForceOrders),
    fetchAssetFundamentalsSnapshot(
      symbol,
      dailyCandles,
      enrichedQuote.price,
      macro,
      forceRefresh
    ),
  ]);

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
    fundamentals,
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
  let cbWs: WebSocket | null = null;
  let krWs: WebSocket | null = null;
  let forceWs: WebSocket | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastTickTimeMs = 0;
  const tfSec = getTimeframeSeconds(activeTimeframe);

  // 1. Coinbase WebSocket (Unblocked globally, zero rate-limit, ultra-fast for crypto)
  if (spec.category === 'CRYPTO' && spec.coinbaseProductId) {
    try {
      cbWs = new WebSocket('wss://ws-feed.exchange.coinbase.com');
      cbWs.onopen = () => {
        if (disposed) return;
        cbWs?.send(
          JSON.stringify({
            type: 'subscribe',
            product_ids: [spec.coinbaseProductId],
            channels: ['ticker'],
          })
        );
        onUpdate({ symbol, connected: true });
      };
      cbWs.onmessage = (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'ticker' && msg.price) {
            const p = parseFloat(msg.price);
            if (p > 0) {
              lastTickTimeMs = Date.now();
              const bid = parseFloat(msg.best_bid);
              const ask = parseFloat(msg.best_ask);
              const barTime = Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec;
              onUpdate({
                symbol,
                price: p,
                bid: bid > 0 ? bid : undefined,
                ask: ask > 0 ? ask : undefined,
                volume24hUsd: parseFloat(msg.volume_24h) ? parseFloat(msg.volume_24h) * p : undefined,
                candleTick: {
                  time: barTime,
                  price: p,
                  volumeDelta: 0,
                },
                connected: true,
              });
            }
          }
        } catch {
          // ignore frame
        }
      };
    } catch {
      // fallback
    }
  }

  // 2. Kraken WebSocket for Gold (PAXG/USD live bullion backing)
  if (symbol === 'XAUUSD' || spec.krakenPair) {
    try {
      krWs = new WebSocket('wss://ws.kraken.com');
      krWs.onopen = () => {
        if (disposed) return;
        krWs?.send(
          JSON.stringify({
            event: 'subscribe',
            pair: [spec.krakenPair || 'PAXG/USD'],
            subscription: { name: 'ticker' },
          })
        );
        onUpdate({ symbol, connected: true });
      };
      krWs.onmessage = (evt) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(evt.data);
          if (Array.isArray(msg) && msg[1]?.c?.[0]) {
            const rawP = parseFloat(msg[1].c[0]);
            const p =
              symbol === 'XAUUSD' ? Number((rawP * latestXauPaxgRatio).toFixed(2)) : rawP;
            if (p > 0) {
              lastTickTimeMs = Date.now();
              onUpdate({
                symbol,
                price: p,
                candleTick: {
                  time: Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec,
                  price: p,
                  volumeDelta: 0,
                },
                connected: true,
              });
            }
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // fallback
    }
  }

  // 3. Binance Spot WebSocket (Concurrent secondary stream)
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
            const rawLast = parseFloat(d.c);
            const chg = parseFloat(d.P);
            if (rawLast > 0) {
              lastTickTimeMs = Date.now();
              if (symbol === 'XAUUSD') {
                const spotCal = Number((rawLast * latestXauPaxgRatio).toFixed(2));
                onUpdate({
                  symbol,
                  price: spotCal,
                  change24hPct: Number(chg.toFixed(2)),
                  connected: true,
                });
              } else {
                onUpdate({
                  symbol,
                  price: rawLast,
                  change24hPct: Number(chg.toFixed(2)),
                  high24h: parseFloat(d.h) || undefined,
                  low24h: parseFloat(d.l) || undefined,
                  volume24hUsd: parseFloat(d.q) || undefined,
                  connected: true,
                });
              }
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
        if (!disposed && !cbWs && !krWs) onUpdate({ symbol, connected: false });
      };
    } catch {
      // Fallback polling handles updates
    }
  }

  // 4. Binance Futures Force Order stream (for liquidation alerts)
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

  // 5. High-Frequency Heartbeat Polling (Every 2500ms): Guarantees ticks NEVER stall
  pollTimer = setInterval(async () => {
    if (disposed) return;
    // If no WS tick arrived in last 2.2 seconds, refresh via REST snapshot immediately
    if (Date.now() - lastTickTimeMs >= 2200) {
      try {
        const q = await fetchLiveQuoteSnapshot(symbol);
        if (!disposed && q.price !== null) {
          lastTickTimeMs = Date.now();
          const barTime = Math.floor(Math.floor(Date.now() / 1000) / tfSec) * tfSec;
          onUpdate({
            symbol,
            price: q.price,
            change24hPct: q.change24hPct ?? undefined,
            candleTick: {
              time: barTime,
              price: q.price,
              volumeDelta: 0,
            },
            connected: true,
          });
        }
      } catch {
        // ignore
      }
    }
  }, 2500);

  return () => {
    disposed = true;
    try {
      spotWs?.close();
    } catch {
      // ignore
    }
    try {
      cbWs?.close();
    } catch {
      // ignore
    }
    try {
      krWs?.close();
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
