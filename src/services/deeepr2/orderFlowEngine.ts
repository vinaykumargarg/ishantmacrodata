import {
  DEEEPR_ASSET_SPECS,
  MultiTimeframeBundle,
  OrderBookWall,
  OrderFlowReport,
  SmcMultiTimeframeReport,
} from './types';

export function analyzeOrderFlow(
  bundle: MultiTimeframeBundle,
  smc: SmcMultiTimeframeReport
): OrderFlowReport {
  const spec = DEEEPR_ASSET_SPECS[bundle.symbol];
  const refPrice = bundle.quote.price ?? 0;
  const warnings: string[] = [];

  // 1. Order Book L2 Analysis (ONLY when live L2 orderbook exists)
  let bidNotionalTop20: number | null = null;
  let askNotionalTop20: number | null = null;
  let imbalanceRatio: number | null = null;
  const restingBidWalls: OrderBookWall[] = [];
  const restingAskWalls: OrderBookWall[] = [];
  let liquidityAdditionShiftNote: string | null = null;

  const ob = bundle.orderBook;
  if (ob.meta.status !== 'UNAVAILABLE' && ob.bids.length > 0 && ob.asks.length > 0 && refPrice > 0) {
    const topBids = ob.bids.slice(0, 20);
    const topAsks = ob.asks.slice(0, 20);
    bidNotionalTop20 = topBids.reduce((s, b) => s + b.notionalUsd, 0);
    askNotionalTop20 = topAsks.reduce((s, a) => s + a.notionalUsd, 0);
    const denom = bidNotionalTop20 + askNotionalTop20;
    imbalanceRatio = denom > 0 ? Number(((bidNotionalTop20 - askNotionalTop20) / denom).toFixed(3)) : 0;

    const allNotionals = [...ob.bids.slice(0, 50), ...ob.asks.slice(0, 50)]
      .map((x) => x.notionalUsd)
      .sort((a, b) => a - b);
    const medianNotional = allNotionals[Math.floor(allNotionals.length / 2)] || 1;

    for (const b of ob.bids.slice(0, 60)) {
      const mult = b.notionalUsd / medianNotional;
      if (mult >= 3.0) {
        restingBidWalls.push({
          side: 'BID',
          price: b.price,
          notionalUsd: Math.round(b.notionalUsd),
          distancePct: Number((((refPrice - b.price) / refPrice) * 100).toFixed(2)),
          significanceXAvg: Number(mult.toFixed(1)),
        });
      }
    }
    for (const a of ob.asks.slice(0, 60)) {
      const mult = a.notionalUsd / medianNotional;
      if (mult >= 3.0) {
        restingAskWalls.push({
          side: 'ASK',
          price: a.price,
          notionalUsd: Math.round(a.notionalUsd),
          distancePct: Number((((a.price - refPrice) / refPrice) * 100).toFixed(2)),
          significanceXAvg: Number(mult.toFixed(1)),
        });
      }
    }
    restingBidWalls.sort((a, b) => b.notionalUsd - a.notionalUsd);
    restingAskWalls.sort((a, b) => b.notionalUsd - a.notionalUsd);

    if (ob.prevBestBidVolumeUsd && ob.prevBestAskVolumeUsd) {
      const bidDeltaPct = ((bidNotionalTop20 - ob.prevBestBidVolumeUsd) / ob.prevBestBidVolumeUsd) * 100;
      const askDeltaPct = ((askNotionalTop20 - ob.prevBestAskVolumeUsd) / ob.prevBestAskVolumeUsd) * 100;
      if (Math.abs(bidDeltaPct) >= 12 || Math.abs(askDeltaPct) >= 12) {
        liquidityAdditionShiftNote = `Bids ${bidDeltaPct >= 0 ? '+' : ''}${bidDeltaPct.toFixed(1)}% / Asks ${askDeltaPct >= 0 ? '+' : ''}${askDeltaPct.toFixed(1)}% vs prev snapshot`;
      } else {
        liquidityAdditionShiftNote = 'Balanced L2 resting liquidity depth';
      }
    }
  }

  // 2. AggTrades CVD, Aggressive Flows & Absorption
  const trades = bundle.aggTrades.trades;
  let aggressiveBuyUsd: number | null = null;
  let aggressiveSellUsd: number | null = null;
  let netDeltaUsd: number | null = null;
  let deltaDivergence: OrderFlowReport['cvd']['deltaDivergence'] = 'UNAVAILABLE';
  let absorption: OrderFlowReport['cvd']['absorption'] = 'UNAVAILABLE';

  const execCandles =
    bundle.candlesByTf[bundle.activeTimeframe]?.closedCandles ??
    bundle.candlesByTf['15M']?.closedCandles ??
    [];

  if (bundle.aggTrades.meta.status !== 'UNAVAILABLE' && trades.length >= 20) {
    let buySum = 0;
    let sellSum = 0;
    for (const t of trades) {
      if (t.isBuyerMaker) sellSum += t.notionalUsd;
      else buySum += t.notionalUsd;
    }
    aggressiveBuyUsd = Math.round(buySum);
    aggressiveSellUsd = Math.round(sellSum);
    netDeltaUsd = Math.round(buySum - sellSum);

    const lastBar = execCandles[execCandles.length - 1];
    const prevBar = execCandles[execCandles.length - 2];
    const atr = bundle.candlesByTf[bundle.activeTimeframe]?.atr14 ?? (refPrice * 0.004);
    const totalVolUsd = buySum + sellSum;
    const deltaShare = totalVolUsd > 0 ? netDeltaUsd / totalVolUsd : 0;

    deltaDivergence = 'NONE';
    absorption = 'NONE';

    if (lastBar && prevBar && atr > 0) {
      const priceChange = lastBar.close - prevBar.open;
      // Bullish absorption / delta div: aggressive selling dominates (deltaShare <= -0.15) yet price refuses to break down / closes up
      if (deltaShare <= -0.15 && priceChange >= 0) {
        absorption = 'BULLISH_ABSORPTION';
        deltaDivergence = 'BULLISH_DIV';
      } else if (deltaShare >= 0.15 && priceChange <= 0) {
        absorption = 'BEARISH_ABSORPTION';
        deltaDivergence = 'BEARISH_DIV';
      }
    }
  }

  // 3. Derivatives: OI, Funding, Long/Short, Basis
  const deriv = bundle.derivatives;
  const fundingRatePct =
    deriv.fundingRate !== null ? Number((deriv.fundingRate * 100).toFixed(4)) : null;

  let oiPriceRegime = 'DATA UNAVAILABLE';
  if (deriv.meta.status !== 'UNAVAILABLE' && deriv.openInterestChangePct24h !== null) {
    const chg24 = bundle.quote.change24hPct ?? 0;
    const oiChg = deriv.openInterestChangePct24h;
    if (chg24 > 0.3 && oiChg > 1) oiPriceRegime = 'NEW LONGS ENTERING (Bullish Conviction)';
    else if (chg24 > 0.3 && oiChg < -1) oiPriceRegime = 'SHORT COVERING RALLY (OI Dropping)';
    else if (chg24 < -0.3 && oiChg > 1) oiPriceRegime = 'NEW SHORTS ENTERING (Bearish Pressure)';
    else if (chg24 < -0.3 && oiChg < -1) oiPriceRegime = 'LONG CAPITULATION / DELEVERAGING';
    else oiPriceRegime = 'BALANCED / RANGE POSITIONING';
  }

  // 4. Liquidation Clusters: Observed forceOrders + Clearly-Tagged Estimated OI Pools (NEVER fabricated for OTC metals/oil)
  const liqClusters: OrderFlowReport['liquidations']['clusters'] = [];
  let liqStatus = deriv.meta.status;
  let sourceLabel: OrderFlowReport['liquidations']['sourceLabel'] = 'DATA_UNAVAILABLE';
  let shortSqueezeRisk: OrderFlowReport['liquidations']['shortSqueezeRisk'] = 'UNAVAILABLE';
  let longSqueezeRisk: OrderFlowReport['liquidations']['longSqueezeRisk'] = 'UNAVAILABLE';

  const execSmc = smc.byTimeframe[bundle.activeTimeframe] ?? smc.byTimeframe['1H'];
  if (spec.capabilities.futuresOiFunding && deriv.openInterestUsd !== null && refPrice > 0 && execSmc) {
    sourceLabel =
      deriv.forceOrders.length > 0 ? 'OBSERVED_FORCE_ORDERS' : 'ESTIMATED_FROM_OI_SWINGS';
    liqStatus = deriv.forceOrders.length > 0 ? 'LIVE' : 'ESTIMATED';

    const abovePools = execSmc.liquidityPools
      .filter((p) => p.side === 'BUY_SIDE' && p.price > refPrice)
      .sort((a, b) => a.price - b.price)
      .slice(0, 3);
    const belowPools = execSmc.liquidityPools
      .filter((p) => p.side === 'SELL_SIDE' && p.price < refPrice)
      .sort((a, b) => b.price - a.price)
      .slice(0, 3);

    for (const p of abovePools) {
      liqClusters.push({
        side: 'SHORT_LIQ_ABOVE',
        price: p.price,
        estimatedNotionalUsd: Math.round(deriv.openInterestUsd * 0.018),
        leverageTag: 'Est. 25x-50x Short Stops Above Swing',
        isEstimated: true,
      });
    }
    for (const p of belowPools) {
      liqClusters.push({
        side: 'LONG_LIQ_BELOW',
        price: p.price,
        estimatedNotionalUsd: Math.round(deriv.openInterestUsd * 0.018),
        leverageTag: 'Est. 25x-50x Long Stops Below Swing',
        isEstimated: true,
      });
    }

    // Squeeze risk calculation from funding + long/short ratio + proximity to pools
    shortSqueezeRisk = 'LOW';
    longSqueezeRisk = 'LOW';
    if ((fundingRatePct !== null && fundingRatePct <= -0.01) || (deriv.longShortAccountRatio !== null && deriv.longShortAccountRatio < 0.85)) {
      shortSqueezeRisk = 'HIGH';
    } else if (fundingRatePct !== null && fundingRatePct < 0.003) {
      shortSqueezeRisk = 'MODERATE';
    }
    if ((fundingRatePct !== null && fundingRatePct >= 0.03) || (deriv.longShortAccountRatio !== null && deriv.longShortAccountRatio > 1.85)) {
      longSqueezeRisk = 'HIGH';
    } else if (fundingRatePct !== null && fundingRatePct >= 0.015) {
      longSqueezeRisk = 'MODERATE';
    }
  } else {
    warnings.push(`${spec.shortLabel}: Liquidation clusters & OI unavailable (spot/OTC market without public perp orderbook)`);
  }

  // 5. Traps & Liquidity Exhaustion Detection
  const trapNotes: string[] = [];
  let breakoutTrap: OrderFlowReport['trapsAndExhaustion']['breakoutTrap'] = 'NONE';
  let failedAuction = false;
  let liquidityExhaustion = false;

  const recentEvents = execSmc?.events ?? [];
  const lastSfp = recentEvents.filter((e) => e.type === 'SFP').slice(-1)[0];
  if (lastSfp && execCandles.length >= 2) {
    const lastBarTime = execCandles[execCandles.length - 1].time;
    const barsSince = Math.round((lastBarTime - lastSfp.timestamp) / Math.max(1, execCandles[1].time - execCandles[0].time));
    if (barsSince <= 3) {
      failedAuction = true;
      if (lastSfp.direction === 'BEARISH') {
        breakoutTrap = 'BULL_TRAP';
        trapNotes.push(`Bull trap / failed auction above ${lastSfp.brokenLevel.toFixed(spec.decimals)} (closed back inside)`);
      } else {
        breakoutTrap = 'BEAR_TRAP';
        trapNotes.push(`Bear trap / failed auction below ${lastSfp.brokenLevel.toFixed(spec.decimals)} (reclaimed inside)`);
      }
    }
  }

  if (absorption !== 'NONE') {
    liquidityExhaustion = true;
    trapNotes.push(`Order-flow ${absorption.replace('_', ' ')} detected`);
  }

  // 6. Aggregate Flow Score & Bias
  let bullPts = 50;
  let hasAnyLiveFlow = false;

  if (imbalanceRatio !== null) {
    hasAnyLiveFlow = true;
    if (imbalanceRatio > 0.12) bullPts += 14;
    else if (imbalanceRatio < -0.12) bullPts -= 14;
  }
  if (netDeltaUsd !== null && aggressiveBuyUsd !== null && aggressiveSellUsd !== null) {
    hasAnyLiveFlow = true;
    const tot = aggressiveBuyUsd + aggressiveSellUsd;
    const share = tot > 0 ? netDeltaUsd / tot : 0;
    if (share > 0.1) bullPts += 14;
    else if (share < -0.1) bullPts -= 14;
    if (absorption === 'BULLISH_ABSORPTION') bullPts += 10;
    if (absorption === 'BEARISH_ABSORPTION') bullPts -= 10;
  }
  if (deriv.takerBuySellRatio !== null) {
    hasAnyLiveFlow = true;
    if (deriv.takerBuySellRatio > 1.15) bullPts += 10;
    else if (deriv.takerBuySellRatio < 0.85) bullPts -= 10;
  }
  if (fundingRatePct !== null) {
    hasAnyLiveFlow = true;
    if (fundingRatePct > 0.04) bullPts -= 8; // Crowded longs
    if (fundingRatePct < -0.015) bullPts += 8; // Short squeeze fuel
  }
  if (breakoutTrap === 'BULL_TRAP') bullPts -= 12;
  if (breakoutTrap === 'BEAR_TRAP') bullPts += 12;

  const clampedScore = Math.max(5, Math.min(95, Math.round(bullPts)));
  let overallBias: OrderFlowReport['overallBias'] = 'NEUTRAL';
  if (hasAnyLiveFlow || breakoutTrap !== 'NONE') {
    if (clampedScore >= 58) overallBias = 'BULLISH';
    else if (clampedScore <= 42) overallBias = 'BEARISH';
  }

  return {
    symbol: bundle.symbol,
    orderBook: {
      status: ob.meta.status,
      source: ob.meta.source,
      bidNotionalTop20: bidNotionalTop20 !== null ? Math.round(bidNotionalTop20) : null,
      askNotionalTop20: askNotionalTop20 !== null ? Math.round(askNotionalTop20) : null,
      imbalanceRatio,
      restingBidWalls: restingBidWalls.slice(0, 3),
      restingAskWalls: restingAskWalls.slice(0, 3),
      liquidityAdditionShiftNote,
    },
    cvd: {
      status: bundle.aggTrades.meta.status,
      source: bundle.aggTrades.meta.source,
      windowTradesCount: trades.length,
      aggressiveBuyUsd,
      aggressiveSellUsd,
      netDeltaUsd,
      deltaDivergence,
      absorption,
    },
    derivatives: {
      status: deriv.meta.status,
      source: deriv.meta.source,
      openInterestUsd: deriv.openInterestUsd !== null ? Math.round(deriv.openInterestUsd) : null,
      oiChangePct24h: deriv.openInterestChangePct24h,
      fundingRatePct,
      perpSpotBasisPct: deriv.perpSpotBasisPct,
      longShortAccountRatio: deriv.longShortAccountRatio,
      takerBuySellRatio: deriv.takerBuySellRatio,
      oiPriceRegime,
    },
    liquidations: {
      status: liqStatus,
      sourceLabel,
      observedForceOrdersCount: deriv.forceOrders.length,
      shortSqueezeRisk,
      longSqueezeRisk,
      clusters: liqClusters,
    },
    trapsAndExhaustion: {
      breakoutTrap,
      failedAuction,
      liquidityExhaustion,
      notes: trapNotes,
    },
    overallBias,
    flowScore: hasAnyLiveFlow ? clampedScore : 50,
    warnings,
  };
}
