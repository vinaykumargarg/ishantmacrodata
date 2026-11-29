import { runWalkForwardBacktest } from '../backtestEngine';
import { evaluateFourLaneDecision } from '../fourLaneDecisionEngine';
import { buildTimeframeCandles, getTimeframeSeconds } from '../marketDataService';
import { analyzeOrderFlow } from '../orderFlowEngine';
import { calculatePositionSizing } from '../positionRiskCalculator';
import {
  advanceLifecycleOnClosedCandle,
  getImmutableLedger,
  reconcileDecisionWithLifecycle,
} from '../signalLifecycleStore';
import { analyzeMultiTimeframeSmc } from '../smcStructureEngine';
import {
  DEEEPR_ASSET_ORDER,
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  formatAssetPrice,
  LiveNewsDigestSummary,
  MultiTimeframeBundle,
  OhlcCandle,
} from '../types';
import {
  buildLiveGoldReasonOutput,
  calculatePositionSize,
  LiveCftcGoldCot,
} from '../../deeeprGoldEntryReasonEngine';

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected ${String(expected)} but got ${String(actual)}`);
  }
}

function assertNotEqual<T>(actual: T, unexpected: T, message?: string): void {
  if (actual === unexpected) {
    throw new Error(message || `Expected value not equal to ${String(unexpected)}`);
  }
}

function assertOk(condition: boolean, message?: string): void {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

const assert = {
  equal: assertEqual,
  notEqual: assertNotEqual,
  ok: assertOk,
};

function makeMeta(source: string) {
  return {
    source,
    status: 'LIVE' as const,
    lastUpdatedMs: Date.now(),
    stale: false,
    staleReason: null,
    proxyNote: null,
    latencyMs: 12,
  };
}

function generateDirectionalPullbackCandles(
  count: number,
  tf: DeeeprTimeframe,
  direction: 'UP' | 'DOWN' | 'CHOP',
  basePrice: number = 100,
  endTimeSec: number = Math.floor(Date.now() / 1000) - 3600
): OhlcCandle[] {
  const tfSec = getTimeframeSeconds(tf);
  const startTime = endTimeSec - count * tfSec;
  const bars: OhlcCandle[] = [];
  let p = basePrice;

  for (let i = 0; i < count; i++) {
    const t = startTime + i * tfSec;
    if (direction === 'CHOP') {
      const wave = Math.sin(i * 0.45) * 0.8;
      const open = p;
      const close = basePrice + wave;
      bars.push({
        time: t,
        open,
        high: Math.max(open, close) + 0.3,
        low: Math.min(open, close) - 0.3,
        close,
        volume: 1000,
        closed: true,
      });
      p = close;
      continue;
    }

    const dirMult = direction === 'UP' ? 1 : -1;
    // Steady zig-zag with impulse + shallow 3-bar pullback + OB bar + engulfing confirm at the end
    const phase = i % 14;
    let delta = 0;
    if (phase < 8) delta = 0.75 * dirMult; // Steady trend impulse
    else if (phase === 8) delta = -0.35 * dirMult; // Opposite candle (OB base candidate)
    else if (phase === 9 || phase === 10) delta = 1.65 * dirMult; // Strong displacement leaving OB + FVG
    else delta = -0.55 * dirMult; // Shallow pullback retesting OB

    // Craft final 7 bars cleanly as a textbook leg:
    // opposite OB candle -> strong displacement (+4.2 total) -> pullback directly into OB -> closed engulfing confirm right at zone edge
    const fromEnd = count - 1 - i;
    if (fromEnd === 6) delta = -0.8 * dirMult; // Opposite OB candle
    else if (fromEnd === 5) delta = 2.4 * dirMult; // Strong displacement leaving OB + FVG
    else if (fromEnd === 4) delta = 1.8 * dirMult; // Impulse swing high/low
    else if (fromEnd === 3) delta = -1.4 * dirMult; // Retracement start
    else if (fromEnd === 2) delta = -1.8 * dirMult; // Deeper pullback
    else if (fromEnd === 1) delta = -1.6 * dirMult; // Direct touch inside OB body
    else if (fromEnd === 0) delta = 0.9 * dirMult; // Closed confirmation engulfing bounce candle (>= 0.45 ATR) out of OB

    const open = Number(p.toFixed(4));
    const close = Number((open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + Math.abs(delta) * 0.25 + 0.12).toFixed(4));
    const low = Number((Math.min(open, close) - Math.abs(delta) * 0.25 - 0.12).toFixed(4));
    bars.push({
      time: t,
      open,
      high,
      low,
      close,
      volume: fromEnd === 4 || fromEnd === 0 ? 4200 : 1400,
      closed: true,
    });
    p = close;
  }

  return bars;
}

function buildScenarioBundle(
  symbol: DeeeprAssetSymbol,
  direction: 'UP' | 'DOWN' | 'CHOP'
): MultiTimeframeBundle {
  const nowSec = Math.floor(Date.now() / 1000) - 7200;
  const candles1D = generateDirectionalPullbackCandles(160, '1D', direction, 60000, nowSec);
  const candles4H = generateDirectionalPullbackCandles(160, '4H', direction, 65000, nowSec);
  const candles1H = generateDirectionalPullbackCandles(160, '1H', direction, 68000, nowSec);
  const candles15M = generateDirectionalPullbackCandles(160, '15M', direction, 69500, nowSec);

  const last15 = candles15M[candles15M.length - 1];
  const price = last15.close;

  return {
    symbol,
    activeTimeframe: '15M',
    quote: {
      symbol,
      price,
      bid: price - 0.5,
      ask: price + 0.5,
      spreadPct: 0.001,
      change24hPct: direction === 'UP' ? 2.4 : direction === 'DOWN' ? -2.4 : 0.1,
      high24h: price * 1.03,
      low24h: price * 0.97,
      volume24hUsd: 2_500_000_000,
      meta: makeMeta('Test Suite Mock Feed'),
    },
    candlesByTf: {
      '1D': buildTimeframeCandles(symbol, '1D', candles1D, makeMeta('Test 1D'), nowSec * 1000),
      '4H': buildTimeframeCandles(symbol, '4H', candles4H, makeMeta('Test 4H'), nowSec * 1000),
      '1H': buildTimeframeCandles(symbol, '1H', candles1H, makeMeta('Test 1H'), nowSec * 1000),
      '15M': buildTimeframeCandles(symbol, '15M', candles15M, makeMeta('Test 15M'), nowSec * 1000),
    },
    orderBook: {
      symbol,
      bids: [
        { price: price - 1, quantity: 12, notionalUsd: (price - 1) * 12 },
        { price: price - 2, quantity: 8, notionalUsd: (price - 2) * 8 },
      ],
      asks: [
        { price: price + 1, quantity: 6, notionalUsd: (price + 1) * 6 },
        { price: price + 2, quantity: 5, notionalUsd: (price + 2) * 5 },
      ],
      bestBid: price - 1,
      bestAsk: price + 1,
      prevBestBidVolumeUsd: null,
      prevBestAskVolumeUsd: null,
      meta: makeMeta('Test Book'),
    },
    aggTrades: {
      trades: Array.from({ length: 40 }, (_, k) => ({
        id: `t-${k}`,
        price,
        quantity: 0.5,
        notionalUsd: price * 0.5,
        isBuyerMaker: direction === 'DOWN' ? true : false,
        timestampMs: Date.now() - k * 500,
      })),
      meta: makeMeta('Test Tape'),
    },
    derivatives: {
      symbol,
      openInterestContracts: 80000,
      openInterestUsd: 80000 * price,
      openInterestChangePct24h: direction === 'CHOP' ? 0.1 : 3.2,
      fundingRate: 0.0001,
      fundingRateAnnualizedPct: 10.95,
      markPrice: price,
      indexPrice: price,
      perpSpotBasisPct: 0.01,
      longShortAccountRatio: 1.08,
      takerBuySellRatio: direction === 'UP' ? 1.25 : direction === 'DOWN' ? 0.78 : 1.0,
      forceOrders: [],
      meta: makeMeta('Test Futures'),
    },
    macro: {
      dxyPrice: 102.4,
      dxyChangePct: direction === 'UP' ? -0.4 : direction === 'DOWN' ? 0.45 : 0.05,
      dxyMeta: makeMeta('Test DXY'),
      us10yYield: 4.15,
      us10yChangePct: 0.0,
      us10yMeta: makeMeta('Test US10Y'),
      btcDominancePct: 58.2,
      usdtDominancePct: 5.4,
      cryptoTotalMcapUsd: 2.5e12,
      cryptoGlobalMeta: makeMeta('Test CG'),
    },
    dataHealthOverall: 'LIVE',
    missingData: [],
    warnings: [],
    fetchedAtMs: Date.now(),
  };
}

export function runDeeepr2RegressionSuite(): { passed: number; failed: string[] } {
  const failures: string[] = [];
  let passed = 0;

  const check = (name: string, fn: () => void) => {
    try {
      fn();
      passed++;
    } catch (err) {
      failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Test 1: All 8 Assets & Decimal Precision Formatting (zero missing-as-$0 bug)
  check('1. Asset Specs & Precision Formatting', () => {
    assert.equal(DEEEPR_ASSET_ORDER.length, 8);
    assert.equal(DEEEPR_ASSET_SPECS.XRPUSDT.decimals, 4);
    assert.equal(DEEEPR_ASSET_SPECS.XAGUSD.decimals, 3);
    assert.equal(formatAssetPrice(null, 'BTCUSDT'), 'DATA UNAVAILABLE');
    assert.equal(formatAssetPrice(1.3942, 'XRPUSDT'), '1.3942');
    assert.equal(formatAssetPrice(47.825, 'XAGUSD'), '47.825');
  });

  // Test 2: CHOP / Sideways Mid-Range Scenario enforces WAIT
  check('2. Sideways Mid-Range Scenario -> WAIT (No Forced Trade)', () => {
    const chopBundle = buildScenarioBundle('BTCUSDT', 'CHOP');
    const smc = analyzeMultiTimeframeSmc(chopBundle);
    const flow = analyzeOrderFlow(chopBundle, smc);
    const decision = evaluateFourLaneDecision(chopBundle, smc, flow, null);
    assert.equal(decision.verdict, 'WAIT', `Expected WAIT in chop, got ${decision.verdict}`);
    assert.ok(decision.plan.missingConditions.length > 0, 'WAIT must explain missing conditions');
    assert.equal(decision.historicalWinRate, null, 'Historical win rate must be null when n < 30');
    assert.ok(decision.confidenceBasis.includes('unproven'));
  });

  // Test 3: Bullish Alignment + OB Retest + Closed Trigger -> Strict LONG Verdict & Real R:R
  check('3. Bullish Trend Pullback -> Strict LONG & Real R:R Validation', () => {
    const upBundle = buildScenarioBundle('BTCUSDT', 'UP');
    const smc = analyzeMultiTimeframeSmc(upBundle);
    const flow = analyzeOrderFlow(upBundle, smc);
    const decision = evaluateFourLaneDecision(upBundle, smc, flow, null);
    assert.equal(smc.bias4H, 'BULLISH', `Expected 4H BULLISH, got ${smc.bias4H}`);
    assert.ok(decision.longQualityScore > decision.shortQualityScore, 'Long SQ should exceed Short SQ in uptrend');
    const pd15 = smc.byTimeframe['15M']?.premiumDiscount;
    const dem = smc.nearestValidDemand;
    const c15 = upBundle.candlesByTf['15M']?.closedCandles ?? [];
    const l1 = c15[c15.length - 1];
    const l2 = c15[c15.length - 2];
    assert.equal(
      decision.verdict,
      'LONG',
      `Expected LONG verdict on OB pullback, got ${decision.verdict}. Missing: ${decision.plan.missingConditions.join('; ')} | SQ L=${decision.longQualityScore} S=${decision.shortQualityScore} | pd=${JSON.stringify(pd15)} | dem=${dem?.label}[${dem?.lower}-${dem?.upper}] | l2Low=${l2?.low} l1Low=${l1?.low} l1Close=${l1?.close}`
    );
    assert.ok(decision.plan.stopLoss !== null && decision.plan.stopLoss < (decision.assetPrice ?? 0));
    assert.ok(decision.plan.tp2 !== null && decision.plan.tp2 > (decision.assetPrice ?? 0));
    assert.ok((decision.plan.rrTp2 ?? 0) >= decision.regime.minRRRequired);
  });

  // Test 4: Bearish Alignment + OB Retest + Closed Trigger -> Strict SHORT Verdict & Valid SL > Entry > TP
  check('4. Bearish Trend Pullback -> Strict SHORT & Structural Levels', () => {
    const downBundle = buildScenarioBundle('ETHUSDT', 'DOWN');
    const smc = analyzeMultiTimeframeSmc(downBundle);
    const flow = analyzeOrderFlow(downBundle, smc);
    const decision = evaluateFourLaneDecision(downBundle, smc, flow, null);
    assert.equal(smc.bias4H, 'BEARISH', `Expected 4H BEARISH, got ${smc.bias4H}`);
    assert.ok(decision.shortQualityScore > decision.longQualityScore, 'Short SQ should exceed Long SQ');
    assert.equal(
      decision.verdict,
      'SHORT',
      `Expected SHORT verdict on OB pullback, got ${decision.verdict}. Missing: ${decision.plan.missingConditions.join('; ')} | SQ L=${decision.longQualityScore} S=${decision.shortQualityScore}`
    );
    assert.ok(decision.plan.stopLoss !== null && decision.plan.stopLoss > (decision.assetPrice ?? 0));
    assert.ok(decision.plan.tp2 !== null && decision.plan.tp2 < (decision.assetPrice ?? 0));
    assert.ok((decision.plan.rrTp2 ?? 0) >= decision.regime.minRRRequired);
  });

  // Test 5: Anti-Flip Lifecycle & Immutable SL_HIT Ledger Preservation
  check('5. Signal Lifecycle Non-Flip & Immutable Loss Archive', () => {
    const upBundle = buildScenarioBundle('SOLUSDT', 'UP');
    const smc = analyzeMultiTimeframeSmc(upBundle);
    const flow = analyzeOrderFlow(upBundle, smc);
    const raw = evaluateFourLaneDecision(upBundle, smc, flow, null);
    const syntheticLong = {
      ...raw,
      verdict: 'LONG' as const,
      plan: {
        ...raw.plan,
        direction: 'LONG' as const,
        setupGrade: 'A' as const,
        entryMethod: 'CONFIRMATION_ENTRY' as const,
        entryZone: {
          low: 199,
          high: 201,
          optimal: 200,
          worstEdge: 201,
          zoneLabel: '15M Bullish OB',
        },
        stopLoss: 195,
        tp1: 207,
        tp2: 213,
        tp3: 220,
        rrTp1: 1,
        rrTp2: 2,
        rrTp3: 3.17,
        invalidationLevel: 195,
        invalidationCondition: 'Close below 195',
      },
    };
    const r1 = reconcileDecisionWithLifecycle(syntheticLong, null);
    assert.ok(r1.activeRecord !== null && r1.activeRecord.direction === 'LONG');

    // Attempt flip to SHORT while active thesis is unbroken
    const flipTry = { ...syntheticLong, verdict: 'SHORT' as const };
    const r2 = reconcileDecisionWithLifecycle(flipTry, null);
    assert.equal(r2.effectiveDecision.verdict, 'LONG', 'Must prevent intra-thesis direction flip');

    // Advance closed candle hitting SL (194 < 195) -> must archive SL_HIT cleanly
    const slBar: OhlcCandle = {
      time: Math.floor(Date.now() / 1000) + 1800,
      open: 199,
      high: 200,
      low: 194,
      close: 194.5,
      volume: 3000,
      closed: true,
    };
    const closedSig = advanceLifecycleOnClosedCandle(r2.activeRecord!, slBar);
    assert.equal(closedSig.state, 'SL_HIT');
    const ledger = getImmutableLedger();
    assert.ok(
      ledger.some((item) => item.id === closedSig.id && item.state === 'SL_HIT'),
      'SL_HIT losing trade must be permanently preserved in ledger'
    );
  });

  // Test 6: Capital Protection & Anti-Martingale Position Sizing
  check('6. Position Sizing & Anti-Martingale Drawdown Guard', () => {
    const normal = calculatePositionSizing(
      {
        symbol: 'XAUUSD',
        accountBalanceUsd: 10000,
        riskPercent: 1,
        maxAcceptableLossUsd: 100,
        leverage: 10,
        dailyLossLimitUsd: 300,
        maxTradesPerDay: 4,
        entryPrice: 2650,
        stopLoss: 2640,
        tp1: 2665,
        tp2: 2675,
        tp3: 2690,
      },
      {
        dateKey: '2026-11-29',
        tradesToday: 0,
        realizedPnlUsdToday: 0,
        consecutiveLossesToday: 0,
        dailyLossLimitReached: false,
        maxTradesReached: false,
        lossRecoveryLockActive: false,
      }
    );
    assert.equal(normal.valid, true);
    assert.equal(normal.positionUnits, 10);
    assert.equal(normal.rrTp2, 2.5);

    const afterLoss = calculatePositionSizing(
      {
        symbol: 'XAUUSD',
        accountBalanceUsd: 10000,
        riskPercent: 1,
        maxAcceptableLossUsd: 100,
        leverage: 10,
        dailyLossLimitUsd: 300,
        maxTradesPerDay: 4,
        entryPrice: 2650,
        stopLoss: 2640,
        tp1: 2665,
        tp2: 2675,
        tp3: 2690,
      },
      {
        dateKey: '2026-11-29',
        tradesToday: 1,
        realizedPnlUsdToday: -100,
        consecutiveLossesToday: 1,
        dailyLossLimitReached: false,
        maxTradesReached: false,
        lossRecoveryLockActive: false,
      }
    );
    assert.equal(afterLoss.positionUnits, 5, 'Must halve risk after consecutive loss (never martingale)');
  });

  // Test 7: Deterministic Walk-Forward Backtest (Zero Lookahead)
  check('7. Walk-Forward Backtest Execution', () => {
    const upBundle = buildScenarioBundle('BTCUSDT', 'UP');
    const report = runWalkForwardBacktest(upBundle, {
      symbol: 'BTCUSDT',
      timeframe: '15M',
      feeBpsPerSide: 5,
      slippageBpsPerSide: 2,
      fundingBpsPer8h: 1,
      initialCapitalUsd: 10000,
      riskPerTradePct: 1,
    });
    assert.equal(report.barsTested, 160);
    assert.ok(typeof report.statusMessage === 'string' && report.statusMessage.length > 10);
  });

  // Test 8: OTC Commodity (XAUUSD) Unavailable Order Book / Liquidation Honesty
  check('8. Gold/Silver/Oil Honest Unavailable Flow Labeling', () => {
    const goldBase = buildScenarioBundle('XAUUSD', 'UP');
    const goldBundle: MultiTimeframeBundle = {
      ...goldBase,
      orderBook: {
        ...goldBase.orderBook,
        bids: [],
        asks: [],
        bestBid: null,
        bestAsk: null,
        meta: { ...goldBase.orderBook.meta, status: 'UNAVAILABLE', source: 'Gold Spot OTC' },
      },
      aggTrades: {
        trades: [],
        meta: { ...goldBase.aggTrades.meta, status: 'UNAVAILABLE' },
      },
      derivatives: {
        ...goldBase.derivatives,
        openInterestContracts: null,
        openInterestUsd: null,
        openInterestChangePct24h: null,
        fundingRate: null,
        fundingRateAnnualizedPct: null,
        forceOrders: [],
        meta: { ...goldBase.derivatives.meta, status: 'UNAVAILABLE' },
      },
    };
    const smc = analyzeMultiTimeframeSmc(goldBundle);
    const flow = analyzeOrderFlow(goldBundle, smc);
    const dec = evaluateFourLaneDecision(goldBundle, smc, flow, null);
    assert.equal(flow.liquidations.sourceLabel, 'DATA_UNAVAILABLE');
    assert.equal(flow.liquidations.clusters.length, 0);
    const flowLane = dec.lanes.find((l) => l.lane === 'FLOW');
    assert.equal(flowLane?.dataStatus, 'UNAVAILABLE');
    assert.equal(flowLane?.weightApplied, 0);
  });

  // Test 9: Full 6-Pillar Trade Logic Breakdown & Global World + News Context
  check('9. Full 6-Pillar LogicBreakdown, Fundamentals & Global World Context', () => {
    const base = buildScenarioBundle('BTCUSDT', 'UP');
    const enrichedBundle: MultiTimeframeBundle = {
      ...base,
      macro: {
        ...base.macro,
        usdtDomChange24hPct: -1.15,
        sp500Price: 5980,
        sp500ChangePct: 0.92,
        eurUsd: 1.095,
        usdJpy: 158.2,
        usdInr: 85.4,
        fearGreedIndex: 32,
        fearGreedLabel: 'Fear',
        goldSilverRatio: 84.1,
      },
      fundamentals: {
        symbol: 'BTCUSDT',
        status: 'LIVE',
        source: 'CoinPaprika + Mempool',
        fetchedAtMs: Date.now(),
        marketCapUsd: 1_250_000_000_000,
        marketCapChange24hPct: 2.4,
        volume24hUsd: 28_000_000_000,
        volumeToMcapPct: 2.24,
        circulatingSupply: 19_900_000,
        maxSupply: 21_000_000,
        supplyIssuedPct: 94.76,
        athPrice: 126_000,
        pctFromAth: -44.2,
        change7dPct: 4.8,
        change30dPct: 9.1,
        betaValue: 1.0,
        btcMempoolFeeSatVb: 5,
        btcDifficultyRetargetPct: 1.8,
        goldSilverRatio: 84.1,
        realizedVol30dPct: 38.4,
        high30d: 75_000,
        low30d: 62_000,
        pctFrom30dHigh: -6.2,
        mcxParityInrNote: null,
        fundamentalBias: 'BULLISH',
        hinglishSummary: 'BTC strong spot demand aur ETF inflow support dikha raha hai.',
      },
    };
    const mockNews: LiveNewsDigestSummary = {
      status: 'LIVE',
      source: 'CoinDesk + Cointelegraph RSS',
      fetchedAtMs: Date.now(),
      headlines: [
        {
          title: 'Institutional ETF inflows rise as BTC breaks resistance',
          source: 'CoinDesk',
          url: 'https://example.com/1',
          publishedAtMs: Date.now() - 1800_000,
          sentimentHint: 'BULLISH',
        },
        {
          title: 'Treasury yields cool down ahead of Fed minutes',
          source: 'Cointelegraph',
          url: 'https://example.com/2',
          publishedAtMs: Date.now() - 3600_000,
          sentimentHint: 'BULLISH',
        },
      ],
      error: null,
    };
    const smc = analyzeMultiTimeframeSmc(enrichedBundle);
    const flow = analyzeOrderFlow(enrichedBundle, smc);
    const dec = evaluateFourLaneDecision(enrichedBundle, smc, flow, mockNews);

    assert.ok(Boolean(dec.globalWorld && dec.globalWorld.sources.length >= 2), 'GlobalWorld context must populate sources');
    assert.ok(dec.globalWorld !== undefined && dec.globalWorld !== null && dec.globalWorld.riskRegime !== 'UNAVAILABLE', 'GlobalWorld riskRegime should evaluate');
    assert.ok(Boolean(dec.plan.logicBreakdown?.technicalSummaryHinglish), 'Technical pillar reason required');
    assert.ok(Boolean(dec.plan.logicBreakdown?.fundamentalReason), 'Fundamental pillar reason required');
    assert.ok(Boolean(dec.plan.logicBreakdown?.microReason), 'Micro pillar reason required');
    assert.ok(Boolean(dec.plan.logicBreakdown?.macroReason), 'Macro pillar reason required');
    assert.ok(Boolean(dec.plan.logicBreakdown?.newsReason), 'News pillar reason required');
    assert.ok(Boolean(dec.plan.logicBreakdown?.globalWorldReason), 'Global World pillar reason required');
    assert.equal(dec.armedState, dec.verdict, 'Active LONG verdict must synchronize armedState');
  });

  // Test 10: Dynamic Intermarket Correlation (No Static Level False Veto)
  check('10. Dynamic Intermarket Correlation Without False Static Veto', () => {
    const cryptoBase = buildScenarioBundle('BTCUSDT', 'UP');
    const fallingUsdtDomBundle: MultiTimeframeBundle = {
      ...cryptoBase,
      macro: {
        ...cryptoBase.macro,
        usdtDominancePct: 8.45, // Previously false static veto (>= 7.8)
        usdtDomChange24hPct: -1.25, // Actually dropping strongly -> bullish crypto!
        cryptoGlobalMeta: makeMeta('CoinPaprika Global + Tether'),
      },
    };
    const cSmc = analyzeMultiTimeframeSmc(fallingUsdtDomBundle);
    const cFlow = analyzeOrderFlow(fallingUsdtDomBundle, cSmc);
    const cDec = evaluateFourLaneDecision(fallingUsdtDomBundle, cSmc, cFlow, null);
    assert.equal(cDec.intermarket.referenceTrend, 'FALLING', 'Falling USDT.D (-1.25%) must report FALLING trend');
    assert.equal(cDec.intermarket.macroPermission, 'PERMIT_LONG', 'Falling USDT.D (-1.25%) must permit BTC LONG');

    const goldBase = buildScenarioBundle('XAUUSD', 'UP');
    const fallingDxyBundle: MultiTimeframeBundle = {
      ...goldBase,
      macro: {
        ...goldBase.macro,
        dxyPrice: 104.2, // Previously above static 103.5
        dxyChangePct: -0.35, // Falling > 0.22% -> supports Gold LONG bias
      },
    };
    const gSmc = analyzeMultiTimeframeSmc(fallingDxyBundle);
    const gFlow = analyzeOrderFlow(fallingDxyBundle, gSmc);
    const gDec = evaluateFourLaneDecision(fallingDxyBundle, gSmc, gFlow, null);
    assert.equal(gDec.intermarket.referenceTrend, 'FALLING', 'Falling DXY (-0.35%) must report FALLING trend');
    assert.equal(gDec.intermarket.macroPermission, 'PERMIT_LONG', 'Falling DXY (-0.35%) must permit Gold LONG bias');

    const sharpDropDxyBundle: MultiTimeframeBundle = {
      ...goldBase,
      macro: { ...fallingDxyBundle.macro, dxyChangePct: -0.5 },
    };
    const gSharpDec = evaluateFourLaneDecision(sharpDropDxyBundle, gSmc, gFlow, null);
    assert.equal(gSharpDec.intermarket.macroPermission, 'VETO_SHORT', 'Sharp DXY drop (-0.50%) must veto Gold shorts');
  });

  // Test 11: Zone Touch Without Closed Trigger Produces ARMED-LONG (Wait-For-Trigger Consistency)
  check('11. Location-Valid Pending Trigger Transitions Cleanly to ARMED-LONG', () => {
    const upBundle = buildScenarioBundle('BTCUSDT', 'UP');
    const tf15Orig = upBundle.candlesByTf['15M']!;
    const base15 = tf15Orig.closedCandles.slice(0, -7);
    let cursor = base15[base15.length - 1].close;
    let cursorTime = base15[base15.length - 1].time;

    // Craft textbook pullback resting right inside the 15M Bullish OB zone without a bullish confirmation close
    const deltas = [-0.8, 2.2, 1.6, -1.7, -1.5, -1.05, -0.06];
    const craftedTail: OhlcCandle[] = deltas.map((d, idx) => {
      cursorTime += 900;
      const open = Number(cursor.toFixed(4));
      const close = Number((open + d).toFixed(4));
      const wick = idx === 6 ? 0.04 : Math.abs(d) * 0.18 + 0.08;
      const bar: OhlcCandle = {
        time: cursorTime,
        open,
        high: Number((Math.max(open, close) + wick).toFixed(4)),
        low: Number((Math.min(open, close) - wick).toFixed(4)),
        close,
        volume: idx === 1 ? 4200 : idx === 6 ? 550 : 1200,
        closed: true,
      };
      cursor = close;
      return bar;
    });
    const combined15 = [...base15, ...craftedTail];
    const finalTouch = combined15[combined15.length - 1];
    const nowSec = finalTouch.time + 900;
    const armedBundle: MultiTimeframeBundle = {
      ...upBundle,
      quote: {
        ...upBundle.quote,
        price: finalTouch.close,
      },
      orderBook: {
        ...upBundle.orderBook,
        meta: { ...upBundle.orderBook.meta, status: 'UNAVAILABLE' },
      },
      aggTrades: {
        ...upBundle.aggTrades,
        meta: { ...upBundle.aggTrades.meta, status: 'UNAVAILABLE' },
      },
      candlesByTf: {
        ...upBundle.candlesByTf,
        '15M': buildTimeframeCandles('BTCUSDT', '15M', combined15, tf15Orig.meta, nowSec * 1000),
      },
    };
    const smc = analyzeMultiTimeframeSmc(armedBundle);
    const flow = analyzeOrderFlow(armedBundle, smc);
    const dec = evaluateFourLaneDecision(armedBundle, smc, flow, null);
    assert.equal(dec.verdict, 'WAIT', 'Must wait for closed confirmation candle before active LONG');
    assert.equal(
      dec.armedState,
      'ARMED-LONG',
      `Expected ARMED-LONG at OB touch, got ${dec.armedState} (locValid=${dec.plan.locationValid}, missing=${dec.plan.missingConditions.join(' | ')})`
    );
  });

  // Test 12: Live Gold Entry & Reason Engine v2 (Daily 70-80 Pt & Swing 50-100 Pt Modes + Live CFTC COT + Zero Hardcoded 2720)
  check('12. Live Gold Entry Engine Modes, Dynamic Ladder & Honest Unavailable Disclosure', () => {
    const goldBase = buildScenarioBundle('XAUUSD', 'UP');
    const goldSmc = analyzeMultiTimeframeSmc(goldBase);
    const goldFlow = analyzeOrderFlow(goldBase, goldSmc);
    const goldDec = evaluateFourLaneDecision(goldBase, goldSmc, goldFlow, null);
    const mockCot: LiveCftcGoldCot = {
      status: 'LIVE',
      source: 'CFTC COMEX Gold #088691',
      reportDate: '2026-11-17',
      reportWeekLabel: '2026 Report Week 46',
      managedMoneyLong: 121994,
      managedMoneyShort: 19052,
      managedMoneyNet: 102942,
      managedMoneyWowDelta: -9399,
      percentile3y: 21,
      weeksSampled: 156,
      swapDealersNet: -189159,
      openInterest: 407834,
      nonReportableLongPct: 71,
      fetchedAtMs: Date.now(),
    };

    const dailyOut = buildLiveGoldReasonOutput({
      bundle: goldBase,
      smc: goldSmc,
      flow: goldFlow,
      masterDecision: goldDec,
      cftcCot: mockCot,
      newsDigest: null,
      tradingMode: 'DAILY_70_80',
      accountBalanceUsd: 10000,
      riskPct: 1,
    });
    assert.ok(dailyOut.currentPrice > 5000, 'Must use bundle spot price, not hardcoded 2720');
    assert.equal(dailyOut.positionsMap.cot.status, 'LIVE');
    assert.equal(dailyOut.positionsMap.cot.managedMoneyNetContracts, 102942);
    assert.equal(dailyOut.positionsMap.etf.status, 'UNAVAILABLE');
    assert.equal(dailyOut.positionsMap.etf.totalVaultTonnes, null, 'Unavailable ETF must be null, never fake tonnes');
    assert.ok(dailyOut.priceLadder.some((l) => l.kind === 'CURRENT'), 'Dynamic price ladder must contain live spot');

    const swingOut = buildLiveGoldReasonOutput({
      bundle: goldBase,
      smc: goldSmc,
      flow: goldFlow,
      masterDecision: goldDec,
      cftcCot: mockCot,
      newsDigest: null,
      tradingMode: 'SWING_50_100',
      accountBalanceUsd: 10000,
      riskPct: 1,
    });
    assert.equal(swingOut.tradingMode, 'SWING_50_100');
    if (dailyOut.plan && swingOut.plan) {
      assert.ok(
        swingOut.plan.tps[2].distancePts >= dailyOut.plan.tps[2].distancePts,
        'Swing 50-100 mode TP3 span should match or exceed intraday Daily 70-80 mode'
      );
      assert.ok(swingOut.plan.rrTp2 >= 2.0, `Expected TP2 R:R >= 2.0, got ${swingOut.plan.rrTp2}`);
    }

    const pos = calculatePositionSize(10000, 1, 20, 3668.5);
    assert.equal(pos.lotSize, 0.05);
    assert.equal(pos.contractValueUsd, 18343, 'Notional contract value must use live spot price (not 2700)');
  });

  return { passed, failed: failures };
}

// Auto-execute when invoked directly in Node test runner without Node-specific TS types
const runtimeProc = (globalThis as { process?: { argv?: string[]; exit?: (c: number) => void } })
  .process;
if (runtimeProc?.argv?.[1]?.includes('run_deeepr2_test')) {
  const { passed, failed } = runDeeepr2RegressionSuite();
  console.log(`DEEEPR AI 2.0 Regression Suite: ${passed} passed, ${failed.length} failed`);
  if (failed.length > 0) {
    for (const f of failed) console.error('FAIL:', f);
    runtimeProc.exit?.(1);
  }
}
