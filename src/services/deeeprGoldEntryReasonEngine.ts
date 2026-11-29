/**
 * DEEEPR GOLD ENTRY + REASON ENGINE v2 (XAUUSD LIVE INSTITUTIONAL WHY ENGINE)
 *
 * Strict Institutional Rulebook (DEEEPR v4):
 * R1. Live verified telemetry only (Gold-API Spot, calibrated PAXG MTF candles, Frankfurter ICE DXY/FX,
 *     US Treasury FiscalData, CFTC Disaggregated Gold Futures COT, FXStreet/MarketWatch RSS).
 *     Missing / unobtainable data = null ("—"), zero fake numbers, weight 0.
 * R2. LOCATION FIRST: valid demand/supply/sweep zone first, then HTF direction, closed-candle trigger,
 *     then structural risk. Mid-range equilibrium (0.43 < p < 0.57) = NO TRADE / WAIT.
 * R3. Closed-candle trigger: trigger/BOS/CHoCH valid ONLY on candle close (wick = sweep).
 * R4. Every Entry, SL, TP carries explicit structural Reason + real worst-edge R:R (TP2 >= 2.0R).
 * R5. Trading Modes:
 *     - DAILY_70_80: Intraday 15M/1H expansion targets guided by real 14-day ADR (50–80 pt structural horizon).
 *     - SWING_50_100: Multi-session 1H/4H positional targets toward HTF OB / PWH-PWL (50–100+ pt horizon).
 *     No profit or daily points guarantees; honest walk-forward replay stats shown separately.
 */

import { runWalkForwardBacktest } from './deeepr2/backtestEngine';
import {
  evaluateFourLaneDecision,
  fetchLiveNewsDigest,
  getScheduledUtcMacroWindowStatus,
} from './deeepr2/fourLaneDecisionEngine';
import {
  computeAtr14,
  fetchMultiTimeframeBundle,
  subscribeLiveMarketStream,
} from './deeepr2/marketDataService';
import { analyzeOrderFlow } from './deeepr2/orderFlowEngine';
import { analyzeMultiTimeframeSmc } from './deeepr2/smcStructureEngine';
import {
  BacktestReport,
  DeeeprTimeframe,
  FeedHealthStatus,
  InstitutionalZone,
  LiveNewsDigestSummary,
  LiveNewsHeadlineItem,
  MasterDecisionPacket,
  MultiTimeframeBundle,
  OrderFlowReport,
  SmcMultiTimeframeReport,
} from './deeepr2/types';

export type GoldEntrySetupFamily =
  | 'G1_SWEEP_REVERSAL'
  | 'G2_PULLBACK_CONTINUATION'
  | 'G3_BREAKOUT_RETEST';

export type ZoneGrade = 'A' | 'B' | 'NONE';

export type GoldDirection = 'LONG' | 'SHORT' | 'WAIT';

export type GoldAlignment = 'ALL_ALIGNED' | 'PARTIAL' | 'CONFLICT';

export type DxyAlignment = 'ALIGNED' | 'CONFLICT' | 'ANOMALY';

export type FactLabel = 'REPORTED' | 'DERIVED' | 'ESTIMATED' | 'PUBLISHED_VIEWS' | 'UNAVAILABLE';

export type ConfidenceBadge = 'LOW' | 'MEDIUM' | 'HIGH';

export type GoldTradingMode = 'DAILY_70_80' | 'SWING_50_100';

export interface EntryTranche {
  id: 'E1' | 'E2';
  priceLow: number;
  priceHigh: number;
  weightPct: number;
  reason: string;
}

export interface StopLossPlan {
  price: number;
  distancePts: number;
  distanceAtr: number;
  basis: string;
  reason: string;
}

export interface TakeProfitPlan {
  id: 'TP1' | 'TP2' | 'TP3';
  price: number;
  distancePts: number;
  closePct: number;
  rr: number;
  reason: string;
  trailRule?: string;
}

export interface PositionSizePlan {
  accountBalanceUsd: number;
  riskPct: number;
  riskAmountUsd: number;
  lotSize: number;
  contractValueUsd: number;
  maxAccountRiskPct: number;
}

export interface GoldTradePlan {
  isStandbyArmedOnly: boolean;
  validTillIST: string;
  entries: EntryTranche[];
  avgEntry: number;
  entryWorstEdge: number;
  stop: StopLossPlan;
  tps: TakeProfitPlan[];
  rrTp1: number;
  rrTp2: number;
  rrTp3: number;
  position: PositionSizePlan;
  timeStop: string;
  invalidation: string[];
}

export interface WhyLayerScore {
  name: string;
  category: string;
  score: number; // -2 to +2
  weight: number;
  weightedScore: number;
  lean: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  factLabel: FactLabel;
  source: string;
  asOf: string;
  lag: string;
  reasonSentenceHinglish: string;
}

export interface DxyCrossCheck {
  dxyTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  dxyPrice: number | null;
  dxyChange24hPct: number | null;
  dxy5dChangePct: number | null;
  dxyMa10: number | null;
  dxySource: string;
  dxyKeyLevels: { level: number; type: string }[];
  downsideRoomAtr: number | null;
  upsideRoomAtr: number | null;
  triggersDown: string[];
  triggersUp: string[];
  alignmentWithGold: DxyAlignment;
  invalidationDxyLevel: number | null;
  correlations: {
    xauDxy30d: number | null;
    xauRealYield30d: number | null;
  };
  dxyCanGoDownHinglish: string;
  dxyCanGoUpHinglish: string;
}

export interface LiveCftcGoldCot {
  status: 'LIVE' | 'UNAVAILABLE';
  source: string;
  reportDate: string | null;
  reportWeekLabel: string | null;
  managedMoneyLong: number | null;
  managedMoneyShort: number | null;
  managedMoneyNet: number | null;
  managedMoneyWowDelta: number | null;
  percentile3y: number | null;
  weeksSampled: number;
  swapDealersNet: number | null;
  openInterest: number | null;
  nonReportableLongPct: number | null;
  fetchedAtMs: number;
}

export interface PositionsMap {
  cot: {
    status: 'LIVE' | 'UNAVAILABLE';
    managedMoneyNetContracts: number | null;
    managedMoneyWowDelta: number | null;
    managedMoneyPercentile3y: number | null;
    swapDealersNetContracts: number | null;
    openInterestTotal: number | null;
    dataDate: string;
    lag: string;
    label: FactLabel;
    source: string;
  };
  etf: {
    status: 'UNAVAILABLE';
    gldTonnesChange7d: number | null;
    totalVaultTonnes: number | null;
    weeklyFlowUsd: number | null;
    note: string;
    label: FactLabel;
  };
  options: {
    status: 'UNAVAILABLE';
    putCallRatio: number | null;
    maxPainLevel: number | null;
    bigStrikes: { strike: number; oiContracts: number; type: 'CALL' | 'PUT' }[];
    note: string;
    label: FactLabel;
  };
  bankViews: {
    bank: string;
    date: string;
    priceTarget: number;
    thesis: string;
    source: string;
    label: 'PUBLISHED_VIEWS';
  }[];
  crowd: {
    status: 'LIVE' | 'UNAVAILABLE';
    retailLongPct: number | null;
    percentile: number | null;
    venue: string;
    trapZones: { levelLow: number; levelHigh: number; note: string }[];
    label: FactLabel;
  };
  centralBanks: {
    status: 'UNAVAILABLE';
    netBuyingTrendTonnes: number | null;
    topFacts: string[];
    label: FactLabel;
  };
}

export interface MacroCalendarEventRecord {
  id: string;
  event: string;
  timeIST: string;
  tier: 1 | 2 | 3;
  forecast: string;
  previous: string;
  isInsideNoTradeWindow: boolean;
}

export interface DailyAdrMetrics {
  adr14Pts: number | null;
  todayRangePts: number | null;
  todayHigh: number | null;
  todayLow: number | null;
  remainingRoomPts: number | null;
  atr15m: number | null;
  atr1h: number | null;
  atr4h: number | null;
  captureTargetWindow: string;
}

export interface PriceLadderLevel {
  price: number;
  label: string;
  tf: string;
  kind: 'SUPPLY' | 'DEMAND' | 'CURRENT' | 'EQUILIBRIUM' | 'SL' | 'TP' | 'POOL';
  distancePts: number;
}

export interface MtfStructureSummary {
  tf: DeeeprTimeframe;
  trend: string;
  ema20: number | null;
  ema50: number | null;
  rsi14: number | null;
  atr14: number | null;
  biasDetail: string;
}

export interface MasterGoldEntryOutput {
  asOfIST: string;
  evaluatedAtMs: number;
  asset: 'XAUUSD';
  currentPrice: number;
  change24hPct: number | null;
  isLiveData: boolean;
  feedHealth: 'LIVE' | 'DELAYED' | 'SIMULATED' | 'UNAVAILABLE';
  dataSourceSummary: string;
  priceNote: string | null;
  tradingMode: GoldTradingMode;
  execTimeframe: DeeeprTimeframe;
  session: 'LONDON_OPEN' | 'NY_OPEN' | 'ASIAN_CHOP' | 'OVERLAP' | 'WEEKEND_CLOSED';
  masterVerdict: 'LONG' | 'SHORT' | 'WAIT' | 'ARMED_LONG' | 'ARMED_SHORT';
  adrMetrics: DailyAdrMetrics;
  macroContext: {
    mcxInrPer10g: number | null;
    usdInrRate: number | null;
    eurUsd: number | null;
    usdJpy: number | null;
    goldSilverRatio: number | null;
    usTreasuryYieldPct: number | null;
    sp500Price: number | null;
    sp500ChangePct: number | null;
    globalRegime: string;
  };
  mtfStructure: MtfStructureSummary[];
  priceLadder: PriceLadderLevel[];
  armedLevels: {
    longLevel: number | null;
    longCondition: string;
    shortLevel: number | null;
    shortCondition: string;
  };
  location: {
    htfBias: 'BULLISH' | 'BEARISH' | 'RANGE';
    rangeLow: number;
    rangeHigh: number;
    rangePositionP: number;
    zoneGrade: ZoneGrade;
    zone: {
      low: number;
      high: number;
      types: string[];
      status: 'FRESH' | 'TESTED' | 'MITIGATED' | 'BROKEN';
      tf: string;
    } | null;
    roomToOpposingR: number;
    isMidRangeNoTrade: boolean;
  };
  setup: {
    family: GoldEntrySetupFamily;
    direction: 'LONG' | 'SHORT' | 'WAIT';
    trigger: {
      tf: string;
      condition: string;
      closedCandleConfirmed: boolean;
    };
  };
  plan: GoldTradePlan | null;
  why: {
    longScore: number;
    shortScore: number;
    activeScore: number;
    alignment: GoldAlignment;
    layers: Record<string, WhyLayerScore>;
    reasonsFor: string[];
    reasonsAgainst: string[];
    whatCouldGoWrong: string[];
  };
  dxyCheck: DxyCrossCheck;
  positionsMap: PositionsMap;
  liveNews: {
    status: FeedHealthStatus;
    source: string;
    headlines: LiveNewsHeadlineItem[];
  };
  events: {
    next24h: MacroCalendarEventRecord[];
    noTradeWindows: string[];
    fridayWeekendRiskActive: boolean;
    blackoutActive: boolean;
    blackoutLabel: string | null;
  };
  walkForwardProof: {
    barsTested: number;
    sampleSize: number;
    wins: number;
    losses: number;
    winRatePct: number | null;
    profitFactor: number | null;
    avgR: number | null;
    netReturnPct: number | null;
    statusMessage: string;
  } | null;
  confidence: ConfidenceBadge;
  confidenceBasis: string;
  hinglishReportSections: {
    bottomLine: string;
    entryKahanAurKyun: string;
    stopLossKahanAurKyun: string;
    tpsKahanAurKyun: string;
    kyunDirectionChain: string;
    dxyKyaKarSaktaHai: string;
    positionsKahanOpenHain: string;
    eventsFilter: string;
    oppositeSideCase: string;
    invalidationAurRisks: string;
    dataKiKami: string;
  };
  warnings: string[];
  missingData: string[];
  disclaimer: string;
}

// Re-export live streaming helper so component uses one canonical Gold stream
export {
  evaluateFourLaneDecision,
  fetchLiveNewsDigest,
  fetchMultiTimeframeBundle,
  runWalkForwardBacktest,
  subscribeLiveMarketStream,
  analyzeMultiTimeframeSmc,
  analyzeOrderFlow,
};

// ============================================================================
// 1. LIVE CFTC DISAGGREGATED GOLD COT FETCHER (Direct Official CORS API)
// ============================================================================

let cftcCache: { data: LiveCftcGoldCot; fetchedAtMs: number } | null = null;
const CFTC_CACHE_TTL_MS = 10 * 60 * 1000;

export async function fetchLiveCftcGoldCot(forceRefresh: boolean = false): Promise<LiveCftcGoldCot> {
  if (!forceRefresh && cftcCache && Date.now() - cftcCache.fetchedAtMs < CFTC_CACHE_TTL_MS) {
    return cftcCache.data;
  }

  try {
    const url =
      'https://publicreporting.cftc.gov/resource/72hh-3qpy.json?cftc_contract_market_code=088691&%24limit=156&%24order=report_date_as_yyyy_mm_dd+DESC';
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()) as Array<Record<string, string>>;
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty CFTC response');

    const cur = rows[0];
    const prev = rows[1];

    const mmLong = Number(cur.m_money_positions_long_all);
    const mmShort = Number(cur.m_money_positions_short_all);
    const mmNet = Number.isFinite(mmLong) && Number.isFinite(mmShort) ? mmLong - mmShort : null;

    const prevMmLong = prev ? Number(prev.m_money_positions_long_all) : NaN;
    const prevMmShort = prev ? Number(prev.m_money_positions_short_all) : NaN;
    const prevMmNet =
      Number.isFinite(prevMmLong) && Number.isFinite(prevMmShort) ? prevMmLong - prevMmShort : null;

    const nets = rows
      .map((r) => Number(r.m_money_positions_long_all) - Number(r.m_money_positions_short_all))
      .filter((v) => Number.isFinite(v));

    const percentile3y =
      mmNet !== null && nets.length > 0
        ? Math.round((nets.filter((n) => n <= mmNet).length / nets.length) * 100)
        : null;

    const swapLong = Number(cur.swap_positions_long_all);
    const swapShort = Number(cur.swap__positions_short_all);
    const swapDealersNet =
      Number.isFinite(swapLong) && Number.isFinite(swapShort) ? swapLong - swapShort : null;

    const openInterest = Number.isFinite(Number(cur.open_interest_all))
      ? Number(cur.open_interest_all)
      : null;

    const nonRepLong = Number(cur.nonrept_positions_long_all);
    const nonRepShort = Number(cur.nonrept_positions_short_all);
    const nonReportableLongPct =
      Number.isFinite(nonRepLong) && Number.isFinite(nonRepShort) && nonRepLong + nonRepShort > 0
        ? Math.round((nonRepLong / (nonRepLong + nonRepShort)) * 100)
        : null;

    const data: LiveCftcGoldCot = {
      status: 'LIVE',
      source: 'CFTC Public Reporting API (Disaggregated COMEX Gold #088691)',
      reportDate: typeof cur.report_date_as_yyyy_mm_dd === 'string' ? cur.report_date_as_yyyy_mm_dd.slice(0, 10) : null,
      reportWeekLabel: cur.yyyy_report_week_ww ?? null,
      managedMoneyLong: Number.isFinite(mmLong) ? mmLong : null,
      managedMoneyShort: Number.isFinite(mmShort) ? mmShort : null,
      managedMoneyNet: mmNet,
      managedMoneyWowDelta: mmNet !== null && prevMmNet !== null ? mmNet - prevMmNet : null,
      percentile3y,
      weeksSampled: nets.length,
      swapDealersNet,
      openInterest,
      nonReportableLongPct,
      fetchedAtMs: Date.now(),
    };
    cftcCache = { data, fetchedAtMs: Date.now() };
    return data;
  } catch {
    return {
      status: 'UNAVAILABLE',
      source: 'CFTC Public Reporting API (Unavailable)',
      reportDate: null,
      reportWeekLabel: null,
      managedMoneyLong: null,
      managedMoneyShort: null,
      managedMoneyNet: null,
      managedMoneyWowDelta: null,
      percentile3y: null,
      weeksSampled: 0,
      swapDealersNet: null,
      openInterest: null,
      nonReportableLongPct: null,
      fetchedAtMs: Date.now(),
    };
  }
}

// ============================================================================
// 2. CORE HELPER CALCULATIONS (RR Worst Edge, Range P, Position Sizing, Session)
// ============================================================================

export function calculateWorstEdgeRr(
  direction: 'LONG' | 'SHORT',
  entryZone: [number, number],
  sl: number,
  tp: number
): number {
  if (direction === 'SHORT') {
    const worstEdge = Math.min(entryZone[0], entryZone[1]);
    const risk = sl - worstEdge;
    const reward = worstEdge - tp;
    if (risk <= 0 || reward <= 0) return 0;
    return +(reward / risk).toFixed(2);
  }
  const worstEdge = Math.max(entryZone[0], entryZone[1]);
  const risk = worstEdge - sl;
  const reward = tp - worstEdge;
  if (risk <= 0 || reward <= 0) return 0;
  return +(reward / risk).toFixed(2);
}

export function calculateRangePositionP(price: number, rangeLow: number, rangeHigh: number): number {
  if (rangeHigh <= rangeLow) return 0.5;
  const p = (price - rangeLow) / (rangeHigh - rangeLow);
  return +Math.max(0, Math.min(1, p)).toFixed(2);
}

export function classifyZoneGrade(confluentTypeCount: number): ZoneGrade {
  if (confluentTypeCount >= 3) return 'A';
  if (confluentTypeCount >= 2) return 'B';
  return 'NONE';
}

export function calculatePositionSize(
  accountBalanceUsd: number,
  riskPct: number,
  stopDistancePts: number,
  currentPrice: number,
  contractMultiplier: number = 100
): { riskAmountUsd: number; lotSize: number; contractValueUsd: number } {
  const riskAmountUsd = +(accountBalanceUsd * (riskPct / 100)).toFixed(2);
  if (stopDistancePts <= 0 || currentPrice <= 0) {
    return { riskAmountUsd, lotSize: 0, contractValueUsd: 0 };
  }
  const rawLotSize = riskAmountUsd / (stopDistancePts * contractMultiplier);
  const lotSize = +Math.max(0.01, Math.min(50, Math.floor(rawLotSize * 100) / 100)).toFixed(2);
  const contractValueUsd = +(lotSize * contractMultiplier * currentPrice).toFixed(0);
  return { riskAmountUsd, lotSize, contractValueUsd };
}

export function detectGoldTradingSession(nowMs: number = Date.now()): MasterGoldEntryOutput['session'] {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const hour = d.getUTCHours();
  // Spot Gold closed roughly Friday 22:00 UTC -> Sunday 22:00 UTC
  if (day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 22)) {
    return 'WEEKEND_CLOSED';
  }
  if (hour >= 12 && hour < 16) return 'OVERLAP';
  if (hour >= 7 && hour < 12) return 'LONDON_OPEN';
  if (hour >= 16 && hour < 21) return 'NY_OPEN';
  return 'ASIAN_CHOP';
}

// ============================================================================
// 3. DXY CROSS-CHECK (DYNAMIC LIVE BASKET LEVELS)
// ============================================================================

export function evaluateDxyCrossCheck(
  goldDirection: GoldDirection,
  dxyPrice: number | null,
  dxyTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL',
  usRealYield: number | null,
  options?: {
    dxyChange24hPct?: number | null;
    dxy5dChangePct?: number | null;
    dxyMa10?: number | null;
    dxySource?: string;
  }
): DxyCrossCheck {
  const dxyChg = options?.dxyChange24hPct ?? null;
  const dxy5d = options?.dxy5dChangePct ?? null;
  const dxyMa10 = options?.dxyMa10 ?? null;
  const dxySource = options?.dxySource ?? 'Frankfurter ICE DXY FX Basket';

  // Anchor dynamic support/resistance around 10D MA or spot rather than static constants
  const anchor = dxyMa10 ?? dxyPrice ?? 100;
  const dxyResistance = +(anchor * 1.0085).toFixed(2);
  const dxyPivot = +anchor.toFixed(2);
  const dxySupport = +(anchor * 0.9915).toFixed(2);

  const downsideRoomAtr =
    dxyPrice !== null ? +Math.max(0, (dxyPrice - dxySupport) / Math.max(0.25, anchor * 0.0045)).toFixed(1) : null;
  const upsideRoomAtr =
    dxyPrice !== null ? +Math.max(0, (dxyResistance - dxyPrice) / Math.max(0.25, anchor * 0.0045)).toFixed(1) : null;

  const highYield = usRealYield !== null && usRealYield >= 4.4;
  let alignmentWithGold: DxyAlignment = 'ALIGNED';

  if (goldDirection === 'LONG') {
    if (dxyTrend === 'BULLISH' && highYield) alignmentWithGold = 'CONFLICT';
    else if (dxyTrend === 'BULLISH') alignmentWithGold = 'ANOMALY';
    else alignmentWithGold = 'ALIGNED';
  } else if (goldDirection === 'SHORT') {
    if (dxyTrend === 'BEARISH') alignmentWithGold = 'CONFLICT';
    else alignmentWithGold = 'ALIGNED';
  } else if (dxyTrend === 'BULLISH' && !highYield) {
    alignmentWithGold = 'ANOMALY';
  }

  const triggersDown = [
    `DXY break below dynamic 10D MA (${dxyPivot}) & 21D support (${dxySupport})`,
    'US inflation/jobs data softer than consensus pulling Treasury yields lower',
    'EUR/USD & USD/JPY reversal strengthening non-USD basket currencies',
  ];
  const triggersUp = [
    `DXY breakout above dynamic ceiling (${dxyResistance}) on 4H candle close`,
    'Hot US CPI/NFP or hawkish Fed tone pushing Treasury yields higher',
    'Risk-off liquidity scramble driving defensive USD inflows',
  ];

  const dxyLabel = dxyPrice !== null ? dxyPrice.toFixed(2) : '—';
  const chgLabel = dxyChg !== null ? `${dxyChg >= 0 ? '+' : ''}${dxyChg.toFixed(2)}%` : '—';

  const dxyCanGoDownHinglish =
    dxyPrice !== null
      ? `DXY abhi ${dxyLabel} (${chgLabel} 1D) par hai; neeche support ${dxySupport} tak ~${downsideRoomAtr ?? '—'} ATR room hai. Dollar kamzor hone se Gold buying ko mazboot tailwind milta hai.`
      : 'DXY live feed abhi unavailable hai — live basket sync hone dein.';

  const dxyCanGoUpHinglish =
    dxyPrice !== null
      ? `DXY upar resistance ${dxyResistance} tak ~${upsideRoomAtr ?? '—'} ATR room rakhta hai. Agar DXY ${dxyResistance} ke upar 4H close de, to Gold Long thesis invalidate ho sakta hai.`
      : 'DXY upside invalidation threshold live feed load hone par calculate hoga.';

  return {
    dxyTrend,
    dxyPrice,
    dxyChange24hPct: dxyChg,
    dxy5dChangePct: dxy5d,
    dxyMa10,
    dxySource,
    dxyKeyLevels: [
      { level: dxyResistance, type: 'Dynamic 10D Basket Upper Ceiling' },
      { level: dxyPivot, type: '10-Day FX Basket Moving Pivot' },
      { level: dxySupport, type: 'Dynamic 10D Basket Demand Floor' },
    ],
    downsideRoomAtr,
    upsideRoomAtr,
    triggersDown,
    triggersUp,
    alignmentWithGold,
    invalidationDxyLevel: dxyResistance,
    correlations: {
      xauDxy30d: null, // Reported honestly as null unless 30D aligned daily DXY series computed
      xauRealYield30d: null,
    },
    dxyCanGoDownHinglish,
    dxyCanGoUpHinglish,
  };
}

// ============================================================================
// 4. LIFECYCLE GUARD (ANTI-FLIP & STOP COOLDOWN)
// ============================================================================

export function validateGoldLifecycleTransition(
  currentVerdict: 'LONG' | 'SHORT' | 'WAIT' | 'ARMED_LONG' | 'ARMED_SHORT',
  newCandidateVerdict: 'LONG' | 'SHORT' | 'WAIT' | 'ARMED_LONG' | 'ARMED_SHORT',
  candlesSinceStopHit?: number
): {
  allowed: boolean;
  verdict: 'LONG' | 'SHORT' | 'WAIT' | 'ARMED_LONG' | 'ARMED_SHORT';
  reason: string;
} {
  if (candlesSinceStopHit !== undefined && candlesSinceStopHit < 4) {
    return {
      allowed: false,
      verdict: 'WAIT',
      reason: `STOP_HIT_COOLDOWN: Only ${candlesSinceStopHit}/4 candles elapsed since stop-loss. Cooldown active.`,
    };
  }
  if (
    (currentVerdict === 'LONG' && newCandidateVerdict === 'SHORT') ||
    (currentVerdict === 'SHORT' && newCandidateVerdict === 'LONG')
  ) {
    return {
      allowed: false,
      verdict: 'WAIT',
      reason:
        'DIRECT_FLIP_FORBIDDEN: Must transition through WAIT and establish fresh closed-candle zone confirmation.',
    };
  }
  return { allowed: true, verdict: newCandidateVerdict, reason: 'VALID_TRANSITION' };
}

// ============================================================================
// 5. LIVE INSTITUTIONAL GOLD REASON + 50–100 PT MODE ENGINE
// ============================================================================

export interface LiveGoldEngineInput {
  bundle: MultiTimeframeBundle;
  smc: SmcMultiTimeframeReport;
  flow: OrderFlowReport;
  masterDecision: MasterDecisionPacket;
  cftcCot: LiveCftcGoldCot;
  newsDigest: LiveNewsDigestSummary | null;
  tradingMode: GoldTradingMode;
  accountBalanceUsd: number;
  riskPct: number;
  hasManualBlackout?: boolean;
  walkForwardReport?: BacktestReport | null;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function pickNearestBarrierPrice(
  zones: InstitutionalZone[],
  fromPrice: number,
  direction: 'LONG' | 'SHORT'
): number | null {
  const candidates = zones
    .filter((z) => z.status === 'UNTESTED' && z.mitigationPct < 45 && z.strength >= 52)
    .filter((z) => (direction === 'LONG' ? z.lower > fromPrice : z.upper < fromPrice))
    .sort((a, b) =>
      direction === 'LONG' ? a.lower - b.lower : b.upper - a.upper
    );
  if (candidates.length === 0) return null;
  return direction === 'LONG' ? candidates[0].lower : candidates[0].upper;
}

export function buildLiveGoldReasonOutput(input: LiveGoldEngineInput): MasterGoldEntryOutput {
  const {
    bundle,
    smc,
    masterDecision,
    cftcCot,
    newsDigest,
    tradingMode,
    accountBalanceUsd,
    riskPct,
    hasManualBlackout,
    walkForwardReport,
  } = input;

  const execTf = bundle.activeTimeframe;
  const macro = bundle.macro;
  const d1 = bundle.candlesByTf['1D'];
  const h4 = bundle.candlesByTf['4H'];
  const h1 = bundle.candlesByTf['1H'];
  const m15 = bundle.candlesByTf['15M'];

  const fallbackCandleClose =
    m15?.candles[m15.candles.length - 1]?.close ??
    h1?.candles[h1.candles.length - 1]?.close ??
    h4?.candles[h4.candles.length - 1]?.close ??
    0;
  const currentPrice = round2(bundle.quote.price ?? fallbackCandleClose);

  const atr15m =
    m15?.atr14 ?? (m15 ? computeAtr14(m15.closedCandles) : null) ?? round2(currentPrice * 0.0022);
  const atr1h =
    h1?.atr14 ?? (h1 ? computeAtr14(h1.closedCandles) : null) ?? round2(currentPrice * 0.0045);
  const atr4h =
    h4?.atr14 ?? (h4 ? computeAtr14(h4.closedCandles) : null) ?? round2(atr1h * 1.9);

  // Real 14-day ADR from Daily candles
  const d1Closed = (d1?.closedCandles ?? []).slice(-14);
  const adr14Pts =
    d1Closed.length >= 3
      ? round2(d1Closed.reduce((s, c) => s + (c.high - c.low), 0) / d1Closed.length)
      : null;
  const latestDailyBar = d1?.candles[d1.candles.length - 1] ?? null;
  const todayHigh = latestDailyBar ? round2(latestDailyBar.high) : null;
  const todayLow = latestDailyBar ? round2(latestDailyBar.low) : null;
  const todayRangePts =
    todayHigh !== null && todayLow !== null ? round2(todayHigh - todayLow) : null;
  const remainingRoomPts =
    adr14Pts !== null && todayRangePts !== null ? round2(Math.max(0, adr14Pts - todayRangePts)) : null;

  const execSmc = smc.byTimeframe[execTf] ?? smc.byTimeframe['1H'];
  const rangeLow = round2(execSmc?.premiumDiscount?.rangeLow ?? currentPrice - atr1h * 2.5);
  const rangeHigh = round2(execSmc?.premiumDiscount?.rangeHigh ?? currentPrice + atr1h * 2.5);
  const rangePositionP = execSmc?.premiumDiscount?.positionRatioP ?? calculateRangePositionP(currentPrice, rangeLow, rangeHigh);
  const isMidRange =
    !masterDecision.plan.locationValid && rangePositionP > 0.43 && rangePositionP < 0.57;

  const session = detectGoldTradingSession(bundle.fetchedAtMs);
  const calendarWindow = getScheduledUtcMacroWindowStatus(bundle.fetchedAtMs);
  const blackoutActive = Boolean(hasManualBlackout || calendarWindow.blackoutActive);

  // Map Master Arbiter verdict cleanly
  let masterVerdict: MasterGoldEntryOutput['masterVerdict'] = 'WAIT';
  if (blackoutActive) {
    masterVerdict = 'WAIT';
  } else if (masterDecision.armedState === 'LONG') {
    masterVerdict = 'LONG';
  } else if (masterDecision.armedState === 'SHORT') {
    masterVerdict = 'SHORT';
  } else if (masterDecision.armedState === 'ARMED-LONG') {
    masterVerdict = 'ARMED_LONG';
  } else if (masterDecision.armedState === 'ARMED-SHORT') {
    masterVerdict = 'ARMED_SHORT';
  }

  const direction: GoldDirection =
    masterVerdict === 'LONG' || masterVerdict === 'ARMED_LONG'
      ? 'LONG'
      : masterVerdict === 'SHORT' || masterVerdict === 'ARMED_SHORT'
        ? 'SHORT'
        : 'WAIT';

  const setupFamily: GoldEntrySetupFamily =
    masterDecision.plan.locationType === 'L3_SWEEP_RECLAIM'
      ? 'G1_SWEEP_REVERSAL'
      : masterDecision.plan.locationType === 'L2_BREAKOUT_RETEST'
        ? 'G3_BREAKOUT_RETEST'
        : 'G2_PULLBACK_CONTINUATION';

  const activeZone =
    direction === 'SHORT' ? smc.nearestValidSupply : smc.nearestValidDemand ?? smc.nearestValidSupply;

  const zoneGrade: ZoneGrade = activeZone
    ? activeZone.strength >= 68
      ? 'A'
      : activeZone.strength >= 48
        ? 'B'
        : 'NONE'
    : 'NONE';

  // DXY Trend + Cross Check from live Frankfurter FX basket
  const dxyChg = macro.dxyChangePct ?? null;
  const dxyMa10 = macro.dxyMa10 ?? null;
  const dxyTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    dxyChg !== null && (dxyChg >= 0.18 || (macro.dxyPrice !== null && dxyMa10 !== null && macro.dxyPrice > dxyMa10 * 1.003))
      ? 'BULLISH'
      : dxyChg !== null && (dxyChg <= -0.18 || (macro.dxyPrice !== null && dxyMa10 !== null && macro.dxyPrice < dxyMa10 * 0.997))
        ? 'BEARISH'
        : 'NEUTRAL';

  const yieldVal = macro.us10yYield ?? macro.usTreasuryAvgRatePct ?? null;
  const dxyCheck = evaluateDxyCrossCheck(direction, macro.dxyPrice, dxyTrend, yieldVal, {
    dxyChange24hPct: macro.dxyChangePct,
    dxy5dChangePct: macro.dxy5dChangePct,
    dxyMa10: macro.dxyMa10,
    dxySource: macro.dxyMeta.source,
  });

  // Live Today IST Date
  const todayDateStr = new Date(bundle.fetchedAtMs).toISOString().slice(0, 10);

  // Build Honest Real 8-Layer Why Breakdown
  const newsItems = newsDigest?.headlines ?? [];
  const bullNews = newsItems.filter((n) => n.sentimentHint === 'BULLISH').length;
  const bearNews = newsItems.filter((n) => n.sentimentHint === 'BEARISH').length;

  const l1Score =
    yieldVal === null
      ? 0
      : yieldVal >= 4.45
        ? -1.2
        : yieldVal <= 3.85
          ? 1.4
          : 0.4;
  const l2Score =
    dxyTrend === 'BEARISH' ? 1.6 : dxyTrend === 'BULLISH' ? -1.5 : 0;
  const l3Score = blackoutActive
    ? -1.8
    : newsItems.length === 0
      ? 0
      : bullNews > bearNews
        ? 1.1
        : bearNews > bullNews
          ? -1.1
          : 0.2;
  const cotPct = cftcCot.percentile3y;
  const l4Score =
    cotPct === null ? 0 : cotPct >= 85 ? -0.9 : cotPct <= 35 ? 1.3 : 0.4;
  const l5Score = 0; // SPDR GLD / COMEX vault daily feed unavailable in unauth browser -> 0 weight
  const ratio = macro.goldSilverRatio ?? null;
  const l6Score = ratio !== null && ratio >= 80 ? 0.9 : ratio !== null ? 0.3 : 0;
  const retailPct = cftcCot.nonReportableLongPct;
  const l7Score =
    retailPct === null ? 0 : retailPct >= 75 ? -1.1 : retailPct <= 35 ? 1.2 : 0.1;
  const l8Score =
    masterDecision.verdict === 'LONG' || masterVerdict === 'ARMED_LONG'
      ? 1.8
      : masterDecision.verdict === 'SHORT' || masterVerdict === 'ARMED_SHORT'
        ? -1.8
        : 0;

  const layers: Record<string, WhyLayerScore> = {
    L1_Macro_Fed: {
      name: '1. US Yields & Equity Regime',
      category: 'MACRO',
      score: l1Score,
      weight: yieldVal !== null ? 20 : 0,
      weightedScore: +(l1Score * (yieldVal !== null ? 10 : 0)).toFixed(1),
      lean: l1Score > 0.3 ? 'BULLISH' : l1Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: yieldVal !== null ? 'REPORTED' : 'UNAVAILABLE',
      source: macro.us10yMeta.source || 'US Treasury FiscalData / Yahoo',
      asOf: todayDateStr,
      lag: 'Live / Daily Treasury',
      reasonSentenceHinglish:
        yieldVal !== null
          ? `US Yield/Rate ${yieldVal.toFixed(2)}%${macro.sp500Price ? ` • S&P500 ${macro.sp500Price.toFixed(0)} (${(macro.sp500ChangePct ?? 0) >= 0 ? '+' : ''}${macro.sp500ChangePct ?? 0}%)` : ''}.`
          : 'Live US 10Y Treasury yield feed abhi connect ho raha hai (0 weight applied).',
    },
    L2_Dxy_Yields: {
      name: '2. ICE DXY Basket (Inverse Driver)',
      category: 'INTERMARKET',
      score: l2Score,
      weight: macro.dxyPrice !== null ? 25 : 0,
      weightedScore: +(l2Score * (macro.dxyPrice !== null ? 12.5 : 0)).toFixed(1),
      lean: l2Score > 0.3 ? 'BULLISH' : l2Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: macro.dxyPrice !== null ? 'DERIVED' : 'UNAVAILABLE',
      source: macro.dxyMeta.source,
      asOf: todayDateStr,
      lag: 'Daily FX Basket + MA10',
      reasonSentenceHinglish: masterDecision.intermarket.hinglishSummary,
    },
    L3_News_Events: {
      name: '3. Live Gold News & Blackout Check',
      category: 'CALENDAR',
      score: l3Score,
      weight: newsItems.length > 0 || blackoutActive ? 15 : 0,
      weightedScore: +(l3Score * 7.5).toFixed(1),
      lean: l3Score > 0.3 ? 'BULLISH' : l3Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: newsItems.length > 0 ? 'REPORTED' : 'UNAVAILABLE',
      source: newsDigest?.source ?? 'FXStreet / MarketWatch / Investing RSS',
      asOf: todayDateStr,
      lag: 'Live Headlines Wire',
      reasonSentenceHinglish: blackoutActive
        ? `BLACKOUT ACTIVE: ${calendarWindow.windowLabel ?? 'Manual Tier-1 Window'} — naye entries blocked.`
        : newsItems.length > 0
          ? `${newsItems.length} live macro headlines active (Bullish: ${bullNews}, Bearish: ${bearNews}). Top: "${newsItems[0].title}".`
          : 'Live RSS headlines fetch pending (news bias excluded from weight).',
    },
    L4_COT_Positioning: {
      name: '4. CFTC Gold Managed Money COT',
      category: 'POSITIONING',
      score: l4Score,
      weight: cftcCot.status === 'LIVE' ? 15 : 0,
      weightedScore: +(l4Score * (cftcCot.status === 'LIVE' ? 7.5 : 0)).toFixed(1),
      lean: l4Score > 0.3 ? 'BULLISH' : l4Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: cftcCot.status === 'LIVE' ? 'REPORTED' : 'UNAVAILABLE',
      source: cftcCot.source,
      asOf: cftcCot.reportDate ?? '—',
      lag: 'Weekly CFTC Filing (Tuesday Cutoff)',
      reasonSentenceHinglish:
        cftcCot.status === 'LIVE' && cftcCot.managedMoneyNet !== null
          ? `Managed Money Net Long ${cftcCot.managedMoneyNet.toLocaleString()} contracts (WoW ${cftcCot.managedMoneyWowDelta !== null ? `${cftcCot.managedMoneyWowDelta >= 0 ? '+' : ''}${cftcCot.managedMoneyWowDelta.toLocaleString()}` : '—'}) — ${cftcCot.weeksSampled}W me ${cftcCot.percentile3y}th percentile par hai.`
          : 'Official CFTC COMEX Gold COT feed unavailable (0 weight applied).',
    },
    L5_Institutions_Banks: {
      name: '5. SPDR GLD / COMEX Vaults',
      category: 'INSTITUTIONAL',
      score: l5Score,
      weight: 0,
      weightedScore: 0,
      lean: 'NEUTRAL',
      factLabel: 'UNAVAILABLE',
      source: 'SPDR Gold Shares / CME (No public browser CORS feed)',
      asOf: '—',
      lag: 'Manual Verification Needed',
      reasonSentenceHinglish:
        'Live SPDR GLD tonnes / COMEX vault public JSON browser se unauthenticated fetch ke liye uplabdh nahi hai — zero fake numbers show kiye gaye hain (weight 0).',
    },
    L6_Central_Banks: {
      name: '6. Global FX, Gold/Silver & MCX Parity',
      category: 'GLOBAL_WORLD',
      score: l6Score,
      weight: macro.usdInr !== null || ratio !== null ? 10 : 0,
      weightedScore: +(l6Score * 5).toFixed(1),
      lean: l6Score > 0.3 ? 'BULLISH' : 'NEUTRAL',
      factLabel: 'DERIVED',
      source: 'Gold-API + Frankfurter Global FX',
      asOf: todayDateStr,
      lag: 'Realtime / Daily FX',
      reasonSentenceHinglish:
        masterDecision.globalWorld?.hinglishSummary ??
        `Gold/Silver Ratio ${ratio ?? '—'}x | USD/INR ${macro.usdInr ?? '—'}`,
    },
    L7_Retail_Crowd: {
      name: '7. CFTC Non-Reportable Retail Split',
      category: 'CROWD',
      score: l7Score,
      weight: retailPct !== null ? 10 : 0,
      weightedScore: +(l7Score * (retailPct !== null ? 5 : 0)).toFixed(1),
      lean: l7Score > 0.3 ? 'BULLISH' : l7Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: retailPct !== null ? 'REPORTED' : 'UNAVAILABLE',
      source: 'CFTC Non-Reportable Speculators (#088691)',
      asOf: cftcCot.reportDate ?? '—',
      lag: 'Weekly CFTC Filing',
      reasonSentenceHinglish:
        retailPct !== null
          ? `Small non-reportable speculators ${retailPct}% Long / ${100 - retailPct}% Short hain.${retailPct >= 75 ? ' Crowded retail long par flush risk dhyan rakhein.' : ' Positioning balanced range me hai.'}`
          : 'CFTC Non-Reportable sentiment data unavailable (weight 0).',
    },
    L8_Technical_Location: {
      name: `8. ${execTf} Location, SMC & Trigger`,
      category: 'TECHNICAL',
      score: l8Score,
      weight: 30,
      weightedScore: +(l8Score * 15).toFixed(1),
      lean: l8Score > 0.3 ? 'BULLISH' : l8Score < -0.3 ? 'BEARISH' : 'NEUTRAL',
      factLabel: 'DERIVED',
      source: `${bundle.quote.meta.source} + Multi-TF SMC`,
      asOf: new Date(bundle.fetchedAtMs).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST',
      lag: bundle.quote.meta.status,
      reasonSentenceHinglish:
        masterDecision.plan.logicBreakdown?.locationReason ??
        masterDecision.plan.detailedReasoning,
    },
  };

  // Build Mode-Adjusted Structural Execution Plan (for ACTIVE LONG/SHORT or ARMED STANDBY preview)
  let plan: GoldTradePlan | null = null;
  if (direction !== 'WAIT') {
    const isLong = direction === 'LONG';
    const basePlan = masterDecision.plan;
    const rawZoneLow = basePlan.entryZone.low ?? round2(currentPrice - atr15m * 0.45);
    const rawZoneHigh = basePlan.entryZone.high ?? round2(currentPrice + atr15m * 0.45);
    const orderedLow = Math.min(rawZoneLow, rawZoneHigh);
    const orderedHigh = Math.max(rawZoneLow, rawZoneHigh);

    const e1Low = round2(isLong ? Math.max(orderedLow, orderedHigh - (orderedHigh - orderedLow) * 0.45) : orderedLow);
    const e1High = round2(isLong ? orderedHigh : Math.min(orderedHigh, orderedLow + (orderedHigh - orderedLow) * 0.45));
    const e2Low = round2(orderedLow);
    const e2High = round2(isLong ? e1Low : orderedHigh);

    const worstEdge = isLong ? e1High : e1Low;
    const avgEntry = round2((e1Low + e1High + e2Low + e2High) / 4);

    // Structural Stop Loss (capped within 3x execution ATR and >= 10 pts minimum structural noise floor)
    const fallbackSl = isLong
      ? round2(orderedLow - Math.max(atr15m * 1.15, 11))
      : round2(orderedHigh + Math.max(atr15m * 1.15, 11));
    let slPrice = basePlan.stopLoss ?? fallbackSl;
    const rawSlDist = Math.abs(worstEdge - slPrice);
    const minSl = tradingMode === 'SWING_50_100' ? Math.max(14, atr1h * 0.85) : Math.max(10, atr15m * 1.1);
    const maxSl = tradingMode === 'SWING_50_100' ? Math.min(38, atr1h * 2.6) : Math.min(28, Math.max(atr15m * 3.0, 22));
    if (rawSlDist < minSl) {
      slPrice = round2(isLong ? worstEdge - minSl : worstEdge + minSl);
    } else if (rawSlDist > maxSl) {
      slPrice = round2(isLong ? worstEdge - maxSl : worstEdge + maxSl);
    }
    const slDistPts = round2(Math.abs(worstEdge - slPrice));
    const slDistAtr = round2(slDistPts / Math.max(1, atr15m));

    // Check opposing structural HTF barrier so targets stay grounded in chart reality
    const opposingZones = (['1D', '4H', '1H', '15M'] as DeeeprTimeframe[])
      .flatMap((tf) => smc.byTimeframe[tf]?.zones ?? [])
      .filter((z) => z.bias === (isLong ? 'BEARISH' : 'BULLISH'));
    const nearestHtBarrier = pickNearestBarrierPrice(opposingZones, worstEdge, direction);

    // Mode target horizons bounded by actual R:R (>= 1.5R / >= 2.1R / >= 3.0R) & ADR
    const dailyAdrGuide = adr14Pts ?? 68;
    const targetSpanTp1 =
      tradingMode === 'SWING_50_100' ? Math.max(slDistPts * 1.5, 32) : Math.max(slDistPts * 1.45, Math.min(35, dailyAdrGuide * 0.45));
    const targetSpanTp2 =
      tradingMode === 'SWING_50_100' ? Math.max(slDistPts * 2.5, 58) : Math.max(slDistPts * 2.25, Math.min(70, Math.max(50, dailyAdrGuide * 0.82)));
    const targetSpanTp3 =
      tradingMode === 'SWING_50_100' ? Math.max(slDistPts * 3.8, 92) : Math.max(slDistPts * 3.25, Math.min(82, Math.max(70, dailyAdrGuide * 1.05)));

    let tp1Price = round2(isLong ? worstEdge + targetSpanTp1 : worstEdge - targetSpanTp1);
    let tp2Price = round2(isLong ? worstEdge + targetSpanTp2 : worstEdge - targetSpanTp2);
    let tp3Price = round2(isLong ? worstEdge + targetSpanTp3 : worstEdge - targetSpanTp3);

    // Pull TP back slightly ahead of HTF barrier only if the barrier leaves >= 2.0R at TP2
    if (nearestHtBarrier !== null) {
      const distToBarrier = Math.abs(nearestHtBarrier - worstEdge);
      const buffer = Math.min(6, atr15m * 0.35);
      if (distToBarrier >= slDistPts * 2.0 && distToBarrier < targetSpanTp3) {
        tp3Price = round2(isLong ? nearestHtBarrier - buffer : nearestHtBarrier + buffer);
      }
      if (basePlan.tp1 && Math.abs(basePlan.tp1 - worstEdge) >= slDistPts * 1.2) {
        tp1Price = round2(basePlan.tp1);
      }
    }

    const entryZoneTuple: [number, number] = [orderedLow, orderedHigh];
    const rrTp1 = calculateWorstEdgeRr(direction, entryZoneTuple, slPrice, tp1Price);
    const rrTp2 = calculateWorstEdgeRr(direction, entryZoneTuple, slPrice, tp2Price);
    const rrTp3 = calculateWorstEdgeRr(direction, entryZoneTuple, slPrice, tp3Price);
    const posSize = calculatePositionSize(accountBalanceUsd, riskPct, slDistPts, currentPrice);

    plan = {
      isStandbyArmedOnly: masterVerdict === 'ARMED_LONG' || masterVerdict === 'ARMED_SHORT',
      validTillIST: `Next ${execTf} Closed Candle / Session Rollover`,
      entries: [
        {
          id: 'E1',
          priceLow: e1Low,
          priceHigh: e1High,
          weightPct: 50,
          reason:
            masterDecision.plan.logicBreakdown?.locationReason ??
            `Primary edge of ${basePlan.entryZone.zoneLabel} with closed ${execTf} trigger confirmation.`,
        },
        {
          id: 'E2',
          priceLow: e2Low,
          priceHigh: e2High,
          weightPct: 50,
          reason:
            'Deeper discount/premium retest inside valid structural OB/FVG origin to lower average risk.',
        },
      ],
      avgEntry,
      entryWorstEdge: worstEdge,
      stop: {
        price: slPrice,
        distancePts: slDistPts,
        distanceAtr: slDistAtr,
        basis: `${execTf} Structural Zone Outer Edge + ATR Buffer`,
        reason:
          basePlan.logicBreakdown?.slTargetReason ??
          `SL strictly outside zone edge ($${slPrice}) taaki stop-hunt wicks avoid hon.`,
      },
      tps: [
        {
          id: 'TP1',
          price: tp1Price,
          distancePts: round2(Math.abs(tp1Price - worstEdge)),
          closePct: 45,
          rr: rrTp1,
          reason: 'First opposing structural liquidity pool / partial profit lock (Book 45%, move SL to BE).',
        },
        {
          id: 'TP2',
          price: tp2Price,
          distancePts: round2(Math.abs(tp2Price - worstEdge)),
          closePct: 30,
          rr: rrTp2,
          reason:
            tradingMode === 'SWING_50_100'
              ? '50–80 pt 4H Swing Objective & Value Area Edge (Book 30%, trail remaining runner).'
              : `Daily 50–75 pt Expansion Objective (ADR14 ${adr14Pts ?? '—'} pts | Book 30%).`,
        },
        {
          id: 'TP3',
          price: tp3Price,
          distancePts: round2(Math.abs(tp3Price - worstEdge)),
          closePct: 25,
          rr: rrTp3,
          reason:
            tradingMode === 'SWING_50_100'
              ? '80–100+ pt Positional HTF Liquidity / Weekly Range Target (25% runner).'
              : '70–85 pt Intraday Full ADR Expansion / Opposing HTF Zone (25% runner).',
          trailRule: 'TP2 hit hone ke baad har closed 1H swing high/low ke peeche SL trail karein.',
        },
      ],
      rrTp1,
      rrTp2,
      rrTp3,
      position: {
        accountBalanceUsd,
        riskPct,
        riskAmountUsd: posSize.riskAmountUsd,
        lotSize: posSize.lotSize,
        contractValueUsd: posSize.contractValueUsd,
        maxAccountRiskPct: 2.0,
      },
      timeStop: '8 to 12 closed candles bina follow-through ke -> exit or tighten SL.',
      invalidation: [
        `${execTf} candle closes strictly beyond SL ($${slPrice})`,
        dxyCheck.invalidationDxyLevel !== null
          ? `DXY 4H candle closes above ${dxyCheck.invalidationDxyLevel} (for Long) or breaks below support`
          : 'DXY adverse macro breakout on 4H candle close',
        masterDecision.plan.invalidationCondition,
      ],
    };
  }

  // Dynamic Price Ladder from Live Zones & Pools
  const ladderRaw: PriceLadderLevel[] = [
    {
      price: currentPrice,
      label: `CURRENT LIVE SPOT (${bundle.quote.meta.status})`,
      tf: execTf,
      kind: 'CURRENT',
      distancePts: 0,
    },
    {
      price: round2((rangeLow + rangeHigh) / 2),
      label: '50% Range Equilibrium (Mid-Range NO TRADE)',
      tf: execTf,
      kind: 'EQUILIBRIUM',
      distancePts: round2((rangeLow + rangeHigh) / 2 - currentPrice),
    },
  ];
  if (smc.nearestValidSupply) {
    ladderRaw.push({
      price: round2(smc.nearestValidSupply.lower),
      label: `${smc.nearestValidSupply.label} (Str ${smc.nearestValidSupply.strength}/100)`,
      tf: smc.nearestValidSupply.tf,
      kind: 'SUPPLY',
      distancePts: round2(smc.nearestValidSupply.lower - currentPrice),
    });
  }
  if (smc.nearestValidDemand) {
    ladderRaw.push({
      price: round2(smc.nearestValidDemand.upper),
      label: `${smc.nearestValidDemand.label} (Str ${smc.nearestValidDemand.strength}/100)`,
      tf: smc.nearestValidDemand.tf,
      kind: 'DEMAND',
      distancePts: round2(smc.nearestValidDemand.upper - currentPrice),
    });
  }
  for (const pool of (execSmc?.liquidityPools ?? []).slice(0, 3)) {
    ladderRaw.push({
      price: round2(pool.price),
      label: `${pool.type} Pool`,
      tf: execTf,
      kind: 'POOL',
      distancePts: round2(pool.price - currentPrice),
    });
  }
  if (plan) {
    ladderRaw.push({
      price: plan.stop.price,
      label: `Structural Stop-Loss (${plan.stop.distancePts} pts)`,
      tf: execTf,
      kind: 'SL',
      distancePts: round2(plan.stop.price - currentPrice),
    });
    ladderRaw.push({
      price: plan.tps[1].price,
      label: `TP2 Target (+${plan.tps[1].distancePts} pts | 1:${plan.rrTp2}R)`,
      tf: execTf,
      kind: 'TP',
      distancePts: round2(plan.tps[1].price - currentPrice),
    });
  }
  const priceLadder = ladderRaw.sort((a, b) => b.price - a.price);

  const mtfStructure: MtfStructureSummary[] = (['1D', '4H', '1H', '15M'] as DeeeprTimeframe[]).map(
    (tf) => {
      const cTf = bundle.candlesByTf[tf];
      const sTf = smc.byTimeframe[tf];
      return {
        tf,
        trend: sTf?.trend ?? 'NEUTRAL',
        ema20: cTf?.ema20 ? round2(cTf.ema20) : null,
        ema50: cTf?.ema50 ? round2(cTf.ema50) : null,
        rsi14: cTf?.rsi14 ? round2(cTf.rsi14) : null,
        atr14: cTf?.atr14 ? round2(cTf.atr14) : null,
        biasDetail:
          tf === '1D'
            ? smc.dailyContext
            : tf === '4H'
              ? smc.bias4H
              : tf === '1H'
                ? smc.setup1H
                : sTf?.trend ?? 'NEUTRAL',
      };
    }
  );

  const armedLevels = {
    longLevel: smc.nearestValidDemand ? round2(smc.nearestValidDemand.upper) : null,
    longCondition: smc.nearestValidDemand
      ? `${smc.nearestValidDemand.label} ($${round2(smc.nearestValidDemand.lower)}–$${round2(smc.nearestValidDemand.upper)}) touch + closed ${execTf} bullish candle`
      : 'No valid unmitigated Demand OB below current price',
    shortLevel: smc.nearestValidSupply ? round2(smc.nearestValidSupply.lower) : null,
    shortCondition: smc.nearestValidSupply
      ? `${smc.nearestValidSupply.label} ($${round2(smc.nearestValidSupply.lower)}–$${round2(smc.nearestValidSupply.upper)}) touch + closed ${execTf} bearish rejection`
      : 'No valid unmitigated Supply OB above current price',
  };

  const positionsMap: PositionsMap = {
    cot: {
      status: cftcCot.status,
      managedMoneyNetContracts: cftcCot.managedMoneyNet,
      managedMoneyWowDelta: cftcCot.managedMoneyWowDelta,
      managedMoneyPercentile3y: cftcCot.percentile3y,
      swapDealersNetContracts: cftcCot.swapDealersNet,
      openInterestTotal: cftcCot.openInterest,
      dataDate: cftcCot.reportDate ?? 'UNAVAILABLE',
      lag: 'Weekly CFTC Filing (Tuesday positions)',
      label: cftcCot.status === 'LIVE' ? 'REPORTED' : 'UNAVAILABLE',
      source: cftcCot.source,
    },
    etf: {
      status: 'UNAVAILABLE',
      gldTonnesChange7d: null,
      totalVaultTonnes: null,
      weeklyFlowUsd: null,
      note: 'SPDR GLD daily tonnes requires manual check at spdrgoldshares.com (no CORS JSON API).',
      label: 'UNAVAILABLE',
    },
    options: {
      status: 'UNAVAILABLE',
      putCallRatio: null,
      maxPainLevel: null,
      bigStrikes: [],
      note: 'COMEX GC options OI strikes require CME QuikStrike manual lookup (unavailable unauthenticated).',
      label: 'UNAVAILABLE',
    },
    bankViews: [],
    crowd: {
      status: cftcCot.nonReportableLongPct !== null ? 'LIVE' : 'UNAVAILABLE',
      retailLongPct: cftcCot.nonReportableLongPct,
      percentile: cftcCot.percentile3y,
      venue: 'CFTC COMEX Gold Non-Reportable Speculators',
      trapZones: smc.byTimeframe[execTf]?.liquidityPools.slice(0, 2).map((p) => ({
        levelLow: round2(p.price - atr15m * 0.2),
        levelHigh: round2(p.price + atr15m * 0.2),
        note: `${p.type} liquidity stop-hunt cluster`,
      })) ?? [],
      label: cftcCot.nonReportableLongPct !== null ? 'REPORTED' : 'UNAVAILABLE',
    },
    centralBanks: {
      status: 'UNAVAILABLE',
      netBuyingTrendTonnes: null,
      topFacts: ['WGC Monthly Central Bank Reserve Survey requires manual verification at gold.org.'],
      label: 'UNAVAILABLE',
    },
  };

  const activeScore =
    direction === 'SHORT'
      ? masterDecision.shortQualityScore
      : direction === 'LONG'
        ? masterDecision.longQualityScore
        : Math.max(masterDecision.longQualityScore, masterDecision.shortQualityScore);

  const alignment: GoldAlignment =
    smc.alignmentScore >= 75 && dxyCheck.alignmentWithGold === 'ALIGNED'
      ? 'ALL_ALIGNED'
      : dxyCheck.alignmentWithGold === 'CONFLICT' || smc.alignmentScore < 45
        ? 'CONFLICT'
        : 'PARTIAL';

  const longReasonsFor: string[] = [
    `1. Technical & Location: ${masterDecision.plan.logicBreakdown?.locationReason ?? armedLevels.longCondition}`,
    `2. DXY & Macro: ${dxyCheck.dxyCanGoDownHinglish}`,
    cftcCot.status === 'LIVE'
      ? `3. Official CFTC COT (${cftcCot.reportDate}): Managed Money Net ${cftcCot.managedMoneyNet?.toLocaleString()} (${cftcCot.percentile3y}th 3Y pct, WoW ${cftcCot.managedMoneyWowDelta !== null ? `${cftcCot.managedMoneyWowDelta >= 0 ? '+' : ''}${cftcCot.managedMoneyWowDelta}` : '—'}).`
      : '3. CFTC COT: Unavailable (0 weight applied).',
    newsItems.length > 0
      ? `4. Live News Wire: "${newsItems[0].title}" (${newsItems[0].source}).`
      : '4. News Wire: Connecting live macro RSS feed.',
  ];

  const againstReasons: string[] = [
    ...(masterDecision.plan.missingConditions.slice(0, 2)),
    `1. Counter-Side Risk: ${masterDecision.plan.logicBreakdown?.whyOtherSideRejected ?? 'Opposing HTF OB reaction ya DXY spike SL hit kar sakta hai.'}`,
  ];

  const whatCouldGoWrong = [
    `DXY breakout above ${dxyCheck.invalidationDxyLevel ?? 'resistance'} will pressure XAUUSD lower.`,
    `Today ADR consumed ${todayRangePts ?? '—'} / ${adr14Pts ?? '—'} pts; late chasing outside discount/premium lowers R:R.`,
    'Sudden US CPI / Fed / Payroll surprise can spike 25–45 pts across stops.',
  ];

  const usdInr = macro.usdInr ?? null;
  const mcxInrPer10g =
    usdInr !== null ? Math.round(currentPrice * (10 / 31.1034768) * usdInr) : null;

  const missingData = Array.from(
    new Set([
      ...masterDecision.missingData,
      ...(cftcCot.status === 'UNAVAILABLE' ? ['CFTC Gold COT unavailable'] : []),
      'SPDR GLD daily ETF tonnes & CME options OI (manual verification; weight 0)',
    ])
  );

  const warnings = Array.from(
    new Set([
      ...masterDecision.warnings,
      ...(blackoutActive ? [`TIER_1_BLACKOUT: ${calendarWindow.windowLabel ?? 'Active'}`] : []),
      ...(isMidRange ? ['MID_RANGE_NO_TRADE: Price sitting between 43%-57% equilibrium'] : []),
    ])
  );

  const wfProof = walkForwardReport
    ? {
        barsTested: walkForwardReport.barsTested,
        sampleSize: walkForwardReport.overall.sampleSize,
        wins: walkForwardReport.overall.wins,
        losses: walkForwardReport.overall.losses,
        winRatePct: walkForwardReport.overall.winRatePct,
        profitFactor: walkForwardReport.overall.profitFactor,
        avgR: walkForwardReport.overall.avgR,
        netReturnPct: walkForwardReport.overall.netReturnPct,
        statusMessage: walkForwardReport.statusMessage,
      }
    : null;

  const modeLabelText =
    tradingMode === 'DAILY_70_80'
      ? `Daily Intraday Mode (50–80 pt structural ADR14 horizon | ADR14: ${adr14Pts ?? '—'} pts)`
      : 'Swing Expansion Mode (50–100+ pt 4H/1D structural horizon)';

  const hinglishReportSections = {
    bottomLine: `Verdict: ${masterVerdict} | Mode: ${modeLabelText} | SQ: ${activeScore}/100 (Long ${masterDecision.longQualityScore}, Short ${masterDecision.shortQualityScore}) | Live XAUUSD: $${currentPrice} (${bundle.quote.meta.source}).`,
    entryKahanAurKyun: plan
      ? `${plan.isStandbyArmedOnly ? '[ARMED STANDBY — TRIGGER PENDING] ' : ''}Entry E1 ($${plan.entries[0].priceLow}–$${plan.entries[0].priceHigh}) + E2 ($${plan.entries[1].priceLow}–$${plan.entries[1].priceHigh}), Avg $${plan.avgEntry}. Kyun: ${plan.entries[0].reason}`
      : `WAIT (${execTf}): ${masterDecision.plan.detailedReasoning}`,
    stopLossKahanAurKyun: plan
      ? `SL: $${plan.stop.price} (${plan.stop.distancePts} pts / ${plan.stop.distanceAtr} ATR). Kyun: ${plan.stop.reason}`
      : 'WAIT: Koi active SL nahi jab tak valid level par candle close confirm na ho.',
    tpsKahanAurKyun: plan
      ? `TP1: $${plan.tps[0].price} (+${plan.tps[0].distancePts} pts, 1:${plan.rrTp1}R) | TP2: $${plan.tps[1].price} (+${plan.tps[1].distancePts} pts, 1:${plan.rrTp2}R) | TP3: $${plan.tps[2].price} (+${plan.tps[2].distancePts} pts, 1:${plan.rrTp3}R). Note: Yeh real chart structure par based targets hain, daily fixed points ki guarantee nahi.`
      : `WAIT: Daily ADR14 = ${adr14Pts ?? '—'} pts (Remaining room: ${remainingRoomPts ?? '—'} pts). Armed targets level confirm hone par compute honge.`,
    kyunDirectionChain: `${masterDecision.plan.logicBreakdown?.technicalSummaryHinglish ?? ''} | ${masterDecision.plan.logicBreakdown?.macroReason ?? ''}`,
    dxyKyaKarSaktaHai: `${dxyCheck.dxyCanGoDownHinglish} ${dxyCheck.dxyCanGoUpHinglish}`,
    positionsKahanOpenHain:
      cftcCot.status === 'LIVE'
        ? `CFTC Gold COT (${cftcCot.reportDate}): Managed Money Net Long ${cftcCot.managedMoneyNet?.toLocaleString()} contracts (${cftcCot.percentile3y}th percentile), Swap Net ${cftcCot.swapDealersNet?.toLocaleString()}, Retail Non-Reportable ${cftcCot.nonReportableLongPct}% Long.`
        : 'CFTC Live COT unavailable; ETF/Options manually check karein.',
    eventsFilter: `${blackoutActive ? 'BLACKOUT ACTIVE — Naye entries paused.' : 'Clear — koi immediate NFP/Tier-1 blackout active nahi.'} Live headlines: ${newsItems[0]?.title ?? 'Pending'}.`,
    oppositeSideCase: masterDecision.plan.logicBreakdown?.whyOtherSideRejected ?? againstReasons.join(' | '),
    invalidationAurRisks: plan ? plan.invalidation.join(' | ') : whatCouldGoWrong.join(' | '),
    dataKiKami: missingData.join(' | '),
  };

  return {
    asOfIST: new Date(bundle.fetchedAtMs).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST',
    evaluatedAtMs: bundle.fetchedAtMs,
    asset: 'XAUUSD',
    currentPrice,
    change24hPct: bundle.quote.change24hPct,
    isLiveData: bundle.dataHealthOverall !== 'UNAVAILABLE',
    feedHealth: bundle.dataHealthOverall === 'LIVE' ? 'LIVE' : bundle.dataHealthOverall === 'DELAYED' ? 'DELAYED' : 'UNAVAILABLE',
    dataSourceSummary: `${bundle.quote.meta.source} + ${macro.dxyMeta.source}`,
    priceNote: bundle.candlesByTf['15M']?.meta.proxyNote ?? null,
    tradingMode,
    execTimeframe: execTf,
    session,
    masterVerdict,
    adrMetrics: {
      adr14Pts,
      todayRangePts,
      todayHigh,
      todayLow,
      remainingRoomPts,
      atr15m: round2(atr15m),
      atr1h: round2(atr1h),
      atr4h: round2(atr4h),
      captureTargetWindow:
        tradingMode === 'DAILY_70_80' ? '50–80 pts Daily Expansion Target' : '50–100+ pts Swing Expansion Target',
    },
    macroContext: {
      mcxInrPer10g,
      usdInrRate: usdInr,
      eurUsd: macro.eurUsd ?? null,
      usdJpy: macro.usdJpy ?? null,
      goldSilverRatio: macro.goldSilverRatio ?? null,
      usTreasuryYieldPct: yieldVal,
      sp500Price: macro.sp500Price ?? null,
      sp500ChangePct: macro.sp500ChangePct ?? null,
      globalRegime: masterDecision.globalWorld?.riskRegime ?? 'UNAVAILABLE',
    },
    mtfStructure,
    priceLadder,
    armedLevels,
    location: {
      htfBias: smc.bias4H === 'BULLISH' ? 'BULLISH' : smc.bias4H === 'BEARISH' ? 'BEARISH' : 'RANGE',
      rangeLow,
      rangeHigh,
      rangePositionP,
      zoneGrade,
      zone: activeZone
        ? {
            low: round2(activeZone.lower),
            high: round2(activeZone.upper),
            types: [activeZone.label],
            status: activeZone.status === 'UNTESTED' ? 'FRESH' : activeZone.status === 'TESTED' ? 'TESTED' : 'MITIGATED',
            tf: activeZone.tf,
          }
        : null,
      roomToOpposingR: masterDecision.plan.opposingRoomR ?? 0,
      isMidRangeNoTrade: isMidRange,
    },
    setup: {
      family: setupFamily,
      direction,
      trigger: {
        tf: execTf,
        condition:
          masterDecision.plan.logicBreakdown?.triggerProof ??
          `Closed ${execTf} confirmation candle required`,
        closedCandleConfirmed: masterVerdict === 'LONG' || masterVerdict === 'SHORT',
      },
    },
    plan,
    why: {
      longScore: masterDecision.longQualityScore,
      shortScore: masterDecision.shortQualityScore,
      activeScore,
      alignment,
      layers,
      reasonsFor: longReasonsFor,
      reasonsAgainst: againstReasons,
      whatCouldGoWrong,
    },
    dxyCheck,
    positionsMap,
    liveNews: {
      status: newsDigest?.status ?? 'UNAVAILABLE',
      source: newsDigest?.source ?? 'FXStreet / MarketWatch / Investing RSS',
      headlines: newsItems,
    },
    events: {
      next24h: newsItems.slice(0, 5).map((item, idx) => ({
        id: `news-${idx}`,
        event: item.title,
        timeIST: new Date(item.publishedAtMs).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
        }) + ' IST',
        tier: idx < 2 ? 1 : 2,
        forecast: item.sentimentHint,
        previous: item.source,
        isInsideNoTradeWindow: blackoutActive,
      })),
      noTradeWindows: [
        calendarWindow.windowLabel ?? 'Pre/Post Tier-1 Window (30m before US CPI/FOMC/NFP)',
        'Closed-candle trigger mandatory — no chasing inside 43–57% mid-range equilibrium',
      ],
      fridayWeekendRiskActive: session === 'WEEKEND_CLOSED',
      blackoutActive,
      blackoutLabel: calendarWindow.windowLabel ?? (hasManualBlackout ? 'Manual Event Blackout' : null),
    },
    walkForwardProof: wfProof,
    confidence:
      masterDecision.calibratedConfidence >= 70
        ? 'HIGH'
        : masterDecision.calibratedConfidence >= 45
          ? 'MEDIUM'
          : 'LOW',
    confidenceBasis: masterDecision.confidenceBasis,
    hinglishReportSections,
    warnings,
    missingData,
    disclaimer:
      'Institutional Gold Research Engine (Live Feeds). 50–100 pt aur 70–80 pt modes structural ATR/ADR targets hain — daily fixed points ya profit ki koi guarantee nahi hai. Leveraged XAUUSD CFDs me strict risk control rakhein.',
  };
}

// ============================================================================
// 6. SIMULATED WHAT-IF WRAPPER (KEPT FOR OPTIONAL WHAT-IF MODE & UNIT TESTS)
// ============================================================================

export interface GoldEngineParams {
  currentPrice: number;
  candles15m: { open: number; high: number; low: number; close: number; volume: number }[];
  atr1h: number;
  atr15m: number;
  rangeLow: number;
  rangeHigh: number;
  nearestSupport: number;
  nearestResistance: number;
  dxyPrice?: number;
  dxyTrend?: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  us10yRealYield?: number;
  fedRateCutProb?: number;
  cotPercentile?: number;
  retailLongPct?: number;
  accountBalanceUsd?: number;
  riskPct?: number;
  hasTier1EventWithin30m?: boolean;
  sourceConflictPct?: number;
  fridayWeekendRiskActive?: boolean;
  htfTrend?: 'BULLISH' | 'BEARISH' | 'RANGE';
  tradingMode?: GoldTradingMode;
  lifecycleState?: {
    currentVerdict?: string;
    stopHitCooldownActive?: boolean;
  };
}

export function runDeeeprGoldEntryEngine(params: GoldEngineParams): MasterGoldEntryOutput {
  const currentPrice = params.currentPrice;
  const atr1h = params.atr1h || Math.max(12, currentPrice * 0.0045);
  const atr15m = params.atr15m || Math.max(5, currentPrice * 0.002);
  const rangeLow = params.rangeLow || round2(currentPrice - 45);
  const rangeHigh = params.rangeHigh || round2(currentPrice + 45);
  const accountBalance = params.accountBalanceUsd || 10000;
  const riskPct = params.riskPct || 1.0;
  const tradingMode: GoldTradingMode = params.tradingMode ?? 'DAILY_70_80';

  const rangePositionP = calculateRangePositionP(currentPrice, rangeLow, rangeHigh);
  const isMidRange = rangePositionP > 0.43 && rangePositionP < 0.57;
  const isSourceConflict = (params.sourceConflictPct ?? 0) > 0.3;
  const isTier1Blackout = params.hasTier1EventWithin30m === true;
  const isStopCooldown = params.lifecycleState?.stopHitCooldownActive === true;

  const htfBias: 'BULLISH' | 'BEARISH' | 'RANGE' =
    params.htfTrend ?? (rangePositionP <= 0.45 ? 'BULLISH' : rangePositionP >= 0.55 ? 'BEARISH' : 'RANGE');

  const zoneGrade: ZoneGrade =
    rangePositionP <= 0.4 || rangePositionP >= 0.6 ? 'A' : !isMidRange ? 'B' : 'NONE';

  const dxyVal = params.dxyPrice ?? null;
  const dxyTrend = params.dxyTrend ?? 'NEUTRAL';
  const dxyBull = dxyTrend === 'BULLISH';
  const dxyBear = dxyTrend === 'BEARISH';

  const longScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        50 +
          (rangePositionP <= 0.43 ? 20 : rangePositionP >= 0.57 ? -20 : -15) +
          (htfBias === 'BULLISH' ? 14 : htfBias === 'BEARISH' ? -14 : 0) +
          (dxyBear ? 10 : dxyBull ? -14 : 0) -
          (isTier1Blackout ? 25 : 0)
      )
    )
  );
  const shortScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        50 +
          (rangePositionP >= 0.57 ? 20 : rangePositionP <= 0.43 ? -20 : -15) +
          (htfBias === 'BEARISH' ? 14 : htfBias === 'BULLISH' ? -14 : 0) +
          (dxyBull ? 10 : dxyBear ? -14 : 0) -
          (isTier1Blackout ? 25 : 0)
      )
    )
  );

  const oppTarget = longScore >= shortScore ? params.nearestResistance : params.nearestSupport;
  const roomToOpposingR = round2(Math.abs(oppTarget - currentPrice) / Math.max(1, atr15m * 1.5));

  let direction: GoldDirection = 'WAIT';
  let masterVerdict: MasterGoldEntryOutput['masterVerdict'] = 'WAIT';
  if (!isSourceConflict && !isTier1Blackout && !isStopCooldown && !isMidRange) {
    if (longScore >= 70 && roomToOpposingR >= 1.5) {
      direction = 'LONG';
      masterVerdict = 'LONG';
    } else if (shortScore >= 70 && roomToOpposingR >= 1.5) {
      direction = 'SHORT';
      masterVerdict = 'SHORT';
    } else if (longScore >= 60 || shortScore >= 60) {
      direction = longScore >= shortScore ? 'LONG' : 'SHORT';
      masterVerdict = direction === 'LONG' ? 'ARMED_LONG' : 'ARMED_SHORT';
    }
  }

  let plan: GoldTradePlan | null = null;
  if (direction !== 'WAIT') {
    const isLong = direction === 'LONG';
    const e1Low = round2(isLong ? currentPrice - atr15m * 0.4 : currentPrice);
    const e1High = round2(isLong ? currentPrice : currentPrice + atr15m * 0.4);
    const e2Low = round2(isLong ? currentPrice - atr15m * 1.0 : currentPrice + atr15m * 0.55);
    const e2High = round2(isLong ? currentPrice - atr15m * 0.5 : currentPrice + atr15m * 1.0);
    const worstEdge = isLong ? e1High : e1Low;

    const minSl = tradingMode === 'SWING_50_100' ? 15 : 10;
    const maxSl = tradingMode === 'SWING_50_100' ? 35 : 25;
    const rawDist = Math.max(minSl, Math.min(maxSl, round2(atr1h * 0.9)));
    const slPrice = round2(isLong ? worstEdge - rawDist : worstEdge + rawDist);

    const tp1Span = Math.max(rawDist * 1.5, tradingMode === 'SWING_50_100' ? 32 : 25);
    const tp2Span = Math.max(rawDist * 2.5, tradingMode === 'SWING_50_100' ? 58 : 52);
    const tp3Span = Math.max(rawDist * 3.8, tradingMode === 'SWING_50_100' ? 92 : 76);

    const tp1Price = round2(isLong ? worstEdge + tp1Span : worstEdge - tp1Span);
    const tp2Price = round2(isLong ? worstEdge + tp2Span : worstEdge - tp2Span);
    const tp3Price = round2(isLong ? worstEdge + tp3Span : worstEdge - tp3Span);

    const rrTp1 = calculateWorstEdgeRr(direction, [Math.min(e2Low, e1Low), Math.max(e2High, e1High)], slPrice, tp1Price);
    const rrTp2 = calculateWorstEdgeRr(direction, [Math.min(e2Low, e1Low), Math.max(e2High, e1High)], slPrice, tp2Price);
    const rrTp3 = calculateWorstEdgeRr(direction, [Math.min(e2Low, e1Low), Math.max(e2High, e1High)], slPrice, tp3Price);
    const posSize = calculatePositionSize(accountBalance, riskPct, rawDist, currentPrice);

    plan = {
      isStandbyArmedOnly: masterVerdict === 'ARMED_LONG' || masterVerdict === 'ARMED_SHORT',
      validTillIST: 'What-If Simulation Mode',
      entries: [
        { id: 'E1', priceLow: e1Low, priceHigh: e1High, weightPct: 50, reason: 'Simulated Zone Edge 1' },
        { id: 'E2', priceLow: e2Low, priceHigh: e2High, weightPct: 50, reason: 'Simulated Zone Edge 2' },
      ],
      avgEntry: round2((e1High + e2Low) / 2),
      entryWorstEdge: worstEdge,
      stop: {
        price: slPrice,
        distancePts: rawDist,
        distanceAtr: round2(rawDist / atr15m),
        basis: 'What-If Structural Buffer',
        reason: `Simulated SL ($${slPrice}) beyond zone edge`,
      },
      tps: [
        { id: 'TP1', price: tp1Price, distancePts: round2(tp1Span), closePct: 45, rr: rrTp1, reason: 'TP1 Simulated Target' },
        { id: 'TP2', price: tp2Price, distancePts: round2(tp2Span), closePct: 30, rr: rrTp2, reason: 'TP2 Simulated Target' },
        { id: 'TP3', price: tp3Price, distancePts: round2(tp3Span), closePct: 25, rr: rrTp3, reason: 'TP3 Simulated Target' },
      ],
      rrTp1,
      rrTp2,
      rrTp3,
      position: {
        accountBalanceUsd: accountBalance,
        riskPct,
        riskAmountUsd: posSize.riskAmountUsd,
        lotSize: posSize.lotSize,
        contractValueUsd: posSize.contractValueUsd,
        maxAccountRiskPct: 2.0,
      },
      timeStop: '8–12 candles without follow-through',
      invalidation: [`Close beyond $${slPrice}`],
    };
  }

  const dxyCheck = evaluateDxyCrossCheck(direction, dxyVal, dxyTrend, params.us10yRealYield ?? null);
  const warnings: string[] = [];
  if (isMidRange) warnings.push('MID_RANGE_NO_TRADE: Price in 43–57% equilibrium.');
  if (isTier1Blackout) warnings.push('TIER_1_EVENT_BLACKOUT active.');
  if (isSourceConflict) warnings.push('SOURCE_CONFLICT active.');

  return {
    asOfIST: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST (What-If)',
    evaluatedAtMs: Date.now(),
    asset: 'XAUUSD',
    currentPrice,
    change24hPct: null,
    isLiveData: false,
    feedHealth: 'SIMULATED',
    dataSourceSummary: 'Manual What-If Simulator Inputs',
    priceNote: 'What-If simulation values — toggle Live Feed for real XAUUSD spot & CFTC telemetry.',
    tradingMode,
    execTimeframe: '15M',
    session: detectGoldTradingSession(),
    masterVerdict,
    adrMetrics: {
      adr14Pts: round2(rangeHigh - rangeLow),
      todayRangePts: null,
      todayHigh: null,
      todayLow: null,
      remainingRoomPts: null,
      atr15m,
      atr1h,
      atr4h: round2(atr1h * 1.9),
      captureTargetWindow: tradingMode === 'DAILY_70_80' ? '50–80 pts Daily' : '50–100+ pts Swing',
    },
    macroContext: {
      mcxInrPer10g: null,
      usdInrRate: null,
      eurUsd: null,
      usdJpy: null,
      goldSilverRatio: null,
      usTreasuryYieldPct: params.us10yRealYield ?? null,
      sp500Price: null,
      sp500ChangePct: null,
      globalRegime: 'MIXED',
    },
    mtfStructure: [],
    priceLadder: [
      { price: params.nearestResistance, label: 'Simulated Resistance', tf: '1H', kind: 'SUPPLY', distancePts: round2(params.nearestResistance - currentPrice) },
      { price: round2((rangeLow + rangeHigh) / 2), label: 'Mid-Range Equilibrium', tf: '1H', kind: 'EQUILIBRIUM', distancePts: round2((rangeLow + rangeHigh) / 2 - currentPrice) },
      { price: currentPrice, label: 'Simulated Price', tf: '15M', kind: 'CURRENT', distancePts: 0 },
      { price: params.nearestSupport, label: 'Simulated Support', tf: '1H', kind: 'DEMAND', distancePts: round2(params.nearestSupport - currentPrice) },
    ],
    armedLevels: {
      longLevel: params.nearestSupport,
      longCondition: `Close bounce above simulated support $${params.nearestSupport}`,
      shortLevel: params.nearestResistance,
      shortCondition: `Close rejection below simulated resistance $${params.nearestResistance}`,
    },
    location: {
      htfBias,
      rangeLow,
      rangeHigh,
      rangePositionP,
      zoneGrade,
      zone: { low: params.nearestSupport, high: round2(params.nearestSupport + atr15m), types: ['Simulated Zone'], status: 'FRESH', tf: '1H' },
      roomToOpposingR,
      isMidRangeNoTrade: isMidRange,
    },
    setup: {
      family: 'G2_PULLBACK_CONTINUATION',
      direction,
      trigger: { tf: '15M', condition: 'What-If Simulated Trigger', closedCandleConfirmed: masterVerdict === 'LONG' || masterVerdict === 'SHORT' },
    },
    plan,
    why: {
      longScore,
      shortScore,
      activeScore: Math.max(longScore, shortScore),
      alignment: longScore >= 70 || shortScore >= 70 ? 'ALL_ALIGNED' : 'PARTIAL',
      layers: {
        L8_Technical_Location: {
          name: '8. Simulated Location',
          category: 'TECHNICAL',
          score: isMidRange ? -1 : 1.5,
          weight: 30,
          weightedScore: isMidRange ? -15 : 22.5,
          lean: direction === 'LONG' ? 'BULLISH' : direction === 'SHORT' ? 'BEARISH' : 'NEUTRAL',
          factLabel: 'ESTIMATED',
          source: 'What-If Inputs',
          asOf: 'Simulation',
          lag: 'Manual',
          reasonSentenceHinglish: `Simulated price $${currentPrice} (Range p = ${rangePositionP}).`,
        },
      },
      reasonsFor: [`Simulated SQ Long: ${longScore}, Short: ${shortScore}`],
      reasonsAgainst: isMidRange ? ['Price mid-range equilibrium me hai'] : [],
      whatCouldGoWrong: ['Switch back to Live Auto Feed before making any real market judgment.'],
    },
    dxyCheck,
    positionsMap: {
      cot: {
        status: 'UNAVAILABLE',
        managedMoneyNetContracts: null,
        managedMoneyWowDelta: null,
        managedMoneyPercentile3y: params.cotPercentile ?? null,
        swapDealersNetContracts: null,
        openInterestTotal: null,
        dataDate: 'Simulation',
        lag: 'Manual',
        label: 'ESTIMATED',
        source: 'What-If Slider',
      },
      etf: { status: 'UNAVAILABLE', gldTonnesChange7d: null, totalVaultTonnes: null, weeklyFlowUsd: null, note: 'Unavailable in What-If mode', label: 'UNAVAILABLE' },
      options: { status: 'UNAVAILABLE', putCallRatio: null, maxPainLevel: null, bigStrikes: [], note: 'Unavailable in What-If mode', label: 'UNAVAILABLE' },
      bankViews: [],
      crowd: { status: 'UNAVAILABLE', retailLongPct: params.retailLongPct ?? null, percentile: null, venue: 'What-If', trapZones: [], label: 'ESTIMATED' },
      centralBanks: { status: 'UNAVAILABLE', netBuyingTrendTonnes: null, topFacts: [], label: 'UNAVAILABLE' },
    },
    liveNews: { status: 'UNAVAILABLE', source: 'What-If Mode', headlines: [] },
    events: {
      next24h: [],
      noTradeWindows: ['What-If Mode active — live feeds paused'],
      fridayWeekendRiskActive: false,
      blackoutActive: isTier1Blackout,
      blackoutLabel: isTier1Blackout ? 'Manual Simulated Blackout' : null,
    },
    walkForwardProof: null,
    confidence: 'LOW',
    confidenceBasis: 'unproven (n=0 — What-If)',
    hinglishReportSections: {
      bottomLine: `[WHAT-IF] ${masterVerdict} | Spot $${currentPrice} | SQ Long ${longScore} / Short ${shortScore}`,
      entryKahanAurKyun: plan ? `Entry $${plan.avgEntry}` : `WAIT (p = ${rangePositionP})`,
      stopLossKahanAurKyun: plan ? `SL $${plan.stop.price}` : 'WAIT',
      tpsKahanAurKyun: plan ? `TP1 $${plan.tps[0].price} / TP2 $${plan.tps[1].price} / TP3 $${plan.tps[2].price}` : 'WAIT',
      kyunDirectionChain: 'What-If simulation output.',
      dxyKyaKarSaktaHai: dxyCheck.dxyCanGoDownHinglish,
      positionsKahanOpenHain: 'Use Live Auto Mode for real CFTC COT.',
      eventsFilter: isTier1Blackout ? 'Simulated Blackout' : 'Clear',
      oppositeSideCase: 'Switch to Live Mode for full opposite-side proof.',
      invalidationAurRisks: plan ? plan.invalidation.join(' | ') : 'Mid-range chop',
      dataKiKami: 'Simulation values active.',
    },
    warnings,
    missingData: ['Simulated What-If inputs active'],
    disclaimer: 'What-If Simulation Mode — toggle Live Auto Feed for verified market data.',
  };
}
