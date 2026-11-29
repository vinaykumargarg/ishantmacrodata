/**
 * ============================================================================
 * ISHANT MACRO DATA — AI TREND INTELLIGENCE ENGINE 2.0
 * MASTER TYPES AND DATA CONTRACTS
 * ============================================================================
 */

import { DeeeprAssetSymbol } from '../deeepr2/types';

export type TrendAssetSymbol = 'BTC' | 'ETH' | 'XAUUSD' | 'XAGUSD' | 'USOIL';
export type TrendTimeframe = '1D' | '4H' | '1H' | '15M' | '5M';

export interface TrendAssetConfig {
  symbol: TrendAssetSymbol;
  name: string;
  quotePair: string;
  category: 'CRYPTO' | 'METALS' | 'ENERGY';
  decimals: number;
  tickSize: number;
  deeeprSymbol: DeeeprAssetSymbol;
  tvSymbol: string;
  typicalAtrPts: number;
  description: string;
}

export const TREND_ASSETS: Record<TrendAssetSymbol, TrendAssetConfig> = {
  BTC: {
    symbol: 'BTC',
    name: 'Bitcoin',
    quotePair: 'BTC/USDT',
    category: 'CRYPTO',
    decimals: 2,
    tickSize: 0.1,
    deeeprSymbol: 'BTCUSDT',
    tvSymbol: 'BINANCE:BTCUSDT',
    typicalAtrPts: 2200,
    description: 'Leading digital reserve asset and global crypto liquidity driver'
  },
  ETH: {
    symbol: 'ETH',
    name: 'Ethereum',
    quotePair: 'ETH/USDT',
    category: 'CRYPTO',
    decimals: 2,
    tickSize: 0.01,
    deeeprSymbol: 'ETHUSDT',
    tvSymbol: 'BINANCE:ETHUSDT',
    typicalAtrPts: 95,
    description: 'Smart contract layer-1 and DeFi liquidity benchmark'
  },
  XAUUSD: {
    symbol: 'XAUUSD',
    name: 'Gold Spot',
    quotePair: 'XAU/USD',
    category: 'METALS',
    decimals: 2,
    tickSize: 0.05,
    deeeprSymbol: 'XAUUSD',
    tvSymbol: 'OANDA:XAUUSD',
    typicalAtrPts: 32,
    description: 'Global monetary safe-haven and inflation hedging benchmark'
  },
  XAGUSD: {
    symbol: 'XAGUSD',
    name: 'Silver Spot',
    quotePair: 'XAG/USD',
    category: 'METALS',
    decimals: 3,
    tickSize: 0.005,
    deeeprSymbol: 'XAGUSD',
    tvSymbol: 'OANDA:XAGUSD',
    typicalAtrPts: 0.85,
    description: 'Dual-role precious monetary metal and green industrial commodity'
  },
  USOIL: {
    symbol: 'USOIL',
    name: 'Crude Oil (WTI)',
    quotePair: 'WTI/USD',
    category: 'ENERGY',
    decimals: 2,
    tickSize: 0.01,
    deeeprSymbol: 'USOIL',
    tvSymbol: 'TVC:USOIL',
    typicalAtrPts: 1.85,
    description: 'Global industrial energy driver and core headline inflation input'
  }
};

export const TREND_TIMEFRAME_ROLES: Record<TrendTimeframe, { title: string; role: string; bars: number }> = {
  '1D': { title: '1D — Major Trend', role: 'Context & Macro Direction', bars: 120 },
  '4H': { title: '4H — Primary Bias', role: 'Institutional Bias Arbiter', bars: 160 },
  '1H': { title: '1H — Intermediate Trend', role: 'Setup & Liquidity Expansion', bars: 200 },
  '15M': { title: '15M — Entry Trend', role: 'Precision Confirmation & Retest', bars: 240 },
  '5M': { title: '5M — Micro Timing', role: 'Execution Pulse & Momentum', bars: 280 }
};

export type TrendRegime =
  | 'STRONG_UPTREND'
  | 'WEAK_UPTREND'
  | 'STRONG_DOWNTREND'
  | 'WEAK_DOWNTREND'
  | 'SIDEWAYS_MARKET'
  | 'ACCUMULATION'
  | 'DISTRIBUTION'
  | 'POTENTIAL_BREAKOUT'
  | 'POTENTIAL_REVERSAL'
  | 'TREND_EXHAUSTION';

export type MoveClassification =
  | 'TREND_CONTINUATION'
  | 'HEALTHY_PULLBACK'
  | 'LIQUIDITY_GRAB'
  | 'FALSE_BREAKOUT'
  | 'GENUINE_REVERSAL'
  | 'RANGE_EXPANSION';

export type DominantTrendVerdict =
  | 'BULLISH'
  | 'BEARISH'
  | 'NEUTRAL'
  | 'RANGING'
  | 'REVERSAL_WATCH'
  | 'MIXED_WAIT';

export interface TrendStrengthScore {
  totalScore: number; // 0 to 100
  band: 'Very Weak' | 'Weak' | 'Moderate' | 'Strong' | 'Very Strong';
  components: {
    marketStructure: number; // max 20
    emaAlignment: number; // max 20
    adxStrength: number; // max 15
    momentum: number; // max 15
    volumeParticipation: number; // max 15
    mtfAgreement: number; // max 15
  };
  explanation: string;
}

export interface SwingLevel {
  time: number;
  price: number;
  type: 'HIGH' | 'LOW';
  label: 'HH' | 'HL' | 'LH' | 'LL';
  atrDistance: number;
}

export interface OrderBlockZone {
  id: string;
  type: 'BULLISH_DEMAND' | 'BEARISH_SUPPLY';
  low: number;
  high: number;
  mid: number;
  timeframe: TrendTimeframe;
  testedCount: number;
  status: 'FRESH' | 'TESTED' | 'MITIGATED' | 'BROKEN';
  candleTime: number;
}

export interface FvgZone {
  id: string;
  type: 'BULLISH' | 'BEARISH';
  low: number;
  high: number;
  timeframe: TrendTimeframe;
  mitigated: boolean;
}

export interface LiquidityPool {
  type: 'BSL' | 'SSL';
  price: number;
  swept: boolean;
  time: number;
}

export interface StructureEvent {
  type: 'BOS_UP' | 'BOS_DOWN' | 'CHOCH_UP' | 'CHOCH_DOWN';
  level: number;
  time: number;
  candleClose: number;
  confirmed: boolean;
}

export interface TimeframeIndicators {
  ema20: number;
  ema50: number;
  ema100: number;
  ema200: number;
  emaAlignment: 'BULLISH' | 'BEARISH' | 'MIXED';
  ema50SlopeAtr: number;
  priceVsEma20Pct: number;
  rsi14: number;
  rsiState: 'OVERBOUGHT' | 'OVERSOLD' | 'BULLISH_MOMENTUM' | 'BEARISH_MOMENTUM' | 'NEUTRAL';
  rsiDivergence: 'REGULAR_BULLISH' | 'REGULAR_BEARISH' | 'HIDDEN_BULLISH' | 'HIDDEN_BEARISH' | 'NONE';
  macd: {
    macd: number;
    signal: number;
    hist: number;
    crossState: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE_ZERO' | 'BELOW_ZERO';
  };
  adx: {
    adx: number;
    pDi: number;
    mDi: number;
    isTrending: boolean;
    strength: 'ABSENT' | 'WEAK' | 'MODERATE' | 'STRONG';
  };
  atr14: number;
  volume: {
    current: number;
    sma20: number;
    ratio: number;
    obv: number;
    obvTrend: 'RISING' | 'FALLING' | 'FLAT';
  };
  vwap: number;
  volumeProfile: {
    poc: number;
    vah: number;
    val: number;
  };
  swings: SwingLevel[];
  orderBlocks: OrderBlockZone[];
  fvgs: FvgZone[];
  events: StructureEvent[];
  premiumDiscount: {
    rangeHigh: number;
    rangeLow: number;
    equilibrium: number;
    pRatio: number;
    zone: 'DISCOUNT' | 'PREMIUM' | 'MIDDLE';
  };
  dynamicSupports: number[];
  dynamicResistances: number[];
  invalidationLevel: number;
}

export interface TimeframeTrendRow {
  timeframe: TrendTimeframe;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  regime: TrendRegime;
  strengthScore: number;
  strengthBand: string;
  structure: string;
  momentum: string;
  volumeConfirmation: string;
  dynamicSupport: number[];
  dynamicResistance: number[];
  ema20: number;
  ema50: number;
  invalidationLevel: number;
}

export interface AiTrendExplanation {
  whyItExists: string;
  confirmingTimeframes: string[];
  supportingFactors: string[];
  contradictionsAndRisks: string[];
  upcomingLevelsToWatch: string[];
  invalidationCondition: string;
  hinglishSummary: string;
  englishSummary: string;
}

export interface TrendTradeOpportunity {
  direction: 'LONG' | 'SHORT' | 'WAIT';
  status: 'ACTIVE_SETUP' | 'ARMED_WAITING_RETEST' | 'NO_HIGH_PROBABILITY_TRADE';
  entryZone: { low: number; high: number };
  entryTriggerRequired: string;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  rr1: number;
  rr2: number;
  rr3: number;
  invalidationLevel: number;
  setupQualityScore: number;
  reason: string;
}

export interface TrendHistoryItem {
  timestamp: string;
  timeframe: TrendTimeframe;
  event: string;
  significance: 'HIGH' | 'MEDIUM' | 'INFO';
}

export interface TrendReportBundle {
  asset: TrendAssetSymbol;
  config: TrendAssetConfig;
  livePrice: number;
  change24hPct: number;
  change24hPts: number;
  feedStatus: 'LIVE' | 'DELAYED' | 'DATA_UNAVAILABLE';
  feedSource: string;
  lastUpdatedTime: string;
  dominantVerdict: DominantTrendVerdict;
  dominantRegime: TrendRegime;
  currentMoveClassification: MoveClassification;
  trendStrength: TrendStrengthScore;
  reversalRisk: {
    level: 'LOW' | 'MEDIUM' | 'HIGH';
    score: number;
    reasons: string[];
  };
  criticalLevels: {
    pivot: number;
    nearestResistance: number;
    nearestSupport: number;
    poc: number;
    invalidation: number;
  };
  matrix: Record<TrendTimeframe, TimeframeTrendRow>;
  indicatorsByTf: Record<TrendTimeframe, TimeframeIndicators>;
  activeTrade: TrendTradeOpportunity;
  explanation: AiTrendExplanation;
  chartCandles: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  chartOverlays: {
    ema20: Array<{ time: number; value: number }>;
    ema50: Array<{ time: number; value: number }>;
    ema100: Array<{ time: number; value: number }>;
    ema200: Array<{ time: number; value: number }>;
    orderBlocks: Array<{
      type: 'BULLISH_DEMAND' | 'BEARISH_SUPPLY';
      low: number;
      high: number;
      color: string;
      label: string;
    }>;
    markers: Array<{
      time: number;
      position: 'aboveBar' | 'belowBar';
      color: string;
      shape: 'arrowUp' | 'arrowDown' | 'circle';
      text: string;
    }>;
  };
  trendHistoryLog: TrendHistoryItem[];
}
