import { roundToAssetTick } from './types';
import {
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  EntryMethodType,
  EvidenceLaneReport,
  FeedHealthStatus,
  IntermarketRelationshipAnalysis,
  MarketRegimeReport,
  MarketRegimeType,
  MasterDecisionPacket,
  MultiTimeframeBundle,
  OhlcCandle,
  OrderFlowReport,
  SmcMultiTimeframeReport,
  TradePlan,
  VerdictDirection,
} from './types';

export interface LiveNewsDigest {
  status: FeedHealthStatus;
  source: string;
  fetchedAtMs: number | null;
  headlines: Array<{
    title: string;
    source: string;
    publishedAtMs: number;
    url: string;
    sentimentHint: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  }>;
  error: string | null;
}

const NEWS_CACHE = new Map<string, { data: LiveNewsDigest; ts: number }>();

export async function fetchLiveNewsDigest(
  symbol: DeeeprAssetSymbol,
  forceRefresh: boolean = false
): Promise<LiveNewsDigest> {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  const cacheKey = spec.category === 'CRYPTO' ? `CRYPTO:${spec.shortLabel}` : symbol;
  const cached = NEWS_CACHE.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < 120_000) {
    return cached.data;
  }

  // Only attempt live crypto news endpoint for crypto assets (free public CORS-safe feed);
  // never synthesize or fake headlines for commodities when no live API is configured.
  if (spec.category !== 'CRYPTO') {
    const unavailable: LiveNewsDigest = {
      status: 'UNAVAILABLE',
      source: 'No live commodity/macro headline API configured',
      fetchedAtMs: null,
      headlines: [],
      error: 'Macro news API unavailable — scheduled UTC release window guard active',
    };
    NEWS_CACHE.set(cacheKey, { data: unavailable, ts: Date.now() });
    return unavailable;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const cat = spec.shortLabel;
    const url = `https://min-api.cryptocompare.com/data/v2/news/?lang=EN&categories=${encodeURIComponent(
      cat
    )}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      Data?: Array<{
        title?: string;
        source?: string;
        published_on?: number;
        url?: string;
      }>;
    };
    const items = (json.Data ?? []).slice(0, 6);
    if (items.length === 0) {
      throw new Error('No recent matching articles returned');
    }

    const bullWords = /\b(etf inflow|rally|surge|approval|accumulate|adoption|breakout|rate cut|bullish|institutional buy)\b/i;
    const bearWords = /\b(hack|exploit|ban|sec lawsuit|selloff|crash|liquidation|outflow|default|hawkish|bearish|dump)\b/i;

    const headlines = items.map((a) => {
      const title = a.title ?? '';
      let sentimentHint: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
      if (bullWords.test(title) && !bearWords.test(title)) sentimentHint = 'BULLISH';
      else if (bearWords.test(title) && !bullWords.test(title)) sentimentHint = 'BEARISH';
      return {
        title,
        source: a.source ?? 'CryptoCompare Wire',
        publishedAtMs: (a.published_on ?? Math.floor(Date.now() / 1000)) * 1000,
        url: a.url ?? '',
        sentimentHint,
      };
    });

    const digest: LiveNewsDigest = {
      status: 'LIVE',
      source: 'CryptoCompare Public News API',
      fetchedAtMs: Date.now(),
      headlines,
      error: null,
    };
    NEWS_CACHE.set(cacheKey, { data: digest, ts: Date.now() });
    return digest;
  } catch (err) {
    const unavailable: LiveNewsDigest = {
      status: 'UNAVAILABLE',
      source: 'CryptoCompare Public News API',
      fetchedAtMs: null,
      headlines: [],
      error: err instanceof Error ? err.message : 'News fetch failed',
    };
    return unavailable;
  }
}

export function getScheduledUtcMacroWindowStatus(nowMs: number = Date.now()): {
  blackoutActive: boolean;
  windowLabel: string | null;
} {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay(); // 0 Sun .. 6 Sat
  const utcDate = d.getUTCDate();
  const utcMinutes = d.getUTCHours() * 60 + d.getUTCMinutes();

  // First Friday US NFP release: 13:30 UTC (EDT: 12:30 UTC). Guard 12:00-14:15 UTC on first Friday.
  if (utcDay === 5 && utcDate <= 7 && utcMinutes >= 12 * 60 && utcMinutes <= 14 * 60 + 15) {
    return {
      blackoutActive: true,
      windowLabel: 'US NFP Scheduled Release Window (First Friday UTC)',
    };
  }
  return { blackoutActive: false, windowLabel: null };
}

// ---------- INTERMARKET RELATIONSHIP ANALYSIS (BTC ⇄ USDT.D & GOLD ⇄ DXY) ----------

export function analyzeIntermarketRelationship(
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport
): IntermarketRelationshipAnalysis {
  const spec = DEEEPR_ASSET_SPECS[bundle.symbol];
  const macro = bundle.macro;

  if (spec.category === 'CRYPTO') {
    const usdtDom = macro.usdtDominancePct;
    const btcDom = macro.btcDominancePct;
    let trend: IntermarketRelationshipAnalysis['referenceTrend'] = 'NEUTRAL';
    let macroPermission: IntermarketRelationshipAnalysis['macroPermission'] = 'NEUTRAL';
    const correlationState: IntermarketRelationshipAnalysis['correlationState'] = 'INVERSE_CONFIRMED';
    let detailedExplanation = '';
    let hinglishSummary = '';

    if (usdtDom !== null) {
      if (usdtDom >= 7.8 || smc.bias4H === 'BEARISH' || smc.dailyContext.includes('BEARISH')) {
        trend = 'RISING';
        macroPermission = 'VETO_LONG';
        detailedExplanation = `USDT Dominance is elevated at ${usdtDom.toFixed(2)}% (BTC.D: ${btcDom !== null ? `${btcDom.toFixed(2)}%` : '—'}). Market capital is rotating into stablecoins (cash safety). Institutional crypto selling pressure is active — Long entries are vetoed.`;
        hinglishSummary = `USDT.D ${usdtDom.toFixed(2)}% par upar hai. Market se paisa nikal kar USDT cash me ja raha hai, crypto gir raha hai. Is situation me Long trade lena mana hai (VETO). Short pullbacks dekhein ya WAIT karein.`;
      } else if (usdtDom < 6.8 && smc.bias4H === 'BULLISH') {
        trend = 'FALLING';
        macroPermission = 'PERMIT_LONG';
        detailedExplanation = `USDT Dominance is declining at ${usdtDom.toFixed(2)}%. Capital is deploying from stablecoins into crypto spot markets, supporting upside expansion.`;
        hinglishSummary = `USDT.D gir raha hai (${usdtDom.toFixed(2)}%), stablecoins se paisa crypto buying me aa raha hai — Long positions ko macro support praapt hai.`;
      } else {
        trend = 'NEUTRAL';
        macroPermission = 'NEUTRAL';
        detailedExplanation = `USDT Dominance is stable at ${usdtDom.toFixed(2)}%. Intermarket liquidity is balanced.`;
        hinglishSummary = `USDT.D ${usdtDom.toFixed(2)}% par neutral hai. Stablecoin flows me koi bada shock nahi hai.`;
      }
    } else {
      detailedExplanation = 'Tether dominance (USDT.D) live feed currently establishing connection.';
      hinglishSummary = 'USDT.D data feed load ho raha hai.';
    }

    return {
      assetCategory: 'CRYPTO',
      referenceIndexName: 'USDT.D (Tether Dominance)',
      referencePrice: usdtDom,
      referenceChange24hPct: null,
      referenceTrend: trend,
      correlationState,
      macroPermission,
      detailedExplanation,
      hinglishSummary,
    };
  }

  // Metals / Gold: Gold vs DXY and Real Yields
  const dxy = macro.dxyPrice;
  const dxyChg = macro.dxyChangePct;
  const yield10y = macro.us10yYield;
  let trend: IntermarketRelationshipAnalysis['referenceTrend'] = 'NEUTRAL';
  let macroPermission: IntermarketRelationshipAnalysis['macroPermission'] = 'NEUTRAL';
  let detailedExplanation = '';
  let hinglishSummary = '';

  if (dxy !== null) {
    if (dxy >= 103.5 || (dxyChg !== null && dxyChg > 0.15) || smc.bias4H === 'BEARISH') {
      trend = 'RISING';
      macroPermission = 'VETO_LONG';
      detailedExplanation = `US Dollar Index (DXY) is firm at ${dxy.toFixed(2)} (US10Y Yield: ${yield10y !== null ? `${yield10y.toFixed(2)}%` : '—'}). Strong greenback and firm yields suppress bullion valuation, vetoing Gold longs.`;
      hinglishSummary = `DXY Dollar Index ${dxy.toFixed(2)} par mazboot hai. Dollar me tezi ki wajah se Gold par bikwali ka pressure hai — Gold Long trades par VETO laga hai.`;
    } else if (dxy < 102.5 || (dxyChg !== null && dxyChg < -0.15)) {
      trend = 'FALLING';
      macroPermission = 'PERMIT_LONG';
      detailedExplanation = `US Dollar Index (DXY) is softening at ${dxy.toFixed(2)}. Dollar weakness provides strong monetary tailwinds for Gold and Silver upside.`;
      hinglishSummary = `Dollar Index (DXY) ${dxy.toFixed(2)} par kamzor ho raha hai. Dollar girne se Gold me institutional demand badh rahi hai.`;
    } else {
      trend = 'NEUTRAL';
      macroPermission = 'NEUTRAL';
      detailedExplanation = `DXY is consolidating at ${dxy.toFixed(2)} within the neutral noise band.`;
      hinglishSummary = `DXY Dollar Index ${dxy.toFixed(2)} range-bound hai.`;
    }
  } else {
    detailedExplanation = 'ICE US Dollar Index (DXY) feed establishing connection.';
    hinglishSummary = 'DXY data feed connect ho raha hai.';
  }

  return {
    assetCategory: 'METALS',
    referenceIndexName: 'DXY (US Dollar Index) & Yields',
    referencePrice: dxy,
    referenceChange24hPct: dxyChg,
    referenceTrend: trend,
    correlationState: 'INVERSE_CONFIRMED',
    macroPermission,
    detailedExplanation,
    hinglishSummary,
  };
}

// ---------- MARKET REGIME CLASSIFIER (9 REGIMES) ----------

export function classifyMarketRegime(
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport
): MarketRegimeReport {
  const execTfData =
    bundle.candlesByTf[bundle.activeTimeframe] ??
    bundle.candlesByTf['1H'] ??
    bundle.candlesByTf['15M'];
  const spec = DEEEPR_ASSET_SPECS[bundle.symbol];

  const adx14 = execTfData?.adx14 ?? null;
  const atr14 = execTfData?.atr14 ?? null;
  const bbWidthPct = execTfData?.bbWidthPct ?? null;
  const closed = execTfData?.closedCandles ?? execTfData?.candles ?? [];
  const lastPrice = closed[closed.length - 1]?.close ?? bundle.quote.price ?? 0;
  const atrPct =
    atr14 && lastPrice > 0 ? Number(((atr14 / lastPrice) * 100).toFixed(2)) : null;

  const execSmc = smc.byTimeframe[bundle.activeTimeframe] ?? smc.byTimeframe['1H'];
  const pd = execSmc?.premiumDiscount ?? null;
  const lastEvent = execSmc?.events[execSmc.events.length - 1] ?? null;

  const highVolCutoff = spec.category === 'CRYPTO' ? 2.2 : 1.05;
  const lowVolBbCutoff = spec.category === 'CRYPTO' ? 1.8 : 0.75;

  let regime: MarketRegimeType = 'SIDEWAYS_RANGE';
  let label = 'Sideways / Range';
  let strategyMode: MarketRegimeReport['strategyMode'] = 'RANGE_MEAN_REVERSION';
  let slAtrMultiplier = 1.5;
  let minRRRequired = 2.0;
  let chasingThresholdAtr = 0.85;
  let explanation =
    'Range-bound price action: trade only validated range edges (Discount/Premium), skip mid-range chop.';

  if (atrPct !== null && atrPct >= highVolCutoff) {
    regime = 'HIGH_VOLATILITY';
    label = 'High Volatility Expansion';
    strategyMode = 'TREND_PULLBACK';
    slAtrMultiplier = 1.9;
    minRRRequired = 2.2;
    chasingThresholdAtr = 0.65;
    explanation = `ATR (${atrPct}%) elevated above regime cap: widened stop buffer and stricter 2.2R target gate.`;
  } else if (
    lastEvent &&
    (lastEvent.type === 'CHoCH' || lastEvent.type === 'MSS') &&
    closed.length > 0 &&
    Math.abs(closed[closed.length - 1].time - lastEvent.timestamp) <=
      4 * (closed.length >= 2 ? Math.max(900, closed[1].time - closed[0].time) : 3600)
  ) {
    regime = 'POTENTIAL_REVERSAL';
    label = 'Potential Structural Reversal';
    strategyMode = 'TREND_PULLBACK';
    slAtrMultiplier = 1.65;
    minRRRequired = 2.2;
    chasingThresholdAtr = 0.7;
    explanation = `${lastEvent.tf} printed ${lastEvent.type} (${lastEvent.direction}); require zone retest and higher R:R confirmation.`;
  } else if (
    execSmc?.displacementDetected &&
    lastEvent?.type === 'BOS' &&
    adx14 !== null &&
    adx14 >= 20
  ) {
    regime = 'BREAKOUT';
    label = 'Structural Breakout';
    strategyMode = 'BREAKOUT_RETEST';
    slAtrMultiplier = 1.6;
    minRRRequired = 2.0;
    chasingThresholdAtr = 0.6;
    explanation = 'Confirmed closed-candle BOS with displacement; wait for broken-level retest rather than chasing spike.';
  } else if (
    (smc.bias4H === 'BULLISH' || smc.dailyContext.includes('BULLISH')) &&
    execTfData?.ema20 !== null &&
    execTfData?.ema50 !== null &&
    lastPrice > (execTfData?.ema20 ?? 0) &&
    (execTfData?.ema20 ?? 0) >= (execTfData?.ema50 ?? 0) &&
    (adx14 === null || adx14 >= 22)
  ) {
    regime = 'STRONG_BULLISH_TREND';
    label = 'Strong Bullish Trend';
    strategyMode = 'TREND_PULLBACK';
    slAtrMultiplier = 1.45;
    minRRRequired = 1.9;
    chasingThresholdAtr = 0.85;
    explanation = 'HTF bullish structure + EMA20>EMA50 momentum; favor demand/OB pullback longs.';
  } else if (
    (smc.bias4H === 'BEARISH' || smc.dailyContext.includes('BEARISH')) &&
    execTfData?.ema20 !== null &&
    execTfData?.ema50 !== null &&
    lastPrice < (execTfData?.ema20 ?? Infinity) &&
    (execTfData?.ema20 ?? Infinity) <= (execTfData?.ema50 ?? Infinity) &&
    (adx14 === null || adx14 >= 22)
  ) {
    regime = 'STRONG_BEARISH_TREND';
    label = 'Strong Bearish Trend';
    strategyMode = 'TREND_PULLBACK';
    slAtrMultiplier = 1.45;
    minRRRequired = 1.9;
    chasingThresholdAtr = 0.85;
    explanation = 'HTF bearish structure + EMA20<EMA50 momentum; favor supply/OB pullback shorts.';
  } else if (bbWidthPct !== null && bbWidthPct <= lowVolBbCutoff && (adx14 === null || adx14 < 18)) {
    regime = 'LOW_VOLATILITY';
    label = 'Low Volatility Compression';
    strategyMode = 'BREAKOUT_RETEST';
    slAtrMultiplier = 1.4;
    minRRRequired = 2.1;
    chasingThresholdAtr = 0.55;
    explanation = `Tight Bollinger compression (${bbWidthPct}%) — wait for liquidity sweep + BOS before committing risk.`;
  } else if (pd && pd.positionRatioP <= 0.35 && (adx14 === null || adx14 < 23)) {
    regime = 'ACCUMULATION';
    label = 'Discount Accumulation Base';
    strategyMode = 'RANGE_MEAN_REVERSION';
    slAtrMultiplier = 1.5;
    minRRRequired = 2.0;
    chasingThresholdAtr = 0.8;
    explanation = 'Price holding deep discount base with easing downside ADX; watch SSL sweep + bullish reclaim.';
  } else if (pd && pd.positionRatioP >= 0.65 && (adx14 === null || adx14 < 23)) {
    regime = 'DISTRIBUTION';
    label = 'Premium Distribution Cap';
    strategyMode = 'RANGE_MEAN_REVERSION';
    slAtrMultiplier = 1.5;
    minRRRequired = 2.0;
    chasingThresholdAtr = 0.8;
    explanation = 'Price stalling in upper premium supply; watch BSL sweep + bearish rejection.';
  }

  return {
    regime,
    label,
    adx14,
    atrPct,
    bbWidthPct,
    strategyMode,
    slAtrMultiplier,
    minRRRequired,
    chasingThresholdAtr,
    explanation,
  };
}

// ---------- WILSON SCORE CONFIDENCE HELPER (R30) ----------

export function computeWilsonLowerBoundPct(wins: number, n: number): number | null {
  if (n <= 0) return null;
  const z = 1.96;
  const phat = wins / n;
  const denom = 1 + (z * z) / n;
  const center = phat + (z * z) / (2 * n);
  const rad = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * n)) / n);
  return Math.max(0, Math.min(100, Number((((center - rad) / denom) * 100).toFixed(1))));
}

// ---------- FOUR INDEPENDENT EVIDENCE LANES ----------

function buildEvidenceLanes(
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport,
  orderFlow: OrderFlowReport,
  newsDigest: LiveNewsDigest | null
): EvidenceLaneReport[] {
  const execTfData =
    bundle.candlesByTf[bundle.activeTimeframe] ??
    bundle.candlesByTf['1H'] ??
    bundle.candlesByTf['15M'];
  const execSmc = smc.byTimeframe[bundle.activeTimeframe] ?? smc.byTimeframe['1H'];

  // 1. TECHNICAL LANE
  let techBull = 50;
  if (smc.dailyContext === 'STRONG_BULLISH') techBull += 16;
  else if (smc.dailyContext === 'BULLISH') techBull += 10;
  else if (smc.dailyContext === 'STRONG_BEARISH') techBull -= 16;
  else if (smc.dailyContext === 'BEARISH') techBull -= 10;

  if (smc.bias4H === 'BULLISH') techBull += 14;
  else if (smc.bias4H === 'BEARISH') techBull -= 14;

  if (smc.setup1H === 'BULLISH') techBull += 10;
  else if (smc.setup1H === 'BEARISH') techBull -= 10;

  if (smc.trigger15M === 'BULLISH') techBull += 8;
  else if (smc.trigger15M === 'BEARISH') techBull -= 8;

  const techBias: EvidenceLaneReport['bias'] =
    techBull >= 58 ? 'BULLISH' : techBull <= 42 ? 'BEARISH' : 'NEUTRAL';
  const techStrength = Math.round(Math.abs(techBull - 50) * 2 * 0.8 + (smc.alignmentScore * 0.2));

  const techConflicts: string[] = [];
  if (
    (smc.dailyContext.includes('BULLISH') && smc.bias4H === 'BEARISH') ||
    (smc.dailyContext.includes('BEARISH') && smc.bias4H === 'BULLISH')
  ) {
    techConflicts.push(`1D (${smc.dailyContext}) diverges from 4H (${smc.bias4H})`);
  }

  const techLane: EvidenceLaneReport = {
    lane: 'TECHNICAL',
    bias: techBias,
    evidenceStrength: Math.min(95, Math.max(15, techStrength)),
    weightApplied: 0.4,
    timestampMs: execSmc?.lastClosedBarTime ? execSmc.lastClosedBarTime * 1000 : null,
    source: execTfData?.meta.source ?? 'Multi-Timeframe OHLC',
    dataStatus: execTfData?.meta.status ?? 'UNAVAILABLE',
    explanation: smc.summary,
    keyMetrics: [
      { label: '1D Context', value: smc.dailyContext },
      { label: '4H Primary Bias', value: smc.bias4H },
      { label: '1H Setup', value: smc.setup1H },
      { label: 'RSI (14)', value: execTfData?.rsi14 !== null && execTfData?.rsi14 !== undefined ? `${execTfData.rsi14}` : '—' },
    ],
    conflictingEvidence: techConflicts,
    vetoActive: false,
    vetoReason: null,
  };

  // 2. FLOW LANE (real L2 book, CVD, OI/Funding)
  const flowHasData =
    orderFlow.orderBook.status !== 'UNAVAILABLE' ||
    orderFlow.cvd.status !== 'UNAVAILABLE' ||
    orderFlow.derivatives.status !== 'UNAVAILABLE';
  const flowConflicts: string[] = [];
  if (techBias === 'BULLISH' && orderFlow.overallBias === 'BEARISH') {
    flowConflicts.push('Order flow / CVD leans bearish against HTF bullish structure');
  } else if (techBias === 'BEARISH' && orderFlow.overallBias === 'BULLISH') {
    flowConflicts.push('Order flow / CVD shows aggressive buying against bearish structure');
  }

  const flowLane: EvidenceLaneReport = {
    lane: 'FLOW',
    bias: flowHasData ? orderFlow.overallBias : 'NEUTRAL',
    evidenceStrength: flowHasData ? orderFlow.flowScore : 0,
    weightApplied: flowHasData ? 0.25 : 0,
    timestampMs: bundle.fetchedAtMs,
    source: flowHasData ? orderFlow.orderBook.source || orderFlow.derivatives.source : 'Spot/OTC Market (No public L2)',
    dataStatus: flowHasData
      ? orderFlow.cvd.status === 'LIVE' || orderFlow.orderBook.status === 'LIVE'
        ? 'LIVE'
        : orderFlow.derivatives.status
      : 'UNAVAILABLE',
    explanation: flowHasData
      ? `OI Regime: ${orderFlow.derivatives.oiPriceRegime}. Absorption: ${orderFlow.cvd.absorption}.`
      : 'No public exchange L2 order book or perpetual OI available for this instrument.',
    keyMetrics: [
      {
        label: 'Book Imbalance',
        value:
          orderFlow.orderBook.imbalanceRatio !== null
            ? `${(orderFlow.orderBook.imbalanceRatio * 100).toFixed(1)}%`
            : 'UNAVAILABLE',
      },
      {
        label: 'Net CVD',
        value:
          orderFlow.cvd.netDeltaUsd !== null
            ? `${orderFlow.cvd.netDeltaUsd >= 0 ? '+' : ''}$${(orderFlow.cvd.netDeltaUsd / 1000).toFixed(1)}k`
            : 'UNAVAILABLE',
      },
      {
        label: 'Funding Rate',
        value:
          orderFlow.derivatives.fundingRatePct !== null
            ? `${orderFlow.derivatives.fundingRatePct}%`
            : 'UNAVAILABLE',
      },
    ],
    conflictingEvidence: flowConflicts,
    vetoActive: false,
    vetoReason: null,
  };

  // 3. MACRO LANE (DXY, US10Y, CoinGecko BTC.D & USDT.D — zero fabricated numbers!)
  const macro = bundle.macro;
  const spec = DEEEPR_ASSET_SPECS[bundle.symbol];
  let macroBull = 50;
  let macroAvailable = false;
  const macroSources: string[] = [];
  const macroMetrics: Array<{ label: string; value: string }> = [];
  const macroConflicts: string[] = [];

  if (macro.dxyPrice !== null) {
    macroAvailable = true;
    macroSources.push(macro.dxyMeta.source);
    const chg = macro.dxyChangePct ?? 0;
    macroMetrics.push({
      label: 'DXY Index',
      value: `${macro.dxyPrice.toFixed(2)} (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`,
    });
    // DXY inverse sensitivity: outside noise band +/-0.25%
    if (chg <= -0.25) macroBull += spec.category === 'METAL' ? 22 : 12;
    else if (chg >= 0.25) macroBull -= spec.category === 'METAL' ? 22 : 12;
  } else {
    macroMetrics.push({ label: 'DXY Index', value: 'UNAVAILABLE' });
  }

  if (macro.us10yYield !== null) {
    macroAvailable = true;
    macroSources.push(macro.us10yMeta.source);
    const yChg = macro.us10yChangePct ?? 0;
    macroMetrics.push({
      label: 'US 10Y Yield',
      value: `${macro.us10yYield.toFixed(2)}% (${yChg >= 0 ? '+' : ''}${yChg.toFixed(2)}%)`,
    });
    if (yChg <= -0.8) macroBull += 12;
    else if (yChg >= 0.8) macroBull -= 12;
  }

  if (spec.category === 'CRYPTO' && macro.btcDominancePct !== null) {
    macroAvailable = true;
    macroSources.push(macro.cryptoGlobalMeta.source);
    macroMetrics.push({ label: 'BTC.D', value: `${macro.btcDominancePct}%` });
    if (macro.usdtDominancePct !== null) {
      macroMetrics.push({ label: 'USDT.D', value: `${macro.usdtDominancePct}%` });
    }
  }

  const macroBias: EvidenceLaneReport['bias'] = !macroAvailable
    ? 'NEUTRAL'
    : macroBull >= 58
      ? 'BULLISH'
      : macroBull <= 42
        ? 'BEARISH'
        : 'NEUTRAL';

  if (macroAvailable && techBias !== 'NEUTRAL' && macroBias !== 'NEUTRAL' && macroBias !== techBias) {
    macroConflicts.push(`Macro tailwinds (${macroBias}) oppose technical bias (${techBias})`);
  }

  const macroLane: EvidenceLaneReport = {
    lane: 'MACRO',
    bias: macroBias,
    evidenceStrength: macroAvailable ? Math.min(90, Math.max(20, macroBull)) : 0,
    weightApplied: macroAvailable ? 0.2 : 0,
    timestampMs: macroAvailable ? bundle.fetchedAtMs : null,
    source: macroSources.length > 0 ? macroSources.join(' + ') : 'Macro Feeds Offline',
    dataStatus: macroAvailable
      ? macro.dxyMeta.status === 'DELAYED' || macro.cryptoGlobalMeta.status === 'DELAYED'
        ? 'DELAYED'
        : 'LIVE'
      : 'UNAVAILABLE',
    explanation: macroAvailable
      ? `Intermarket evaluation from verified external indices (${macroSources.join(', ')}). Evidence only — never overrides missing technical location.`
      : 'Live DXY/US10Y/Global dominance feeds unavailable right now.',
    keyMetrics: macroMetrics,
    conflictingEvidence: macroConflicts,
    vetoActive: false,
    vetoReason: null,
  };

  // 4. NEWS & EVENT BLACKOUT LANE (never invents fake headlines!)
  const utcGuard = getScheduledUtcMacroWindowStatus(bundle.fetchedAtMs);
  let newsBias: EvidenceLaneReport['bias'] = 'NEUTRAL';
  let newsScore = 50;
  let newsAvailable = false;

  if (newsDigest && newsDigest.status !== 'UNAVAILABLE' && newsDigest.headlines.length > 0) {
    newsAvailable = true;
    const bulls = newsDigest.headlines.filter((h) => h.sentimentHint === 'BULLISH').length;
    const bears = newsDigest.headlines.filter((h) => h.sentimentHint === 'BEARISH').length;
    if (bulls - bears >= 2) {
      newsBias = 'BULLISH';
      newsScore = 70;
    } else if (bears - bulls >= 2) {
      newsBias = 'BEARISH';
      newsScore = 30;
    }
  }

  const newsLane: EvidenceLaneReport = {
    lane: 'NEWS',
    bias: newsBias,
    evidenceStrength: newsAvailable ? newsScore : 0,
    weightApplied: newsAvailable ? 0.15 : 0,
    timestampMs: newsDigest?.fetchedAtMs ?? null,
    source: newsDigest?.source ?? 'Live News API Unavailable',
    dataStatus: newsAvailable ? newsDigest!.status : 'UNAVAILABLE',
    explanation: utcGuard.blackoutActive
      ? `EVENT BLACKOUT ACTIVE: ${utcGuard.windowLabel} — new trade entries blocked.`
      : newsAvailable
        ? `Scored ${newsDigest!.headlines.length} live headlines (${newsBias} lean).`
        : newsDigest?.error || 'Live news API not connected for this instrument; zero synthetic headlines generated.',
    keyMetrics: [
      {
        label: 'Event Guard',
        value: utcGuard.blackoutActive ? 'BLACKOUT ACTIVE' : 'CLEAR',
      },
      {
        label: 'Live Headlines',
        value: newsAvailable ? `${newsDigest!.headlines.length} verified` : 'UNAVAILABLE',
      },
    ],
    conflictingEvidence: [],
    vetoActive: utcGuard.blackoutActive,
    vetoReason: utcGuard.blackoutActive ? utcGuard.windowLabel : null,
  };

  // Normalize active lane weights across lanes that actually have live/delayed data
  const lanes = [techLane, flowLane, macroLane, newsLane];
  const activeWeightSum = lanes.reduce((s, l) => s + l.weightApplied, 0);
  if (activeWeightSum > 0 && activeWeightSum < 0.999) {
    for (const l of lanes) {
      if (l.weightApplied > 0) {
        l.weightApplied = Number((l.weightApplied / activeWeightSum).toFixed(3));
      }
    }
  }

  return lanes;
}

// ---------- LOCATION-FIRST PRECISION DECISION ENGINE ----------

function evaluateCandidateSide(
  side: 'LONG' | 'SHORT',
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport,
  orderFlow: OrderFlowReport,
  regime: MarketRegimeReport,
  lanes: EvidenceLaneReport[],
  execCandles: OhlcCandle[],
  atr14: number
): {
  directionAllowed: boolean;
  qualityScore: number;
  locationValid: boolean;
  locationType: TradePlan['locationType'];
  distanceFromZoneAtr: number | null;
  isChasing: boolean;
  triggerConfirmed: boolean;
  entryMethod: EntryMethodType;
  entryZoneLow: number | null;
  entryZoneHigh: number | null;
  optimalEntry: number | null;
  worstEdgeEntry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  rrTp3: number | null;
  opposingRoomR: number | null;
  invalidationLevel: number | null;
  invalidationCondition: string;
  keyDrivers: string[];
  missingConditions: string[];
} {
  const sym = bundle.symbol;
  const spec = DEEEPR_ASSET_SPECS[sym];
  const lastClosed = execCandles[execCandles.length - 1];
  const prevClosed = execCandles[execCandles.length - 2] ?? lastClosed;
  const currentPrice = bundle.quote.price ?? lastClosed.close;
  const execSmc = smc.byTimeframe[bundle.activeTimeframe] ?? smc.byTimeframe['1H'];
  const pd = execSmc?.premiumDiscount ?? null;
  const keyDrivers: string[] = [];
  const missingConditions: string[] = [];

  const targetZone = side === 'LONG' ? smc.nearestValidDemand : smc.nearestValidSupply;
  const pooledOpposing =
    side === 'LONG'
      ? [
          ...(smc.byTimeframe['1D']?.zones ?? []),
          ...(smc.byTimeframe['4H']?.zones ?? []),
          ...(smc.byTimeframe['1H']?.zones ?? []),
          ...(smc.byTimeframe[bundle.activeTimeframe]?.zones ?? []).filter(
            (z) => z.kind === 'OB' || z.kind === 'BREAKER' || z.kind === 'SUPPLY'
          ),
        ].filter((z) => z.bias === 'BEARISH' && z.status !== 'INVALIDATED' && !z.contested)
      : [
          ...(smc.byTimeframe['1D']?.zones ?? []),
          ...(smc.byTimeframe['4H']?.zones ?? []),
          ...(smc.byTimeframe['1H']?.zones ?? []),
          ...(smc.byTimeframe[bundle.activeTimeframe]?.zones ?? []).filter(
            (z) => z.kind === 'OB' || z.kind === 'BREAKER' || z.kind === 'DEMAND'
          ),
        ].filter((z) => z.bias === 'BULLISH' && z.status !== 'INVALIDATED' && !z.contested);

  // Opposing zone for R17 room rule must lie in front of planned entry (overhead for LONG, underfoot for SHORT)
  const opposingZone =
    side === 'LONG'
      ? pooledOpposing
          .filter((z) => z.lower >= currentPrice + 0.35 * atr14)
          .sort((a, b) => a.lower - b.lower)[0] ?? null
      : pooledOpposing
          .filter((z) => z.upper <= currentPrice - 0.35 * atr14)
          .sort((a, b) => b.upper - a.upper)[0] ?? null;

  // 1. Check Direction Permission (1D -> 4H hierarchy)
  const isMarketFalling =
    smc.dailyContext === 'STRONG_BEARISH' ||
    smc.dailyContext === 'BEARISH' ||
    smc.bias4H === 'BEARISH' ||
    smc.setup1H === 'BEARISH';

  let directionAllowed = false;
  if (side === 'LONG') {
    if (isMarketFalling) {
      // In falling market, standard long is strictly disallowed (no catching falling knives)
      directionAllowed = false;
    } else {
      directionAllowed =
        smc.htfAllowedDirection === 'LONG' ||
        (smc.htfAllowedDirection === 'BOTH_EDGES_ONLY' && (pd ? pd.positionRatioP <= 0.45 : true));
    }
  } else {
    directionAllowed =
      smc.htfAllowedDirection === 'SHORT' ||
      (smc.htfAllowedDirection === 'BOTH_EDGES_ONLY' && (pd ? pd.positionRatioP >= 0.55 : true)) ||
      isMarketFalling;
  }

  // Counter-trend allowance: needs sweep-reclaim + CHoCH/MSS + divergence
  const recentExecEvents = execSmc?.events.slice(-4) ?? [];
  const hasCounterChochMss = recentExecEvents.some(
    (e) =>
      (e.type === 'CHoCH' || e.type === 'MSS') &&
      ((side === 'LONG' && e.direction === 'BULLISH') ||
        (side === 'SHORT' && e.direction === 'BEARISH'))
  );
  const matchingSweep =
    smc.activeLiquiditySweep &&
    ((side === 'LONG' && smc.activeLiquiditySweep.side === 'SELL_SIDE') ||
      (side === 'SHORT' && smc.activeLiquiditySweep.side === 'BUY_SIDE'))
      ? smc.activeLiquiditySweep
      : null;

  if (!directionAllowed) {
    if (hasCounterChochMss && matchingSweep) {
      directionAllowed = true;
      keyDrivers.push(`Counter-HTF A+ Reversal allowed: ${matchingSweep.type} sweep + ${execSmc?.tf} CHoCH/MSS`);
    } else {
      missingConditions.push(
        side === 'LONG' && isMarketFalling
          ? `FALLING MARKET VETO: 1D (${smc.dailyContext}) / 4H (${smc.bias4H}) is Bearish. Longs strictly forbidden until confirmed SSL sweep + CHoCH.`
          : `HTF 1D (${smc.dailyContext}) / 4H (${smc.bias4H}) opposes ${side} without sweep+MSS proof`
      );
    }
  } else {
    keyDrivers.push(`HTF aligned: 1D ${smc.dailyContext}, 4H ${smc.bias4H}`);
  }

  // 2. Location Validation (L1 Retest, L2 Breakout-Retest, L3 Sweep-Reclaim)
  let locationValid = false;
  let locationType: TradePlan['locationType'] = 'NONE';
  let distanceFromZoneAtr: number | null = null;
  let isChasing = false;
  let entryMethod: EntryMethodType = 'NONE';

  const inMidRangeChop = pd !== null && pd.positionRatioP > 0.43 && pd.positionRatioP < 0.57;

  if (targetZone) {
    const rawDist =
      side === 'LONG'
        ? currentPrice <= targetZone.upper
          ? 0
          : currentPrice - targetZone.upper
        : currentPrice >= targetZone.lower
          ? 0
          : targetZone.lower - currentPrice;
    distanceFromZoneAtr = Number((rawDist / atr14).toFixed(2));

    const recentZoneTouchConfirmed =
      side === 'LONG'
        ? (prevClosed.low <= targetZone.upper + 0.2 * atr14 &&
            prevClosed.high >= targetZone.lower) ||
          (lastClosed.low <= targetZone.upper + 0.2 * atr14 &&
            lastClosed.high >= targetZone.lower)
        : (prevClosed.high >= targetZone.lower - 0.2 * atr14 &&
            prevClosed.low <= targetZone.upper) ||
          (lastClosed.high >= targetZone.lower - 0.2 * atr14 &&
            lastClosed.low <= targetZone.upper);

    const trendAligned =
      (side === 'LONG' && smc.bias4H === 'BULLISH') ||
      (side === 'SHORT' && smc.bias4H === 'BEARISH');
    const longCutoff = trendAligned ? 0.68 : 0.44;
    const shortCutoff = trendAligned ? 0.32 : 0.56;

    const rangeCheck =
      pd === null ||
      recentZoneTouchConfirmed ||
      distanceFromZoneAtr <= 0.35 ||
      (side === 'LONG' ? pd.positionRatioP <= longCutoff : pd.positionRatioP >= shortCutoff) ||
      matchingSweep !== null;

    if (
      (distanceFromZoneAtr <= 0.45 || (recentZoneTouchConfirmed && distanceFromZoneAtr <= 1.65)) &&
      rangeCheck
    ) {
      locationValid = true;
      locationType = 'L1_RETEST';
      entryMethod =
        distanceFromZoneAtr === 0
          ? 'LIMIT_ORDER_IN_ZONE'
          : recentZoneTouchConfirmed && distanceFromZoneAtr > 0.45
            ? 'CONFIRMATION_ENTRY'
            : 'RETEST_ENTRY';
      keyDrivers.push(
        `Location L1 valid at ${targetZone.label} [${roundToAssetTick(targetZone.lower, sym)} - ${roundToAssetTick(targetZone.upper, sym)}] (Score ${targetZone.strength}/100)`
      );
    } else if (distanceFromZoneAtr > regime.chasingThresholdAtr) {
      isChasing = true;
      missingConditions.push(
        `Price is ${distanceFromZoneAtr} ATR away from ${targetZone.label} (chasing limit <= ${regime.chasingThresholdAtr} ATR)`
      );
    } else if (!rangeCheck && inMidRangeChop) {
      missingConditions.push(
        `Mid-range Equilibrium NO-TRADE zone (p=${(pd!.positionRatioP * 100).toFixed(0)}%; wait for discount/premium)`
      );
    } else {
      missingConditions.push(
        `Waiting pullback into ${targetZone.label} (${distanceFromZoneAtr} ATR away)`
      );
    }
  } else {
    missingConditions.push(`No intact unmitigated ${side === 'LONG' ? 'Demand/OB' : 'Supply/OB'} nearby`);
  }

  // L3 Sweep-Reclaim check even if OB was slightly tight
  if (!locationValid && matchingSweep && matchingSweep.sweptTimestamp) {
    const barAge = execCandles.length >= 2
      ? (lastClosed.time - matchingSweep.sweptTimestamp) / Math.max(60, execCandles[1].time - execCandles[0].time)
      : 99;
    if (barAge <= 5 && Math.abs(currentPrice - matchingSweep.price) <= 0.85 * atr14) {
      locationValid = true;
      locationType = 'L3_SWEEP_RECLAIM';
      entryMethod = 'LIQUIDITY_SWEEP_REVERSAL';
      keyDrivers.push(
        `Location L3 valid: ${matchingSweep.type} swept & reclaimed at ${roundToAssetTick(matchingSweep.price, sym)}`
      );
    }
  }

  // L2 Breakout-Retest check
  const recentBos = recentExecEvents.filter(
    (e) =>
      (e.type === 'BOS' || e.type === 'MSS') &&
      ((side === 'LONG' && e.direction === 'BULLISH') ||
        (side === 'SHORT' && e.direction === 'BEARISH'))
  );
  const latestBos = recentBos[recentBos.length - 1];
  if (!locationValid && latestBos) {
    const distToBroken = Math.abs(currentPrice - latestBos.brokenLevel) / atr14;
    const held2Bars =
      side === 'LONG'
        ? lastClosed.close > latestBos.brokenLevel && prevClosed.low >= latestBos.brokenLevel - 0.25 * atr14
        : lastClosed.close < latestBos.brokenLevel && prevClosed.high <= latestBos.brokenLevel + 0.25 * atr14;
    if (distToBroken <= 0.45 && held2Bars) {
      locationValid = true;
      locationType = 'L2_BREAKOUT_RETEST';
      entryMethod = 'BREAKOUT_RETEST';
      keyDrivers.push(
        `Location L2 valid: ${latestBos.type} broken & held above ${roundToAssetTick(latestBos.brokenLevel, sym)}`
      );
    }
  }

  // 3. Closed-Candle Confirmation Trigger (never intra-candle tick!)
  const bullishCandleConfirm =
    lastClosed.close > lastClosed.open &&
    (lastClosed.close - lastClosed.open >= 0.45 * atr14 ||
      lastClosed.close > prevClosed.high ||
      (Math.min(lastClosed.open, lastClosed.close) - lastClosed.low >= 0.6 * atr14));
  const bearishCandleConfirm =
    lastClosed.close < lastClosed.open &&
    (lastClosed.open - lastClosed.close >= 0.45 * atr14 ||
      lastClosed.close < prevClosed.low ||
      (lastClosed.high - Math.max(lastClosed.open, lastClosed.close) >= 0.6 * atr14));

  const recentStructTrigger = recentExecEvents.some(
    (e) =>
      lastClosed.time - e.timestamp <= 3 * Math.max(900, execCandles[1].time - execCandles[0].time) &&
      ((side === 'LONG' && e.direction === 'BULLISH') ||
        (side === 'SHORT' && e.direction === 'BEARISH'))
  );
  const flowAbsorptionTrigger =
    (side === 'LONG' && orderFlow.cvd.absorption === 'BULLISH_ABSORPTION') ||
    (side === 'SHORT' && orderFlow.cvd.absorption === 'BEARISH_ABSORPTION');

  const triggerConfirmed =
    locationValid &&
    ((side === 'LONG' && (bullishCandleConfirm || recentStructTrigger || flowAbsorptionTrigger)) ||
      (side === 'SHORT' && (bearishCandleConfirm || recentStructTrigger || flowAbsorptionTrigger)));

  if (triggerConfirmed) {
    if (entryMethod === 'LIMIT_ORDER_IN_ZONE' || entryMethod === 'RETEST_ENTRY') {
      entryMethod = 'CONFIRMATION_ENTRY';
    }
    keyDrivers.push(`Closed-candle trigger confirmed on ${bundle.activeTimeframe}`);
  } else if (locationValid) {
    missingConditions.push(`Closed ${bundle.activeTimeframe} confirmation candle / BOS / engulfing pending`);
  }

  // 4. Construct Exact Entry Zone, Structural SL, TP1/TP2/TP3, Worst-Edge R:R
  const entryZoneLow = targetZone
    ? roundToAssetTick(targetZone.lower, sym)
    : roundToAssetTick(currentPrice - 0.25 * atr14, sym);
  const entryZoneHigh = targetZone
    ? roundToAssetTick(targetZone.upper, sym)
    : roundToAssetTick(currentPrice + 0.25 * atr14, sym);

  const optimalEntry = roundToAssetTick(
    side === 'LONG'
      ? Math.min(currentPrice, targetZone ? targetZone.midpoint : currentPrice)
      : Math.max(currentPrice, targetZone ? targetZone.midpoint : currentPrice),
    sym
  );
  // Conservative R:R calculation uses worst edge or live price (R27)
  const worstEdgeEntry = roundToAssetTick(
    side === 'LONG'
      ? Math.max(currentPrice, entryZoneHigh)
      : Math.min(currentPrice, entryZoneLow),
    sym
  );

  const slBuffer = Math.max(spec.tickSize * 2, 0.35 * atr14 * (regime.slAtrMultiplier / 1.5));
  const stopLoss = roundToAssetTick(
    side === 'LONG'
      ? (targetZone ? Math.min(targetZone.lower, lastClosed.low) : lastClosed.low) - slBuffer
      : (targetZone ? Math.max(targetZone.upper, lastClosed.high) : lastClosed.high) + slBuffer,
    sym
  );

  const riskPts = Math.abs(worstEdgeEntry - stopLoss);
  const stopWidthOk = riskPts > 0 && riskPts <= 3.0 * atr14;
  if (!stopWidthOk && riskPts > 3.0 * atr14) {
    missingConditions.push(`Structural SL too wide (${(riskPts / atr14).toFixed(2)} ATR > 3.0 ATR cap)`);
  }

  // Structural TP anchors from pools/zones/VP with real R multiples
  const candidateTargets = [
    ...(execSmc?.liquidityPools ?? []).map((p) => p.price),
    ...(smc.byTimeframe['1H']?.liquidityPools ?? []).map((p) => p.price),
    ...(smc.byTimeframe['4H']?.liquidityPools ?? []).map((p) => p.price),
    ...(opposingZone ? [side === 'LONG' ? opposingZone.lower : opposingZone.upper] : []),
  ]
    .filter((lvl) =>
      side === 'LONG' ? lvl > worstEdgeEntry + 0.9 * riskPts : lvl < worstEdgeEntry - 0.9 * riskPts
    )
    .sort((a, b) => (side === 'LONG' ? a - b : b - a));

  const tp1Raw =
    candidateTargets.find((lvl) =>
      side === 'LONG' ? lvl >= worstEdgeEntry + 1.0 * riskPts : lvl <= worstEdgeEntry - 1.0 * riskPts
    ) ?? (side === 'LONG' ? worstEdgeEntry + 1.2 * riskPts : worstEdgeEntry - 1.2 * riskPts);

  const tp2Raw =
    candidateTargets.find((lvl) =>
      side === 'LONG' ? lvl >= worstEdgeEntry + regime.minRRRequired * riskPts : lvl <= worstEdgeEntry - regime.minRRRequired * riskPts
    ) ??
    (side === 'LONG'
      ? worstEdgeEntry + Math.max(regime.minRRRequired, 2.1) * riskPts
      : worstEdgeEntry - Math.max(regime.minRRRequired, 2.1) * riskPts);

  const tp3Raw =
    candidateTargets.find((lvl) =>
      side === 'LONG' ? lvl >= worstEdgeEntry + 3.0 * riskPts : lvl <= worstEdgeEntry - 3.0 * riskPts
    ) ?? (side === 'LONG' ? worstEdgeEntry + 3.2 * riskPts : worstEdgeEntry - 3.2 * riskPts);

  const tp1 = roundToAssetTick(tp1Raw, sym);
  const tp2 = roundToAssetTick(tp2Raw, sym);
  const tp3 = roundToAssetTick(tp3Raw, sym);

  const rrTp1 = riskPts > 0 ? Number((Math.abs(tp1 - worstEdgeEntry) / riskPts).toFixed(2)) : null;
  const rrTp2 = riskPts > 0 ? Number((Math.abs(tp2 - worstEdgeEntry) / riskPts).toFixed(2)) : null;
  const rrTp3 = riskPts > 0 ? Number((Math.abs(tp3 - worstEdgeEntry) / riskPts).toFixed(2)) : null;

  // Overhead / Underfoot Room rule (R17)
  let opposingRoomR: number | null = null;
  if (opposingZone && riskPts > 0) {
    const oppDist =
      side === 'LONG'
        ? Math.max(0, opposingZone.lower - worstEdgeEntry)
        : Math.max(0, worstEdgeEntry - opposingZone.upper);
    opposingRoomR = Number((oppDist / riskPts).toFixed(2));
    if (opposingRoomR < 1.35) {
      missingConditions.push(
        `Insufficient room to opposing ${opposingZone.label} (${opposingRoomR}R < 1.35R min)`
      );
    }
  }

  // 5. Setup Quality Score (0-100): 35% Location + 25% Structure + 15% Trigger + 15% Evidence Lanes + 10% Risk
  let locPts = 8;
  if (locationValid) {
    locPts = Math.min(35, Math.round(22 + (targetZone ? targetZone.strength * 0.13 : 10)));
  } else if (distanceFromZoneAtr !== null && distanceFromZoneAtr <= 1.0) {
    locPts = 18;
  }

  let structPts = 0;
  if (side === 'LONG') {
    if (smc.dailyContext.includes('BULLISH')) structPts += 9;
    else if (smc.dailyContext === 'NEUTRAL') structPts += 4;
    if (smc.bias4H === 'BULLISH') structPts += 8;
    else if (smc.bias4H === 'NEUTRAL') structPts += 3;
    if (smc.setup1H === 'BULLISH') structPts += 5;
    if (smc.trigger15M === 'BULLISH') structPts += 3;
  } else {
    if (smc.dailyContext.includes('BEARISH')) structPts += 9;
    else if (smc.dailyContext === 'NEUTRAL') structPts += 4;
    if (smc.bias4H === 'BEARISH') structPts += 8;
    else if (smc.bias4H === 'NEUTRAL') structPts += 3;
    if (smc.setup1H === 'BEARISH') structPts += 5;
    if (smc.trigger15M === 'BEARISH') structPts += 3;
  }

  const trigPts = triggerConfirmed ? 15 : locationValid ? 7 : 0;

  let lanePts = 7.5;
  let alignedLanesWeight = 0;
  for (const lane of lanes) {
    if (lane.lane === 'TECHNICAL') continue;
    if (lane.weightApplied <= 0) continue;
    if ((side === 'LONG' && lane.bias === 'BULLISH') || (side === 'SHORT' && lane.bias === 'BEARISH')) {
      alignedLanesWeight += lane.weightApplied;
    } else if (
      (side === 'LONG' && lane.bias === 'BEARISH') ||
      (side === 'SHORT' && lane.bias === 'BULLISH')
    ) {
      alignedLanesWeight -= lane.weightApplied;
    }
  }
  lanePts = Math.max(0, Math.min(15, Math.round(7.5 + alignedLanesWeight * 12)));

  let riskPtsScore = 0;
  if (stopWidthOk && (rrTp2 ?? 0) >= regime.minRRRequired) riskPtsScore += 6;
  if (opposingRoomR === null || opposingRoomR >= 1.5) riskPtsScore += 4;

  let qualityScore = Math.round(locPts + structPts + trigPts + lanePts + riskPtsScore);
  // Hard HTF Direction cap: disallowed counter-trend ideas cannot outscore valid direction
  if (!directionAllowed) {
    qualityScore = Math.min(side === 'LONG' && isMarketFalling ? 22 : 35, qualityScore);
  }
  // Hard Location-First cap: if location gate failed, score cannot exceed 39!
  if (!locationValid) qualityScore = Math.min(39, qualityScore);
  // Contradiction check: if chasing or opposing room failed, cap below action threshold
  if (isChasing || (opposingRoomR !== null && opposingRoomR < 1.35)) {
    qualityScore = Math.min(54, qualityScore);
  }

  return {
    directionAllowed,
    qualityScore: Math.max(0, Math.min(100, qualityScore)),
    locationValid,
    locationType,
    distanceFromZoneAtr,
    isChasing,
    triggerConfirmed,
    entryMethod,
    entryZoneLow,
    entryZoneHigh,
    optimalEntry,
    worstEdgeEntry,
    stopLoss,
    tp1,
    tp2,
    tp3,
    rrTp1,
    rrTp2,
    rrTp3,
    opposingRoomR,
    invalidationLevel: stopLoss,
    invalidationCondition:
      side === 'LONG'
        ? `Closed candle below ${stopLoss} breaks demand edge`
        : `Closed candle above ${stopLoss} breaks supply edge`,
    keyDrivers,
    missingConditions,
  };
}

export function evaluateFourLaneDecision(
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport,
  orderFlow: OrderFlowReport,
  newsDigest: LiveNewsDigest | null,
  historicalSampleStats: { sampleSize: number; wins: number } = { sampleSize: 0, wins: 0 }
): MasterDecisionPacket {
  const execTfData =
    bundle.candlesByTf[bundle.activeTimeframe] ??
    bundle.candlesByTf['1H'] ??
    bundle.candlesByTf['15M'];
  const execCandles =
    execTfData?.closedCandles && execTfData.closedCandles.length >= 20
      ? execTfData.closedCandles
      : execTfData?.candles ?? [];

  const regime = classifyMarketRegime(bundle, smc);
  const intermarket = analyzeIntermarketRelationship(bundle, smc);
  const lanes = buildEvidenceLanes(bundle, smc, orderFlow, newsDigest);
  const warnings = [...bundle.warnings, ...orderFlow.warnings];
  const missingData = [...bundle.missingData];

  const vetoLane = lanes.find((l) => l.vetoActive);

  // Insufficient or stale OHLC -> hard WAIT
  if (
    execCandles.length < 20 ||
    execTfData?.meta.status === 'UNAVAILABLE' ||
    bundle.quote.price === null
  ) {
    return {
      id: `${bundle.symbol}-${bundle.activeTimeframe}-${bundle.fetchedAtMs}`,
      symbol: bundle.symbol,
      timeframe: bundle.activeTimeframe,
      verdict: 'WAIT',
      assetPrice: bundle.quote.price,
      change24hPct: bundle.quote.change24hPct,
      rsi14: execTfData?.rsi14 ?? null,
      regime,
      intermarket,
      smcReport: smc,
      orderFlow,
      lanes,
      setupQualityScore: 0,
      longQualityScore: 0,
      shortQualityScore: 0,
      historicalWinRate: null,
      historicalSampleSize: historicalSampleStats.sampleSize,
      calibratedConfidence: 0,
      confidenceBasis:
        historicalSampleStats.sampleSize >= 30
          ? `calibrated (n=${historicalSampleStats.sampleSize})`
          : `unproven (n=${historicalSampleStats.sampleSize})`,
      plan: {
        direction: 'WAIT',
        setupGrade: 'WAIT',
        entryMethod: 'NONE',
        entryZone: { low: null, high: null, optimal: null, worstEdge: null, zoneLabel: 'Unavailable' },
        stopLoss: null,
        stopDistancePts: null,
        stopDistanceAtr: null,
        tp1: null,
        tp2: null,
        tp3: null,
        rrTp1: null,
        rrTp2: null,
        rrTp3: null,
        minRequiredRR: regime.minRRRequired,
        invalidationLevel: null,
        invalidationCondition: 'Waiting for verified OHLC candle stream',
        timeStopCandles: 12,
        distanceFromZoneAtr: null,
        isChasing: false,
        opposingRoomR: null,
        locationValid: false,
        locationType: 'NONE',
        keyDrivers: [],
        missingConditions: ['Sufficient real OHLC candles required before signal evaluation'],
        detailedReasoning:
          'No valid market data available on active timeframe — engine safely holds WAIT rather than synthesizing trades.',
      },
      warnings,
      missingData,
      evaluatedAtMs: bundle.fetchedAtMs,
      evaluatedCandleCloseTime: null,
    };
  }

  const atr14 = execTfData?.atr14 ?? bundle.quote.price * 0.004;
  const longSide = evaluateCandidateSide(
    'LONG',
    bundle,
    smc,
    orderFlow,
    regime,
    lanes,
    execCandles,
    atr14
  );
  const shortSide = evaluateCandidateSide(
    'SHORT',
    bundle,
    smc,
    orderFlow,
    regime,
    lanes,
    execCandles,
    atr14
  );

  const isMarketFalling =
    smc.dailyContext === 'STRONG_BEARISH' ||
    smc.dailyContext === 'BEARISH' ||
    smc.bias4H === 'BEARISH' ||
    smc.htfAllowedDirection === 'SHORT';

  // In a falling market, institutional priority is strictly SHORT (or WAIT for pullback).
  // Long candidate is never prioritized unless its reversal trigger is fully confirmed.
  let primarySide: 'LONG' | 'SHORT';
  if (isMarketFalling && !longSide.triggerConfirmed) {
    primarySide = 'SHORT';
  } else if (
    (smc.dailyContext.includes('BULLISH') || smc.bias4H === 'BULLISH') &&
    !shortSide.triggerConfirmed
  ) {
    primarySide = 'LONG';
  } else {
    primarySide = longSide.qualityScore >= shortSide.qualityScore ? 'LONG' : 'SHORT';
  }
  const cand = primarySide === 'LONG' ? longSide : shortSide;

  let finalVerdict: VerdictDirection = 'WAIT';
  const allMissing = [...cand.missingConditions];

  if (vetoLane?.vetoActive) {
    allMissing.unshift(`BLACKOUT VETO: ${vetoLane.vetoReason}`);
  } else if (
    cand.directionAllowed &&
    cand.locationValid &&
    cand.triggerConfirmed &&
    !cand.isChasing &&
    (cand.rrTp2 ?? 0) >= regime.minRRRequired &&
    (cand.opposingRoomR === null || cand.opposingRoomR >= 1.35) &&
    cand.qualityScore >= 65
  ) {
    finalVerdict = primarySide;
  }

  // Determine Setup Grade & Calibrated Confidence (R30)
  const sq = Math.max(longSide.qualityScore, shortSide.qualityScore);
  let setupGrade: TradePlan['setupGrade'] = 'WAIT';
  if (finalVerdict !== 'WAIT') {
    if (sq >= 82) setupGrade = 'A+';
    else if (sq >= 72) setupGrade = 'A';
    else setupGrade = 'B';
  }

  let historicalWinRate: number | null = null;
  let calibratedConfidence = Math.min(60, sq);
  let confidenceBasis = `unproven (n=${historicalSampleStats.sampleSize})`;

  if (historicalSampleStats.sampleSize >= 30) {
    historicalWinRate = Number(
      ((historicalSampleStats.wins / historicalSampleStats.sampleSize) * 100).toFixed(1)
    );
    calibratedConfidence =
      computeWilsonLowerBoundPct(
        historicalSampleStats.wins,
        historicalSampleStats.sampleSize
      ) ?? Math.min(60, sq);
    confidenceBasis = `calibrated (n=${historicalSampleStats.sampleSize})`;
  }

  const lastBarTime = execCandles[execCandles.length - 1]?.time ?? null;
  const stopDistPts =
    cand.worstEdgeEntry !== null && cand.stopLoss !== null
      ? Number(Math.abs(cand.worstEdgeEntry - cand.stopLoss).toFixed(DEEEPR_ASSET_SPECS[bundle.symbol].decimals))
      : null;

  const targetZoneObj =
    primarySide === 'LONG' ? smc.nearestValidDemand : smc.nearestValidSupply;

  const reasoningText =
    finalVerdict !== 'WAIT'
      ? `${finalVerdict} confirmed (${setupGrade}, SQ ${sq}/100) in ${regime.label}: ${cand.keyDrivers.join(' • ')}. Intermarket: ${intermarket.hinglishSummary} SL ${cand.stopLoss}, TP1 ${cand.tp1} (${cand.rrTp1}R), TP2 ${cand.tp2} (${cand.rrTp2}R).`
      : isMarketFalling && primarySide === 'SHORT' && !cand.locationValid
        ? `HOLDING WAIT (SQ ${sq}/100): Market in Bearish Downtrend (Lower Lows). Longs are strictly forbidden. Waiting for pullback into Supply OB / Retest zone [${cand.entryZoneLow ?? '—'} - ${cand.entryZoneHigh ?? '—'}] for confirmed SHORT. ${intermarket.hinglishSummary}`
        : `HOLDING WAIT (SQ ${sq}/100, Regime: ${regime.label}). Nearest ${primarySide} zone: ${targetZoneObj?.label ?? 'None'}. Missing: ${allMissing.slice(0, 3).join(' | ') || 'Confirming closed-candle trigger'}. ${intermarket.hinglishSummary}`;

  return {
    id: `${bundle.symbol}-${bundle.activeTimeframe}-${lastBarTime ?? bundle.fetchedAtMs}`,
    symbol: bundle.symbol,
    timeframe: bundle.activeTimeframe,
    verdict: finalVerdict,
    assetPrice: bundle.quote.price,
    change24hPct: bundle.quote.change24hPct,
    rsi14: execTfData?.rsi14 ?? null,
    regime,
    intermarket,
    smcReport: smc,
    orderFlow,
    lanes,
    setupQualityScore: sq,
    longQualityScore: longSide.qualityScore,
    shortQualityScore: shortSide.qualityScore,
    historicalWinRate,
    historicalSampleSize: historicalSampleStats.sampleSize,
    calibratedConfidence,
    confidenceBasis,
    plan: {
      direction: finalVerdict,
      setupGrade,
      entryMethod: finalVerdict === 'WAIT' && cand.locationValid ? cand.entryMethod : cand.entryMethod,
      entryZone: {
        low: cand.entryZoneLow,
        high: cand.entryZoneHigh,
        optimal: cand.optimalEntry,
        worstEdge: cand.worstEdgeEntry,
        zoneLabel: targetZoneObj?.label ?? `${bundle.activeTimeframe} Structure Zone`,
      },
      stopLoss: cand.stopLoss,
      stopDistancePts: stopDistPts,
      stopDistanceAtr:
        stopDistPts !== null && atr14 > 0 ? Number((stopDistPts / atr14).toFixed(2)) : null,
      tp1: cand.tp1,
      tp2: cand.tp2,
      tp3: cand.tp3,
      rrTp1: cand.rrTp1,
      rrTp2: cand.rrTp2,
      rrTp3: cand.rrTp3,
      minRequiredRR: regime.minRRRequired,
      invalidationLevel: cand.invalidationLevel,
      invalidationCondition: cand.invalidationCondition,
      timeStopCandles: 12,
      distanceFromZoneAtr: cand.distanceFromZoneAtr,
      isChasing: cand.isChasing,
      opposingRoomR: cand.opposingRoomR,
      locationValid: cand.locationValid,
      locationType: cand.locationType,
      keyDrivers: cand.keyDrivers,
      missingConditions: finalVerdict === 'WAIT' ? allMissing : [],
      detailedReasoning: reasoningText,
    },
    warnings,
    missingData,
    evaluatedAtMs: bundle.fetchedAtMs,
    evaluatedCandleCloseTime: lastBarTime,
  };
}
