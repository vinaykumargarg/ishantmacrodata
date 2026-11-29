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
  MultiTimeframeBundle,
  OhlcCandle,
} from '../types';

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
