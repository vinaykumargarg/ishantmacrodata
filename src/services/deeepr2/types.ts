export type DeeeprAssetSymbol =
  | 'BTCUSDT'
  | 'ETHUSDT'
  | 'SOLUSDT'
  | 'BNBUSDT'
  | 'XRPUSDT'
  | 'XAUUSD'
  | 'XAGUSD'
  | 'USOIL';

export type DeeeprTimeframe = '5M' | '15M' | '30M' | '1H' | '4H' | '1D' | '1W';

export type AssetCategory = 'CRYPTO' | 'METAL' | 'ENERGY';

export type FeedHealthStatus =
  | 'LIVE'
  | 'DELAYED'
  | 'ESTIMATED'
  | 'UNAVAILABLE'
  | 'DISCONNECTED';

export interface AssetFeedCapabilities {
  spotWs: boolean;
  l2OrderBook: boolean;
  aggTradesCvd: boolean;
  futuresOiFunding: boolean;
  forceOrderLiquidationWs: boolean;
}

export interface AssetSpec {
  symbol: DeeeprAssetSymbol;
  shortLabel: string;
  displayName: string;
  quoteLabel: string;
  category: AssetCategory;
  tickSize: number;
  decimals: number;
  minLotSize: number;
  lotStep: number;
  unitLabel: string;
  contractSize: number;
  defaultLeverage: number;
  maxRecommendedLeverage: number;
  binanceSpotSymbol?: string;
  binanceFuturesSymbol?: string;
  okxInstId?: string;
  coinbaseProductId?: string;
  krakenPair?: string;
  yahooSymbols?: string[];
  goldApiCode?: 'XAU' | 'XAG';
  capabilities: AssetFeedCapabilities;
}

export const DEEEPR_ASSET_SPECS: Record<DeeeprAssetSymbol, AssetSpec> = {
  BTCUSDT: {
    symbol: 'BTCUSDT',
    shortLabel: 'BTC',
    displayName: 'Bitcoin / TetherUS',
    quoteLabel: 'BTC/USDT',
    category: 'CRYPTO',
    tickSize: 0.1,
    decimals: 2,
    minLotSize: 0.001,
    lotStep: 0.001,
    unitLabel: 'BTC',
    contractSize: 1,
    defaultLeverage: 5,
    maxRecommendedLeverage: 20,
    binanceSpotSymbol: 'BTCUSDT',
    binanceFuturesSymbol: 'BTCUSDT',
    okxInstId: 'BTC-USDT',
    coinbaseProductId: 'BTC-USD',
    krakenPair: 'XBTUSD',
    capabilities: {
      spotWs: true,
      l2OrderBook: true,
      aggTradesCvd: true,
      futuresOiFunding: true,
      forceOrderLiquidationWs: true,
    },
  },
  ETHUSDT: {
    symbol: 'ETHUSDT',
    shortLabel: 'ETH',
    displayName: 'Ethereum / TetherUS',
    quoteLabel: 'ETH/USDT',
    category: 'CRYPTO',
    tickSize: 0.01,
    decimals: 2,
    minLotSize: 0.01,
    lotStep: 0.001,
    unitLabel: 'ETH',
    contractSize: 1,
    defaultLeverage: 5,
    maxRecommendedLeverage: 20,
    binanceSpotSymbol: 'ETHUSDT',
    binanceFuturesSymbol: 'ETHUSDT',
    okxInstId: 'ETH-USDT',
    coinbaseProductId: 'ETH-USD',
    krakenPair: 'ETHUSD',
    capabilities: {
      spotWs: true,
      l2OrderBook: true,
      aggTradesCvd: true,
      futuresOiFunding: true,
      forceOrderLiquidationWs: true,
    },
  },
  SOLUSDT: {
    symbol: 'SOLUSDT',
    shortLabel: 'SOL',
    displayName: 'Solana / TetherUS',
    quoteLabel: 'SOL/USDT',
    category: 'CRYPTO',
    tickSize: 0.01,
    decimals: 2,
    minLotSize: 0.1,
    lotStep: 0.01,
    unitLabel: 'SOL',
    contractSize: 1,
    defaultLeverage: 3,
    maxRecommendedLeverage: 15,
    binanceSpotSymbol: 'SOLUSDT',
    binanceFuturesSymbol: 'SOLUSDT',
    okxInstId: 'SOL-USDT',
    coinbaseProductId: 'SOL-USD',
    krakenPair: 'SOLUSD',
    capabilities: {
      spotWs: true,
      l2OrderBook: true,
      aggTradesCvd: true,
      futuresOiFunding: true,
      forceOrderLiquidationWs: true,
    },
  },
  BNBUSDT: {
    symbol: 'BNBUSDT',
    shortLabel: 'BNB',
    displayName: 'BNB / TetherUS',
    quoteLabel: 'BNB/USDT',
    category: 'CRYPTO',
    tickSize: 0.01,
    decimals: 2,
    minLotSize: 0.01,
    lotStep: 0.01,
    unitLabel: 'BNB',
    contractSize: 1,
    defaultLeverage: 3,
    maxRecommendedLeverage: 15,
    binanceSpotSymbol: 'BNBUSDT',
    binanceFuturesSymbol: 'BNBUSDT',
    okxInstId: 'BNB-USDT',
    capabilities: {
      spotWs: true,
      l2OrderBook: true,
      aggTradesCvd: true,
      futuresOiFunding: true,
      forceOrderLiquidationWs: true,
    },
  },
  XRPUSDT: {
    symbol: 'XRPUSDT',
    shortLabel: 'XRP',
    displayName: 'Ripple / TetherUS',
    quoteLabel: 'XRP/USDT',
    category: 'CRYPTO',
    tickSize: 0.0001,
    decimals: 4,
    minLotSize: 1,
    lotStep: 1,
    unitLabel: 'XRP',
    contractSize: 1,
    defaultLeverage: 3,
    maxRecommendedLeverage: 15,
    binanceSpotSymbol: 'XRPUSDT',
    binanceFuturesSymbol: 'XRPUSDT',
    okxInstId: 'XRP-USDT',
    coinbaseProductId: 'XRP-USD',
    krakenPair: 'XRPUSD',
    capabilities: {
      spotWs: true,
      l2OrderBook: true,
      aggTradesCvd: true,
      futuresOiFunding: true,
      forceOrderLiquidationWs: true,
    },
  },
  XAUUSD: {
    symbol: 'XAUUSD',
    shortLabel: 'GOLD',
    displayName: 'Gold Spot / US Dollar (XAUUSD)',
    quoteLabel: 'XAU/USD',
    category: 'METAL',
    tickSize: 0.01,
    decimals: 2,
    minLotSize: 0.01,
    lotStep: 0.01,
    unitLabel: 'oz (1 std lot = 100 oz)',
    contractSize: 1,
    defaultLeverage: 10,
    maxRecommendedLeverage: 30,
    binanceSpotSymbol: 'PAXGUSDT',
    binanceFuturesSymbol: 'PAXGUSDT',
    krakenPair: 'PAXGUSD',
    yahooSymbols: ['XAUUSD=X', 'GC=F'],
    goldApiCode: 'XAU',
    capabilities: {
      spotWs: true,
      l2OrderBook: false,
      aggTradesCvd: false,
      futuresOiFunding: false,
      forceOrderLiquidationWs: false,
    },
  },
  XAGUSD: {
    symbol: 'XAGUSD',
    shortLabel: 'SILVER',
    displayName: 'Silver Spot / US Dollar (XAGUSD)',
    quoteLabel: 'XAG/USD',
    category: 'METAL',
    tickSize: 0.001,
    decimals: 3,
    minLotSize: 1,
    lotStep: 0.1,
    unitLabel: 'oz (1 std lot = 5,000 oz)',
    contractSize: 1,
    defaultLeverage: 5,
    maxRecommendedLeverage: 20,
    krakenPair: 'XAGUSD',
    yahooSymbols: ['XAGUSD=X', 'SI=F'],
    goldApiCode: 'XAG',
    capabilities: {
      spotWs: false,
      l2OrderBook: false,
      aggTradesCvd: false,
      futuresOiFunding: false,
      forceOrderLiquidationWs: false,
    },
  },
  USOIL: {
    symbol: 'USOIL',
    shortLabel: 'OIL',
    displayName: 'WTI Crude Oil (USOIL / CL=F)',
    quoteLabel: 'WTI/USD',
    category: 'ENERGY',
    tickSize: 0.01,
    decimals: 2,
    minLotSize: 1,
    lotStep: 1,
    unitLabel: 'bbl (1 contract = 1,000 bbl)',
    contractSize: 1,
    defaultLeverage: 5,
    maxRecommendedLeverage: 20,
    yahooSymbols: ['CL=F', 'BZ=F'],
    capabilities: {
      spotWs: false,
      l2OrderBook: false,
      aggTradesCvd: false,
      futuresOiFunding: false,
      forceOrderLiquidationWs: false,
    },
  },
};

export const DEEEPR_ASSET_ORDER: DeeeprAssetSymbol[] = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'XAUUSD',
  'XAGUSD',
  'USOIL',
];

export const DEEEPR_TIMEFRAMES: DeeeprTimeframe[] = [
  '15M',
  '30M',
  '1H',
  '4H',
  '1D',
  '1W',
];

export function formatAssetPrice(
  value: number | null | undefined,
  symbol: DeeeprAssetSymbol
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'DATA UNAVAILABLE';
  }
  const spec = DEEEPR_ASSET_SPECS[symbol];
  return value.toLocaleString('en-US', {
    minimumFractionDigits: spec.decimals,
    maximumFractionDigits: spec.decimals,
  });
}

export function roundToAssetTick(
  value: number,
  symbol: DeeeprAssetSymbol
): number {
  const spec = DEEEPR_ASSET_SPECS[symbol];
  const factor = Math.pow(10, spec.decimals);
  return Math.round((value / spec.tickSize) * spec.tickSize * factor) / factor;
}

export interface DataFeedMeta {
  source: string;
  status: FeedHealthStatus;
  lastUpdatedMs: number | null;
  stale: boolean;
  staleReason: string | null;
  proxyNote: string | null;
  latencyMs: number | null;
}

export interface OhlcCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closed: boolean;
}

export interface TimeframeCandles {
  tf: DeeeprTimeframe;
  candles: OhlcCandle[];
  closedCandles: OhlcCandle[];
  liveCandle: OhlcCandle | null;
  atr14: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  adx14: number | null;
  bbWidthPct: number | null;
  meta: DataFeedMeta;
}

export interface LiveQuoteSnapshot {
  symbol: DeeeprAssetSymbol;
  price: number | null;
  bid: number | null;
  ask: number | null;
  spreadPct: number | null;
  change24hPct: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24hUsd: number | null;
  meta: DataFeedMeta;
}

export interface OrderBookLevel {
  price: number;
  quantity: number;
  notionalUsd: number;
}

export interface OrderBookWall {
  side: 'BID' | 'ASK';
  price: number;
  notionalUsd: number;
  distancePct: number;
  significanceXAvg: number;
}

export interface RawOrderBookSnapshot {
  symbol: DeeeprAssetSymbol;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  bestBid: number | null;
  bestAsk: number | null;
  prevBestBidVolumeUsd: number | null;
  prevBestAskVolumeUsd: number | null;
  meta: DataFeedMeta;
}

export interface AggTradeSample {
  id: string;
  price: number;
  quantity: number;
  notionalUsd: number;
  isBuyerMaker: boolean; // false = aggressive market buy, true = aggressive market sell
  timestampMs: number;
}

export interface RawDerivativesSnapshot {
  symbol: DeeeprAssetSymbol;
  openInterestContracts: number | null;
  openInterestUsd: number | null;
  openInterestChangePct24h: number | null;
  fundingRate: number | null;
  fundingRateAnnualizedPct: number | null;
  markPrice: number | null;
  indexPrice: number | null;
  perpSpotBasisPct: number | null;
  longShortAccountRatio: number | null;
  takerBuySellRatio: number | null;
  forceOrders: Array<{
    side: 'BUY' | 'SELL';
    price: number;
    notionalUsd: number;
    timestampMs: number;
  }>;
  meta: DataFeedMeta;
}

export interface MacroMarketSnapshot {
  dxyPrice: number | null;
  dxyChangePct: number | null;
  dxy5dChangePct?: number | null;
  dxyMa10?: number | null;
  dxyMeta: DataFeedMeta;
  us10yYield: number | null;
  us10yChangePct: number | null;
  us10yMeta: DataFeedMeta;
  btcDominancePct: number | null;
  usdtDominancePct: number | null;
  usdtDomChange24hPct?: number | null;
  cryptoTotalMcapUsd: number | null;
  cryptoMcapChange24hPct?: number | null;
  cryptoGlobalMeta: DataFeedMeta;
  fearGreedIndex?: number | null;
  fearGreedLabel?: string | null;
  fearGreedPrev?: number | null;
  eurUsd?: number | null;
  eurUsdChangePct?: number | null;
  usdJpy?: number | null;
  usdJpyChangePct?: number | null;
  usdInr?: number | null;
  sp500Price?: number | null;
  sp500ChangePct?: number | null;
  goldSilverRatio?: number | null;
  usTreasuryAvgRatePct?: number | null;
}

export interface MarketFundamentalsSnapshot {
  symbol: DeeeprAssetSymbol;
  status: FeedHealthStatus;
  source: string;
  fetchedAtMs: number | null;
  marketCapUsd: number | null;
  marketCapChange24hPct: number | null;
  volume24hUsd: number | null;
  volumeToMcapPct: number | null;
  circulatingSupply: number | null;
  maxSupply: number | null;
  supplyIssuedPct: number | null;
  athPrice: number | null;
  pctFromAth: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  betaValue: number | null;
  btcMempoolFeeSatVb: number | null;
  btcDifficultyRetargetPct: number | null;
  goldSilverRatio: number | null;
  realizedVol30dPct: number | null;
  high30d: number | null;
  low30d: number | null;
  pctFrom30dHigh: number | null;
  mcxParityInrNote: string | null;
  fundamentalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  hinglishSummary: string;
}

export interface GlobalWorldContext {
  riskRegime: 'RISK_ON' | 'RISK_OFF' | 'MIXED' | 'UNAVAILABLE';
  dxyPrice: number | null;
  dxyChangePct: number | null;
  dxy5dChangePct: number | null;
  dxyVsMa10Pct: number | null;
  eurUsd: number | null;
  eurUsdChangePct: number | null;
  usdJpy: number | null;
  usdJpyChangePct: number | null;
  usdInr: number | null;
  sp500Price: number | null;
  sp500ChangePct: number | null;
  us10yYield: number | null;
  usTreasuryAvgRatePct: number | null;
  fearGreedIndex: number | null;
  fearGreedLabel: string | null;
  globalCryptoMcapUsd: number | null;
  globalCryptoMcapChange24hPct: number | null;
  usdtDominancePct: number | null;
  usdtDomChange24hPct: number | null;
  btcDominancePct: number | null;
  goldSilverRatio: number | null;
  sources: string[];
  hinglishSummary: string;
}

export interface MultiTimeframeBundle {
  symbol: DeeeprAssetSymbol;
  activeTimeframe: DeeeprTimeframe;
  quote: LiveQuoteSnapshot;
  candlesByTf: Partial<Record<DeeeprTimeframe, TimeframeCandles>>;
  orderBook: RawOrderBookSnapshot;
  aggTrades: {
    trades: AggTradeSample[];
    meta: DataFeedMeta;
  };
  derivatives: RawDerivativesSnapshot;
  macro: MacroMarketSnapshot;
  fundamentals?: MarketFundamentalsSnapshot | null;
  dataHealthOverall: FeedHealthStatus;
  missingData: string[];
  warnings: string[];
  fetchedAtMs: number;
}

export type SwingLabel = 'HH' | 'HL' | 'LH' | 'LL';

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: 'HIGH' | 'LOW';
  label: SwingLabel | null;
  scope: 'INTERNAL' | 'EXTERNAL';
}

export type StructureEventType = 'BOS' | 'CHoCH' | 'MSS' | 'SFP';

export interface StructureEvent {
  id: string;
  type: StructureEventType;
  direction: 'BULLISH' | 'BEARISH';
  tf: DeeeprTimeframe;
  brokenLevel: number;
  closePrice: number;
  atrMultipleBeyond: number;
  timestamp: number;
  scope: 'INTERNAL' | 'EXTERNAL';
  confirmedByClose: boolean;
}

export type LiquidityPoolType =
  | 'BSL'
  | 'SSL'
  | 'EQH'
  | 'EQL'
  | 'PDH'
  | 'PDL'
  | 'PWH'
  | 'PWL'
  | 'ASIA_H'
  | 'ASIA_L'
  | 'LONDON_H'
  | 'LONDON_L'
  | 'NY_H'
  | 'NY_L'
  | 'INDUCEMENT'
  | 'LIQUIDITY_VOID';

export interface LiquidityPool {
  id: string;
  type: LiquidityPoolType;
  side: 'BUY_SIDE' | 'SELL_SIDE' | 'NEUTRAL';
  tf: DeeeprTimeframe;
  price: number;
  bandLow: number;
  bandHigh: number;
  swept: boolean;
  reclaimed: boolean;
  sweptTimestamp: number | null;
  strength: number;
  touches: number;
}

export type InstitutionalZoneKind =
  | 'OB'
  | 'BREAKER'
  | 'MITIGATION'
  | 'REJECTION'
  | 'FVG'
  | 'IFVG'
  | 'BPR'
  | 'SUPPLY'
  | 'DEMAND';

export type ZoneStatus = 'UNTESTED' | 'TESTED' | 'MITIGATED' | 'INVALIDATED';

export interface InstitutionalZone {
  id: string;
  kind: InstitutionalZoneKind;
  bias: 'BULLISH' | 'BEARISH';
  tf: DeeeprTimeframe;
  upper: number;
  lower: number;
  midpoint: number;
  createdAt: number;
  strength: number; // 0-100
  status: ZoneStatus;
  testCount: number;
  mitigationPct: number;
  historicalReactionPct: number | null;
  displacementAtr: number;
  contested: boolean;
  label: string;
}

export interface SmcTrendline {
  id: string;
  kind: 'SUPPORT_ASCENDING' | 'RESISTANCE_DESCENDING';
  tf: DeeeprTimeframe;
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  slope: number;
  touches: number;
  broken: boolean;
  active: boolean;
  label: string;
}

export interface IntermarketRelationshipAnalysis {
  assetCategory: AssetCategory;
  referenceIndexName: string; // 'USDT.D (Tether Dominance)' or 'DXY & Real Yields'
  referencePrice: number | null;
  referenceChange24hPct: number | null;
  referenceTrend: 'RISING' | 'FALLING' | 'NEUTRAL';
  correlationState: 'INVERSE_CONFIRMED' | 'DIVERGENT_CONFLICT' | 'NEUTRAL_NOISE';
  macroPermission: 'PERMIT_LONG' | 'PERMIT_SHORT' | 'VETO_LONG' | 'VETO_SHORT' | 'NEUTRAL';
  detailedExplanation: string;
  hinglishSummary: string;
}

export interface VolumeProfileLevels {
  poc: number | null;
  vah: number | null;
  val: number | null;
  vwap: number | null;
  sessionVwap: number | null;
}

export interface PremiumDiscountMap {
  rangeHigh: number;
  rangeLow: number;
  equilibrium: number;
  positionRatioP: number; // 0..1
  zoneLabel: 'DEEP_DISCOUNT' | 'DISCOUNT' | 'EQUILIBRIUM_NO_TRADE' | 'PREMIUM' | 'DEEP_PREMIUM';
}

export interface SmcTimeframeAnalysis {
  tf: DeeeprTimeframe;
  trend: 'BULLISH' | 'BEARISH' | 'RANGE';
  lastClosedBarTime: number | null;
  lastClosedPrice: number | null;
  atr14: number | null;
  swings: SwingPoint[];
  events: StructureEvent[];
  zones: InstitutionalZone[];
  liquidityPools: LiquidityPool[];
  trendlines: SmcTrendline[];
  premiumDiscount: PremiumDiscountMap | null;
  volumeProfile: VolumeProfileLevels;
  displacementDetected: boolean;
  lastSweepEvent: LiquidityPool | null;
  retestHeld: boolean;
  notes: string[];
}

export interface SmcMultiTimeframeReport {
  symbol: DeeeprAssetSymbol;
  executionTf: DeeeprTimeframe;
  byTimeframe: Partial<Record<DeeeprTimeframe, SmcTimeframeAnalysis>>;
  dailyContext: 'STRONG_BULLISH' | 'BULLISH' | 'NEUTRAL' | 'BEARISH' | 'STRONG_BEARISH';
  bias4H: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  setup1H: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  trigger15M: 'BULLISH' | 'BEARISH' | 'NONE';
  htfAllowedDirection: 'LONG' | 'SHORT' | 'BOTH_EDGES_ONLY' | 'NONE';
  alignmentScore: number; // 0-100
  nearestValidDemand: InstitutionalZone | null;
  nearestValidSupply: InstitutionalZone | null;
  activeLiquiditySweep: LiquidityPool | null;
  trendlines: SmcTrendline[];
  keySrLevels: Array<{
    level: number;
    kind: 'SUPPORT' | 'RESISTANCE' | 'PDH' | 'PDL' | 'PWH' | 'PWL' | 'POC';
    tf: DeeeprTimeframe;
    touches: number;
  }>;
  summary: string;
}

export interface OrderFlowReport {
  symbol: DeeeprAssetSymbol;
  orderBook: {
    status: FeedHealthStatus;
    source: string;
    bidNotionalTop20: number | null;
    askNotionalTop20: number | null;
    imbalanceRatio: number | null; // -1..+1 (>0 bids dominate)
    restingBidWalls: OrderBookWall[];
    restingAskWalls: OrderBookWall[];
    liquidityAdditionShiftNote: string | null;
  };
  cvd: {
    status: FeedHealthStatus;
    source: string;
    windowTradesCount: number;
    aggressiveBuyUsd: number | null;
    aggressiveSellUsd: number | null;
    netDeltaUsd: number | null;
    deltaDivergence: 'BULLISH_DIV' | 'BEARISH_DIV' | 'NONE' | 'UNAVAILABLE';
    absorption: 'BULLISH_ABSORPTION' | 'BEARISH_ABSORPTION' | 'NONE' | 'UNAVAILABLE';
  };
  derivatives: {
    status: FeedHealthStatus;
    source: string;
    openInterestUsd: number | null;
    oiChangePct24h: number | null;
    fundingRatePct: number | null;
    perpSpotBasisPct: number | null;
    longShortAccountRatio: number | null;
    takerBuySellRatio: number | null;
    oiPriceRegime: string;
  };
  liquidations: {
    status: FeedHealthStatus;
    sourceLabel: 'OBSERVED_FORCE_ORDERS' | 'ESTIMATED_FROM_OI_SWINGS' | 'DATA_UNAVAILABLE';
    observedForceOrdersCount: number;
    shortSqueezeRisk: 'HIGH' | 'MODERATE' | 'LOW' | 'UNAVAILABLE';
    longSqueezeRisk: 'HIGH' | 'MODERATE' | 'LOW' | 'UNAVAILABLE';
    clusters: Array<{
      side: 'SHORT_LIQ_ABOVE' | 'LONG_LIQ_BELOW';
      price: number;
      estimatedNotionalUsd: number | null;
      leverageTag: string;
      isEstimated: boolean;
    }>;
  };
  trapsAndExhaustion: {
    breakoutTrap: 'BULL_TRAP' | 'BEAR_TRAP' | 'NONE';
    failedAuction: boolean;
    liquidityExhaustion: boolean;
    notes: string[];
  };
  overallBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  flowScore: number; // 0-100
  warnings: string[];
}

export type MarketRegimeType =
  | 'STRONG_BULLISH_TREND'
  | 'STRONG_BEARISH_TREND'
  | 'SIDEWAYS_RANGE'
  | 'ACCUMULATION'
  | 'DISTRIBUTION'
  | 'HIGH_VOLATILITY'
  | 'LOW_VOLATILITY'
  | 'BREAKOUT'
  | 'POTENTIAL_REVERSAL';

export interface MarketRegimeReport {
  regime: MarketRegimeType;
  label: string;
  adx14: number | null;
  atrPct: number | null;
  bbWidthPct: number | null;
  strategyMode: 'TREND_PULLBACK' | 'RANGE_MEAN_REVERSION' | 'BREAKOUT_RETEST' | 'DEFENSIVE_WAIT';
  slAtrMultiplier: number;
  minRRRequired: number;
  chasingThresholdAtr: number;
  explanation: string;
}

export type EvidenceLaneName = 'TECHNICAL' | 'FLOW' | 'MACRO' | 'NEWS';

export interface EvidenceLaneReport {
  lane: EvidenceLaneName;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  evidenceStrength: number; // 0-100
  weightApplied: number; // 0..1
  timestampMs: number | null;
  source: string;
  dataStatus: FeedHealthStatus;
  explanation: string;
  keyMetrics: Array<{ label: string; value: string }>;
  conflictingEvidence: string[];
  vetoActive: boolean;
  vetoReason: string | null;
}

export type EntryMethodType =
  | 'CONFIRMATION_ENTRY'
  | 'RETEST_ENTRY'
  | 'LIMIT_ORDER_IN_ZONE'
  | 'BREAKOUT_RETEST'
  | 'LIQUIDITY_SWEEP_REVERSAL'
  | 'NONE';

export type VerdictDirection = 'LONG' | 'SHORT' | 'WAIT';

export interface TradeLogicBreakdown {
  headline: string;
  directionLogicHinglish: string;
  locationReason: string;
  triggerProof: string;
  slTargetReason: string;
  intermarketReason: string;
  orderFlowReason: string;
  whyOtherSideRejected: string;
  antiFlipLockStatus: string;
  technicalSummaryHinglish?: string;
  fundamentalReason?: string;
  microReason?: string;
  macroReason?: string;
  newsReason?: string;
  globalWorldReason?: string;
}

export type MasterDisplayState = 'WAIT' | 'ARMED-LONG' | 'ARMED-SHORT' | 'LONG' | 'SHORT';

export interface LiveNewsHeadlineItem {
  title: string;
  source: string;
  publishedAtMs: number;
  url: string;
  sentimentHint: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface LiveNewsDigestSummary {
  status: FeedHealthStatus;
  source: string;
  fetchedAtMs: number | null;
  headlines: LiveNewsHeadlineItem[];
  error: string | null;
}

export interface TradePlan {
  direction: VerdictDirection;
  setupGrade: 'A+' | 'A' | 'B' | 'WAIT';
  entryMethod: EntryMethodType;
  entryZone: {
    low: number | null;
    high: number | null;
    optimal: number | null;
    worstEdge: number | null;
    zoneLabel: string;
  };
  stopLoss: number | null;
  stopDistancePts: number | null;
  stopDistanceAtr: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  rrTp3: number | null;
  minRequiredRR: number;
  invalidationLevel: number | null;
  invalidationCondition: string;
  timeStopCandles: number;
  distanceFromZoneAtr: number | null;
  isChasing: boolean;
  opposingRoomR: number | null;
  locationValid: boolean;
  locationType: 'L1_RETEST' | 'L2_BREAKOUT_RETEST' | 'L3_SWEEP_RECLAIM' | 'NONE';
  keyDrivers: string[];
  missingConditions: string[];
  detailedReasoning: string;
  cooldownActive?: boolean;
  cooldownMessage?: string | null;
  logicBreakdown?: TradeLogicBreakdown;
}

export interface MasterDecisionPacket {
  id: string;
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  verdict: VerdictDirection;
  armedState?: MasterDisplayState;
  assetPrice: number | null;
  change24hPct: number | null;
  rsi14: number | null;
  regime: MarketRegimeReport;
  intermarket: IntermarketRelationshipAnalysis;
  smcReport: SmcMultiTimeframeReport;
  orderFlow: OrderFlowReport;
  lanes: EvidenceLaneReport[];
  fundamentals?: MarketFundamentalsSnapshot | null;
  globalWorld?: GlobalWorldContext | null;
  newsDigest?: LiveNewsDigestSummary | null;
  setupQualityScore: number; // 0-100
  longQualityScore: number;
  shortQualityScore: number;
  historicalWinRate: number | null; // null until n >= 30
  historicalSampleSize: number;
  calibratedConfidence: number; // min(60, SQ) if n < 30 else Wilson lower bound
  confidenceBasis: string;
  plan: TradePlan;
  warnings: string[];
  missingData: string[];
  evaluatedAtMs: number;
  evaluatedCandleCloseTime: number | null;
}

export type SignalLifecycleState =
  | 'DEVELOPING'
  | 'CONFIRMED'
  | 'ENTRY_TRIGGERED'
  | 'ACTIVE'
  | 'TP1_HIT'
  | 'TP2_HIT'
  | 'TP3_HIT'
  | 'SL_HIT'
  | 'INVALIDATED';

export interface SignalRevisionEntry {
  timestampMs: number;
  fromState: SignalLifecycleState | 'NONE';
  toState: SignalLifecycleState;
  reason: string;
  priceAtEvent: number;
  candleCloseTime: number | null;
}

export interface TrackedSignalRecord {
  id: string;
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  direction: 'LONG' | 'SHORT';
  createdAtMs: number;
  signalCandleCloseTime: number | null;
  lastClosedCandleTime: number | null;
  state: SignalLifecycleState;
  entryMethod: EntryMethodType;
  entryZoneLow: number;
  entryZoneHigh: number;
  plannedEntry: number;
  filledEntry: number | null;
  stopLoss: number;
  initialStopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  tp3Hit: boolean;
  movedToBreakeven: boolean;
  invalidationLevel: number;
  invalidationCondition: string;
  setupQualityScore: number;
  regimeLabel: string;
  keyDrivers: string[];
  laneBiases: Record<EvidenceLaneName, 'BULLISH' | 'BEARISH' | 'NEUTRAL'>;
  closedAtMs: number | null;
  exitPrice: number | null;
  realizedR: number | null;
  realizedPct: number | null;
  mfeR: number;
  maeR: number;
  revisions: SignalRevisionEntry[];
}

export interface PositionSizingInput {
  symbol: DeeeprAssetSymbol;
  accountBalanceUsd: number;
  riskPercent: number;
  maxAcceptableLossUsd: number;
  leverage: number;
  dailyLossLimitUsd: number;
  maxTradesPerDay: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
}

export interface PositionSizingOutput {
  valid: boolean;
  reason: string | null;
  allowedRiskUsd: number;
  stopDistancePts: number;
  stopDistancePct: number;
  positionUnits: number;
  positionNotionalUsd: number;
  requiredMarginUsd: number;
  slLossUsd: number;
  tp1ProfitUsd: number | null;
  tp2ProfitUsd: number | null;
  tp3ProfitUsd: number | null;
  rrTp1: number | null;
  rrTp2: number | null;
  rrTp3: number | null;
  overLeverageWarning: string | null;
}

export interface DailyRiskGuardState {
  dateKey: string;
  tradesToday: number;
  realizedPnlUsdToday: number;
  consecutiveLossesToday: number;
  dailyLossLimitReached: boolean;
  maxTradesReached: boolean;
  lossRecoveryLockActive: boolean;
}

export interface AlertRule {
  id: string;
  symbol: DeeeprAssetSymbol;
  conditionType: 'PRICE_ABOVE' | 'PRICE_BELOW' | 'SIGNAL_CONFIRMED' | 'INVALIDATION_BREACHED';
  targetPrice: number | null;
  active: boolean;
  triggeredAtMs: number | null;
  note: string;
  createdAtMs: number;
}

export interface PaperTradeOrder {
  id: string;
  symbol: DeeeprAssetSymbol;
  direction: 'LONG' | 'SHORT';
  status: 'OPEN' | 'CLOSED';
  entryPrice: number;
  units: number;
  notionalUsd: number;
  leverage: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  openedAtMs: number;
  closedAtMs: number | null;
  exitPrice: number | null;
  realizedPnlUsd: number | null;
  signalId: string | null;
}

export interface BacktestRequest {
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  feeBpsPerSide: number;
  slippageBpsPerSide: number;
  fundingBpsPer8h: number;
  initialCapitalUsd: number;
  riskPerTradePct: number;
}

export interface BacktestTradeRecord {
  id: number;
  split: 'IN_SAMPLE' | 'OUT_OF_SAMPLE';
  direction: 'LONG' | 'SHORT';
  regime: MarketRegimeType;
  setupQualityScore: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  outcome: 'TP1_PARTIAL_SL' | 'TP2' | 'TP3' | 'SL_HIT' | 'INVALIDATED' | 'TIME_STOP';
  netPnlUsd: number;
  netR: number;
  feesAndFundingUsd: number;
}

export interface BacktestMetrics {
  sampleSize: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  wilsonLowerBoundPct: number | null;
  profitFactor: number | null;
  avgR: number | null;
  expectancyR: number | null;
  maxDrawdownPct: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  netReturnPct: number;
  endingCapitalUsd: number;
}

export interface BacktestReport {
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  source: string;
  barsTested: number;
  startTime: number | null;
  endTime: number | null;
  overall: BacktestMetrics;
  inSample: BacktestMetrics;
  outOfSample: BacktestMetrics;
  longMetrics: BacktestMetrics;
  shortMetrics: BacktestMetrics;
  regimeBreakdown: Array<{
    regime: MarketRegimeType;
    trades: number;
    winRatePct: number | null;
    avgR: number | null;
  }>;
  trades: BacktestTradeRecord[];
  statusMessage: string;
  executedAtMs: number;
}
