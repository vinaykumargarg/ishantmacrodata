import {
  computeWilsonLowerBoundPct,
  evaluateFourLaneDecision,
} from './fourLaneDecisionEngine';
import {
  buildTimeframeCandles,
  getTimeframeSeconds,
} from './marketDataService';
import { analyzeOrderFlow } from './orderFlowEngine';
import { analyzeMultiTimeframeSmc } from './smcStructureEngine';
import {
  BacktestMetrics,
  BacktestReport,
  BacktestRequest,
  BacktestTradeRecord,
  DeeeprTimeframe,
  MarketRegimeType,
  MultiTimeframeBundle,
  OhlcCandle,
} from './types';

function computeMetricsFromTrades(
  trades: BacktestTradeRecord[],
  initialCapitalUsd: number
): BacktestMetrics {
  const n = trades.length;
  if (n === 0) {
    return {
      sampleSize: 0,
      wins: 0,
      losses: 0,
      winRatePct: null,
      wilsonLowerBoundPct: null,
      profitFactor: null,
      avgR: null,
      expectancyR: null,
      maxDrawdownPct: 0,
      maxConsecutiveWins: 0,
      maxConsecutiveLosses: 0,
      netReturnPct: 0,
      endingCapitalUsd: initialCapitalUsd,
    };
  }

  let wins = 0;
  let losses = 0;
  let grossProfitUsd = 0;
  let grossLossUsd = 0;
  let rSum = 0;
  let equity = initialCapitalUsd;
  let peakEquity = initialCapitalUsd;
  let maxDdPct = 0;
  let curWins = 0;
  let curLosses = 0;
  let maxWins = 0;
  let maxLosses = 0;

  for (const t of trades) {
    rSum += t.netR;
    equity += t.netPnlUsd;
    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (dd > maxDdPct) maxDdPct = dd;

    if (t.netPnlUsd > 0) {
      wins++;
      grossProfitUsd += t.netPnlUsd;
      curWins++;
      curLosses = 0;
      if (curWins > maxWins) maxWins = curWins;
    } else {
      losses++;
      grossLossUsd += Math.abs(t.netPnlUsd);
      curLosses++;
      curWins = 0;
      if (curLosses > maxLosses) maxLosses = curLosses;
    }
  }

  const winRatePct = Number(((wins / n) * 100).toFixed(1));
  const avgR = Number((rSum / n).toFixed(2));
  const profitFactor =
    grossLossUsd > 0
      ? Number((grossProfitUsd / grossLossUsd).toFixed(2))
      : grossProfitUsd > 0
        ? 99
        : null;

  return {
    sampleSize: n,
    wins,
    losses,
    winRatePct,
    wilsonLowerBoundPct: computeWilsonLowerBoundPct(wins, n),
    profitFactor,
    avgR,
    expectancyR: avgR,
    maxDrawdownPct: Number(maxDdPct.toFixed(2)),
    maxConsecutiveWins: maxWins,
    maxConsecutiveLosses: maxLosses,
    netReturnPct: Number((((equity - initialCapitalUsd) / initialCapitalUsd) * 100).toFixed(2)),
    endingCapitalUsd: Number(equity.toFixed(2)),
  };
}

function emptyHistoricalBundleSlice(
  baseBundle: MultiTimeframeBundle,
  execTf: DeeeprTimeframe,
  sliceEndExecBar: OhlcCandle,
  execSlice: OhlcCandle[]
): MultiTimeframeBundle {
  const execCloseSec = sliceEndExecBar.time + getTimeframeSeconds(execTf);
  const candlesByTf: MultiTimeframeBundle['candlesByTf'] = {};

  for (const tfKey of ['1D', '4H', '1H', '30M', '15M', '1W'] as DeeeprTimeframe[]) {
    if (tfKey === execTf) {
      candlesByTf[tfKey] = buildTimeframeCandles(
        baseBundle.symbol,
        tfKey,
        execSlice.slice(-160),
        baseBundle.candlesByTf[tfKey]?.meta ?? {
          source: 'Historical Replay',
          status: 'LIVE',
          lastUpdatedMs: execCloseSec * 1000,
          stale: false,
          staleReason: null,
          proxyNote: null,
          latencyMs: 0,
        },
        execCloseSec * 1000
      );
      continue;
    }

    const srcTf = baseBundle.candlesByTf[tfKey];
    if (!srcTf) continue;
    const tfSec = getTimeframeSeconds(tfKey);
    // Strict anti-lookahead barrier: include ONLY higher/lower TF candles completely closed at or before execCloseSec
    const visibleBars = srcTf.candles
      .filter((c) => c.time + tfSec <= execCloseSec)
      .slice(-140);
    if (visibleBars.length >= 20) {
      candlesByTf[tfKey] = buildTimeframeCandles(
        baseBundle.symbol,
        tfKey,
        visibleBars,
        srcTf.meta,
        execCloseSec * 1000
      );
    }
  }

  return {
    symbol: baseBundle.symbol,
    activeTimeframe: execTf,
    quote: {
      symbol: baseBundle.symbol,
      price: sliceEndExecBar.close,
      bid: null,
      ask: null,
      spreadPct: null,
      change24hPct: null,
      high24h: sliceEndExecBar.high,
      low24h: sliceEndExecBar.low,
      volume24hUsd: null,
      meta: baseBundle.quote.meta,
    },
    candlesByTf,
    // L2 order book & spot tick tape aren't stored bar-by-bar historically -> zero lookahead leakage
    orderBook: {
      symbol: baseBundle.symbol,
      bids: [],
      asks: [],
      bestBid: null,
      bestAsk: null,
      prevBestBidVolumeUsd: null,
      prevBestAskVolumeUsd: null,
      meta: {
        source: 'Historical Replay',
        status: 'UNAVAILABLE',
        lastUpdatedMs: null,
        stale: false,
        staleReason: 'L2 historical depth unavailable during OHLC walk-forward replay',
        proxyNote: null,
        latencyMs: null,
      },
    },
    aggTrades: {
      trades: [],
      meta: {
        source: 'Historical Replay',
        status: 'UNAVAILABLE',
        lastUpdatedMs: null,
        stale: false,
        staleReason: 'Tick tape unavailable during historical replay',
        proxyNote: null,
        latencyMs: null,
      },
    },
    derivatives: {
      ...baseBundle.derivatives,
      openInterestChangePct24h: null,
      fundingRate: null,
      longShortAccountRatio: null,
      takerBuySellRatio: null,
      forceOrders: [],
      meta: {
        source: 'Historical Replay',
        status: 'UNAVAILABLE',
        lastUpdatedMs: null,
        stale: false,
        staleReason: 'Point-in-time historical funding unavailable per bar',
        proxyNote: null,
        latencyMs: null,
      },
    },
    macro: {
      ...baseBundle.macro,
      dxyPrice: null,
      dxyChangePct: null,
      dxyMeta: { ...baseBundle.macro.dxyMeta, status: 'UNAVAILABLE' },
      us10yYield: null,
      us10yChangePct: null,
      us10yMeta: { ...baseBundle.macro.us10yMeta, status: 'UNAVAILABLE' },
      btcDominancePct: null,
      usdtDominancePct: null,
      cryptoTotalMcapUsd: null,
      cryptoGlobalMeta: { ...baseBundle.macro.cryptoGlobalMeta, status: 'UNAVAILABLE' },
    },
    dataHealthOverall: 'LIVE',
    missingData: [],
    warnings: [],
    fetchedAtMs: execCloseSec * 1000,
  };
}

/**
 * Deterministic Walk-Forward Backtest Engine:
 * - Zero lookahead bias: each signal decision only receives closed candles strictly <= t.
 * - Next-bar execution with realistic fee + slippage + 8h funding deductions.
 * - Conservative fill ordering: stop-loss checked before take-profit on overlapping bars.
 */
export function runWalkForwardBacktest(
  bundle: MultiTimeframeBundle,
  req: BacktestRequest
): BacktestReport {
  const execTfData = bundle.candlesByTf[req.timeframe];
  const allBars = execTfData?.closedCandles ?? execTfData?.candles ?? [];

  if (allBars.length < 90) {
    const empty = computeMetricsFromTrades([], req.initialCapitalUsd);
    return {
      symbol: req.symbol,
      timeframe: req.timeframe,
      source: execTfData?.meta.source ?? 'Unavailable',
      barsTested: allBars.length,
      startTime: allBars[0]?.time ?? null,
      endTime: allBars[allBars.length - 1]?.time ?? null,
      overall: empty,
      inSample: empty,
      outOfSample: empty,
      longMetrics: empty,
      shortMetrics: empty,
      regimeBreakdown: [],
      trades: [],
      statusMessage: `INSUFFICIENT DATA: Need >= 90 closed ${req.timeframe} candles (only ${allBars.length} loaded).`,
      executedAtMs: Date.now(),
    };
  }

  const warmup = 70;
  const splitIdx = warmup + Math.floor((allBars.length - warmup) * 0.6);
  const trades: BacktestTradeRecord[] = [];
  let equity = req.initialCapitalUsd;
  let tradeSeq = 1;

  let i = warmup;
  while (i < allBars.length - 3) {
    const sliceEndBar = allBars[i];
    const execSlice = allBars.slice(Math.max(0, i - 140), i + 1);
    const barBundle = emptyHistoricalBundleSlice(
      bundle,
      req.timeframe,
      sliceEndBar,
      execSlice
    );
    const smc = analyzeMultiTimeframeSmc(barBundle);
    const flow = analyzeOrderFlow(barBundle, smc);
    const decision = evaluateFourLaneDecision(barBundle, smc, flow, null);

    if (
      decision.verdict === 'WAIT' ||
      decision.plan.stopLoss === null ||
      decision.plan.tp1 === null ||
      decision.plan.tp2 === null ||
      decision.plan.tp3 === null
    ) {
      i++;
      continue;
    }

    const dir = decision.verdict;
    const nextOpenBar = allBars[i + 1];
    const slippageMult = req.slippageBpsPerSide / 10000;
    const feeRate = req.feeBpsPerSide / 10000;

    // Enter on next bar open + adverse slippage
    const entryPrice =
      dir === 'LONG'
        ? nextOpenBar.open * (1 + slippageMult)
        : nextOpenBar.open * (1 - slippageMult);

    let activeSl = decision.plan.stopLoss;
    const initialSl = activeSl;
    const riskPts = Math.abs(entryPrice - initialSl);
    // Reject degenerate gap open already past SL
    if (
      riskPts <= 0 ||
      (dir === 'LONG' && entryPrice <= initialSl) ||
      (dir === 'SHORT' && entryPrice >= initialSl)
    ) {
      i++;
      continue;
    }

    const tp1 = decision.plan.tp1;
    const tp2 = decision.plan.tp2;
    const tp3 = decision.plan.tp3;
    const riskUsd = equity * (req.riskPerTradePct / 100);
    const units = riskUsd / riskPts;
    const entryNotional = units * entryPrice;

    let remainingShare = 1.0;
    let realizedGrossUsd = 0;
    let tp1Hit = false;
    let tp2Hit = false;
    let exitPrice = entryPrice;
    let exitTime = nextOpenBar.time;
    let outcome: BacktestTradeRecord['outcome'] = 'TIME_STOP';

    let j = i + 1;
    const maxHoldBar = Math.min(allBars.length - 1, i + 32);

    while (j <= maxHoldBar) {
      const b = allBars[j];
      const slTouched = dir === 'LONG' ? b.low <= activeSl : b.high >= activeSl;

      if (slTouched) {
        const fillSl =
          dir === 'LONG' ? activeSl * (1 - slippageMult) : activeSl * (1 + slippageMult);
        const legPnl =
          (dir === 'LONG' ? fillSl - entryPrice : entryPrice - fillSl) *
          units *
          remainingShare;
        realizedGrossUsd += legPnl;
        exitPrice = fillSl;
        exitTime = b.time;
        outcome = tp1Hit ? 'TP1_PARTIAL_SL' : 'SL_HIT';
        remainingShare = 0;
        break;
      }

      if (!tp1Hit && (dir === 'LONG' ? b.high >= tp1 : b.low <= tp1)) {
        tp1Hit = true;
        const fillTp1 =
          dir === 'LONG' ? tp1 * (1 - slippageMult) : tp1 * (1 + slippageMult);
        realizedGrossUsd +=
          (dir === 'LONG' ? fillTp1 - entryPrice : entryPrice - fillTp1) * units * 0.4;
        remainingShare -= 0.4;
        // Trail stop to breakeven
        activeSl = entryPrice;
      }

      if (!tp2Hit && (dir === 'LONG' ? b.high >= tp2 : b.low <= tp2)) {
        tp2Hit = true;
        const fillTp2 =
          dir === 'LONG' ? tp2 * (1 - slippageMult) : tp2 * (1 + slippageMult);
        realizedGrossUsd +=
          (dir === 'LONG' ? fillTp2 - entryPrice : entryPrice - fillTp2) * units * 0.3;
        remainingShare -= 0.3;
        outcome = 'TP2';
      }

      if (remainingShare > 0.01 && (dir === 'LONG' ? b.high >= tp3 : b.low <= tp3)) {
        const fillTp3 =
          dir === 'LONG' ? tp3 * (1 - slippageMult) : tp3 * (1 + slippageMult);
        realizedGrossUsd +=
          (dir === 'LONG' ? fillTp3 - entryPrice : entryPrice - fillTp3) *
          units *
          remainingShare;
        remainingShare = 0;
        exitPrice = fillTp3;
        exitTime = b.time;
        outcome = 'TP3';
        break;
      }

      j++;
    }

    if (remainingShare > 0.01) {
      const closeBar = allBars[Math.min(j, allBars.length - 1)];
      const fillClose =
        dir === 'LONG'
          ? closeBar.close * (1 - slippageMult)
          : closeBar.close * (1 + slippageMult);
      realizedGrossUsd +=
        (dir === 'LONG' ? fillClose - entryPrice : entryPrice - fillClose) *
        units *
        remainingShare;
      exitPrice = fillClose;
      exitTime = closeBar.time;
      if (!tp2Hit && !tp1Hit) outcome = 'TIME_STOP';
      else if (tp2Hit) outcome = 'TP2';
      else outcome = 'TP1_PARTIAL_SL';
    }

    const hoursHeld = Math.max(0, (exitTime - nextOpenBar.time) / 3600);
    const fundingPeriods = Math.floor(hoursHeld / 8);
    const fundingCostUsd = entryNotional * (req.fundingBpsPer8h / 10000) * fundingPeriods;
    const totalFeesUsd = entryNotional * feeRate * 2 + fundingCostUsd;
    const netPnlUsd = realizedGrossUsd - totalFeesUsd;
    const netR = riskUsd > 0 ? netPnlUsd / riskUsd : 0;

    equity += netPnlUsd;

    trades.push({
      id: tradeSeq++,
      split: i <= splitIdx ? 'IN_SAMPLE' : 'OUT_OF_SAMPLE',
      direction: dir,
      regime: decision.regime.regime,
      setupQualityScore: decision.setupQualityScore,
      entryTime: nextOpenBar.time,
      exitTime,
      entryPrice,
      exitPrice,
      stopLoss: initialSl,
      tp1,
      tp2,
      tp3,
      outcome,
      netPnlUsd: Number(netPnlUsd.toFixed(2)),
      netR: Number(netR.toFixed(2)),
      feesAndFundingUsd: Number(totalFeesUsd.toFixed(2)),
    });

    // Advance cursor strictly past exit bar to forbid overlapping duplicate entries
    i = Math.max(i + 2, j + 1);
  }

  const inSampleTrades = trades.filter((t) => t.split === 'IN_SAMPLE');
  const outSampleTrades = trades.filter((t) => t.split === 'OUT_OF_SAMPLE');
  const longTrades = trades.filter((t) => t.direction === 'LONG');
  const shortTrades = trades.filter((t) => t.direction === 'SHORT');

  const overall = computeMetricsFromTrades(trades, req.initialCapitalUsd);
  const inSample = computeMetricsFromTrades(inSampleTrades, req.initialCapitalUsd);
  const outOfSample = computeMetricsFromTrades(outSampleTrades, req.initialCapitalUsd);
  const longMetrics = computeMetricsFromTrades(longTrades, req.initialCapitalUsd);
  const shortMetrics = computeMetricsFromTrades(shortTrades, req.initialCapitalUsd);

  const regimeMap = new Map<MarketRegimeType, BacktestTradeRecord[]>();
  for (const t of trades) {
    const arr = regimeMap.get(t.regime) ?? [];
    arr.push(t);
    regimeMap.set(t.regime, arr);
  }

  const regimeBreakdown = Array.from(regimeMap.entries()).map(([regime, list]) => {
    const wins = list.filter((x) => x.netPnlUsd > 0).length;
    const avgR = list.reduce((s, x) => s + x.netR, 0) / list.length;
    return {
      regime,
      trades: list.length,
      winRatePct: Number(((wins / list.length) * 100).toFixed(1)),
      avgR: Number(avgR.toFixed(2)),
    };
  });

  const statusMessage =
    trades.length === 0
      ? `0 setups passed all Location-First + Structure gates across ${allBars.length} bars (Selective WAIT discipline confirmed).`
      : trades.length < 30
        ? `UNPROVEN SAMPLE (n=${trades.length} < 30): Walk-forward stats computed honestly over ${allBars.length} ${req.timeframe} candles — statistical confidence limited.`
        : `VALIDATED WALK-FORWARD SAMPLE (n=${trades.length}): ${overall.winRatePct}% win rate, Wilson 95% lower bound ${overall.wilsonLowerBoundPct}%, PF ${overall.profitFactor ?? 'N/A'}.`;

  return {
    symbol: req.symbol,
    timeframe: req.timeframe,
    source: execTfData?.meta.source ?? 'Historical OHLC',
    barsTested: allBars.length,
    startTime: allBars[warmup]?.time ?? null,
    endTime: allBars[allBars.length - 1]?.time ?? null,
    overall,
    inSample,
    outOfSample,
    longMetrics,
    shortMetrics,
    regimeBreakdown,
    trades,
    statusMessage,
    executedAtMs: Date.now(),
  };
}
