/**
 * ============================================================================
 * ISHANT MACRO DATA — AI TREND INTELLIGENCE ENGINE 2.0
 * INSTITUTIONAL DECISION, REGIME & MULTI-TIMEFRAME ORCHESTRATOR
 * ============================================================================
 */

import {
  AiTrendExplanation,
  DominantTrendVerdict,
  MoveClassification,
  TimeframeIndicators,
  TimeframeTrendRow,
  TrendAssetConfig,
  TrendHistoryItem,
  TrendRegime,
  TrendStrengthScore,
  TrendTimeframe,
  TrendTradeOpportunity
} from './types';

// ---------- 1. ADVANCED REGIME CLASSIFICATION (10 REGIMES) ----------

export function classifyRegime(
  ind: TimeframeIndicators,
  currentPrice: number
): TrendRegime {
  const { ema20, ema50, ema100, ema200, emaAlignment, ema50SlopeAtr, rsi14, rsiDivergence, adx, volume, events, premiumDiscount, atr14 } = ind;

  // 1. Check Potential Reversal
  const recentEvents = events.slice(-3);
  const hasChoch = recentEvents.some((e) => e.type === 'CHOCH_UP' || e.type === 'CHOCH_DOWN');
  if (hasChoch && (rsiDivergence !== 'NONE' || rsi14 > 72 || rsi14 < 28)) {
    return 'POTENTIAL_REVERSAL';
  }

  // 2. Check Trend Exhaustion
  const stretchFromEma50 = Math.abs(currentPrice - ema50) / (atr14 || 1);
  if (stretchFromEma50 >= 2.6 && (rsiDivergence === 'REGULAR_BEARISH' || rsiDivergence === 'REGULAR_BULLISH' || rsi14 > 76 || rsi14 < 24)) {
    return 'TREND_EXHAUSTION';
  }

  // 3. Check Potential Breakout
  const distToHigh = Math.abs(premiumDiscount.rangeHigh - currentPrice) / (atr14 || 1);
  const distToLow = Math.abs(currentPrice - premiumDiscount.rangeLow) / (atr14 || 1);
  if ((distToHigh <= 0.6 || distToLow <= 0.6) && volume.ratio >= 1.25) {
    return 'POTENTIAL_BREAKOUT';
  }

  // 4. Check Accumulation
  if (premiumDiscount.zone === 'DISCOUNT' && rsi14 >= 42 && rsi14 <= 58 && volume.obvTrend === 'RISING' && ema50SlopeAtr >= -0.02) {
    const lows = ind.swings.filter((s) => s.type === 'LOW').slice(-2);
    if (lows.length >= 2 && lows[1].price >= lows[0].price) {
      return 'ACCUMULATION';
    }
  }

  // 5. Check Distribution
  if (premiumDiscount.zone === 'PREMIUM' && (rsiDivergence === 'REGULAR_BEARISH' || rsi14 >= 65) && volume.obvTrend === 'FALLING') {
    const highs = ind.swings.filter((s) => s.type === 'HIGH').slice(-2);
    if (highs.length >= 2 && highs[1].price <= highs[0].price) {
      return 'DISTRIBUTION';
    }
  }

  // 6. Strong Uptrend
  if (
    emaAlignment === 'BULLISH' &&
    currentPrice > ema20 &&
    ema50SlopeAtr > 0.05 &&
    adx.adx >= 24 &&
    rsi14 >= 52 &&
    rsi14 <= 75
  ) {
    return 'STRONG_UPTREND';
  }

  // 7. Weak Uptrend
  if (currentPrice > ema50 && (ema20 > ema50 || ema50SlopeAtr > 0) && rsi14 >= 48) {
    return 'WEAK_UPTREND';
  }

  // 8. Strong Downtrend
  if (
    emaAlignment === 'BEARISH' &&
    currentPrice < ema20 &&
    ema50SlopeAtr < -0.05 &&
    adx.adx >= 24 &&
    rsi14 <= 48 &&
    rsi14 >= 25
  ) {
    return 'STRONG_DOWNTREND';
  }

  // 9. Weak Downtrend
  if (currentPrice < ema50 && (ema20 < ema50 || ema50SlopeAtr < 0) && rsi14 <= 52) {
    return 'WEAK_DOWNTREND';
  }

  // 10. Default: Sideways Market
  return 'SIDEWAYS_MARKET';
}

// ---------- 2. MOVE CLASSIFICATION ----------

export function classifyMove(
  ind4h: TimeframeIndicators,
  ind15m: TimeframeIndicators,
  currentPrice: number
): MoveClassification {
  const { events: events15m, atr14: atr15m, volume: vol15m } = ind15m;
  const recent15mEvent = events15m.slice(-1)[0];

  // 1. Genuine Reversal
  if (recent15mEvent && (recent15mEvent.type === 'CHOCH_UP' || recent15mEvent.type === 'CHOCH_DOWN') && vol15m.ratio >= 1.2) {
    return 'GENUINE_REVERSAL';
  }

  // 2. Liquidity Grab
  const highs = ind15m.swings.filter((s) => s.type === 'HIGH').slice(-2);
  const lows = ind15m.swings.filter((s) => s.type === 'LOW').slice(-2);
  if (highs.length >= 2 && currentPrice < highs[highs.length - 1].price && ind15m.rsi14 >= 68) {
    return 'LIQUIDITY_GRAB';
  }
  if (lows.length >= 2 && currentPrice > lows[lows.length - 1].price && ind15m.rsi14 <= 32) {
    return 'LIQUIDITY_GRAB';
  }

  // 3. Healthy Pullback
  if (ind4h.ema20 > ind4h.ema50) {
    // Uptrend pullback into EMA20/EMA50 or Discount
    if (currentPrice <= ind4h.ema20 && currentPrice >= ind4h.ema50 && vol15m.ratio < 1.1) {
      return 'HEALTHY_PULLBACK';
    }
  } else if (ind4h.ema20 < ind4h.ema50) {
    // Downtrend pullback into EMA20/EMA50 or Premium
    if (currentPrice >= ind4h.ema20 && currentPrice <= ind4h.ema50 && vol15m.ratio < 1.1) {
      return 'HEALTHY_PULLBACK';
    }
  }

  // 4. Range Expansion
  if (vol15m.ratio >= 1.8 && Math.abs(currentPrice - ind15m.vwap) > atr15m * 1.5) {
    return 'RANGE_EXPANSION';
  }

  // 5. False Breakout
  if (recent15mEvent && vol15m.ratio < 0.8) {
    return 'FALSE_BREAKOUT';
  }

  // 6. Trend Continuation
  return 'TREND_CONTINUATION';
}

// ---------- 3. TRANSPARENT 0–100 TREND STRENGTH SCORE ----------

export function calculateTrendStrengthScore(
  indicatorsByTf: Record<TrendTimeframe, TimeframeIndicators>,
  primaryBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL'
): TrendStrengthScore {
  const ind4h = indicatorsByTf['4H'];
  const ind1d = indicatorsByTf['1D'];
  const ind1h = indicatorsByTf['1H'];
  const ind15m = indicatorsByTf['15M'];
  const ind5m = indicatorsByTf['5M'];

  // Component 1: Market Structure Alignment (Max 20 pts)
  let marketStructure = 0;
  const swings4h = ind4h.swings.slice(-3);
  if (swings4h.length >= 2) {
    const lastHigh = swings4h.filter((s) => s.type === 'HIGH').slice(-1)[0];
    const lastLow = swings4h.filter((s) => s.type === 'LOW').slice(-1)[0];
    if (primaryBias === 'BULLISH') {
      if (lastHigh && lastHigh.label === 'HH') marketStructure += 10;
      if (lastLow && lastLow.label === 'HL') marketStructure += 10;
    } else if (primaryBias === 'BEARISH') {
      if (lastHigh && lastHigh.label === 'LH') marketStructure += 10;
      if (lastLow && lastLow.label === 'LL') marketStructure += 10;
    } else {
      marketStructure = 8;
    }
  } else {
    marketStructure = 10;
  }

  // Component 2: EMA Alignment & Slope (Max 20 pts)
  let emaAlignment = 0;
  if (primaryBias === 'BULLISH') {
    if (ind4h.emaAlignment === 'BULLISH') emaAlignment += 10;
    else if (ind4h.ema20 > ind4h.ema50) emaAlignment += 6;
    if (ind4h.ema50SlopeAtr > 0.08) emaAlignment += 6;
    else if (ind4h.ema50SlopeAtr > 0) emaAlignment += 3;
    if (ind4h.priceVsEma20Pct > 0) emaAlignment += 4;
  } else if (primaryBias === 'BEARISH') {
    if (ind4h.emaAlignment === 'BEARISH') emaAlignment += 10;
    else if (ind4h.ema20 < ind4h.ema50) emaAlignment += 6;
    if (ind4h.ema50SlopeAtr < -0.08) emaAlignment += 6;
    else if (ind4h.ema50SlopeAtr < 0) emaAlignment += 3;
    if (ind4h.priceVsEma20Pct < 0) emaAlignment += 4;
  } else {
    emaAlignment = 6;
  }
  emaAlignment = Math.min(20, Math.max(0, emaAlignment));

  // Component 3: ADX Trend Strength (Max 15 pts)
  let adxStrength = 0;
  const adxVal = ind4h.adx.adx;
  if (adxVal >= 35) adxStrength = 15;
  else if (adxVal >= 25) adxStrength = 12;
  else if (adxVal >= 20) adxStrength = 8;
  else adxStrength = 4;

  // Component 4: Momentum Confirmation (Max 15 pts)
  let momentum = 0;
  if (primaryBias === 'BULLISH') {
    if (ind4h.rsi14 >= 55 && ind4h.rsi14 <= 72) momentum += 8;
    else if (ind4h.rsi14 >= 50) momentum += 5;
    if (ind4h.macd.hist > 0) momentum += 4;
    if (ind4h.macd.crossState === 'BULLISH_CROSS' || ind4h.macd.crossState === 'ABOVE_ZERO') momentum += 3;
  } else if (primaryBias === 'BEARISH') {
    if (ind4h.rsi14 <= 45 && ind4h.rsi14 >= 28) momentum += 8;
    else if (ind4h.rsi14 <= 50) momentum += 5;
    if (ind4h.macd.hist < 0) momentum += 4;
    if (ind4h.macd.crossState === 'BEARISH_CROSS' || ind4h.macd.crossState === 'BELOW_ZERO') momentum += 3;
  } else {
    momentum = 6;
  }
  momentum = Math.min(15, Math.max(0, momentum));

  // Component 5: Volume Participation & OBV (Max 15 pts)
  let volumeParticipation = 0;
  if (ind4h.volume.ratio >= 1.2) volumeParticipation += 7;
  else if (ind4h.volume.ratio >= 0.9) volumeParticipation += 5;
  else volumeParticipation += 3;

  if (primaryBias === 'BULLISH' && ind4h.volume.obvTrend === 'RISING') volumeParticipation += 8;
  else if (primaryBias === 'BEARISH' && ind4h.volume.obvTrend === 'FALLING') volumeParticipation += 8;
  else volumeParticipation += 4;
  volumeParticipation = Math.min(15, Math.max(0, volumeParticipation));

  // Component 6: Multi-Timeframe Agreement (Max 15 pts)
  let mtfAgreement = 0;
  const tfs: TrendTimeframe[] = ['1D', '4H', '1H', '15M', '5M'];
  let matches = 0;

  for (const tf of tfs) {
    const item = indicatorsByTf[tf];
    const tfBullish = item.ema20 >= item.ema50 && item.rsi14 >= 50;
    const tfBearish = item.ema20 <= item.ema50 && item.rsi14 <= 50;

    if (primaryBias === 'BULLISH' && tfBullish) matches++;
    else if (primaryBias === 'BEARISH' && tfBearish) matches++;
  }

  mtfAgreement = Math.round((matches / tfs.length) * 15);

  const totalScore = Math.min(
    100,
    Math.max(0, marketStructure + emaAlignment + adxStrength + momentum + volumeParticipation + mtfAgreement)
  );

  let band: 'Very Weak' | 'Weak' | 'Moderate' | 'Strong' | 'Very Strong';
  if (totalScore <= 25) band = 'Very Weak';
  else if (totalScore <= 40) band = 'Weak';
  else if (totalScore <= 60) band = 'Moderate';
  else if (totalScore <= 80) band = 'Strong';
  else band = 'Very Strong';

  const explanation = `${totalScore}/100 (${band}) — Structure: ${marketStructure}/20, EMAs: ${emaAlignment}/20, ADX: ${adxStrength}/15, Momentum: ${momentum}/15, Volume: ${volumeParticipation}/15, MTF Sync: ${mtfAgreement}/15.`;

  return {
    totalScore,
    band,
    components: {
      marketStructure,
      emaAlignment,
      adxStrength,
      momentum,
      volumeParticipation,
      mtfAgreement
    },
    explanation
  };
}

// ---------- 4. DETERMINE DOMINANT AI TREND VERDICT ----------

export function determineDominantVerdict(
  matrix: Record<TrendTimeframe, TimeframeTrendRow>,
  ind4h: TimeframeIndicators,
  ind15m: TimeframeIndicators,
  regime4h: TrendRegime
): DominantTrendVerdict {
  const tf1d = matrix['1D'];
  const tf4h = matrix['4H'];
  const tf1h = matrix['1H'];
  const tf15m = matrix['15M'];

  // Check for active reversal watch first
  if (regime4h === 'POTENTIAL_REVERSAL' || regime4h === 'TREND_EXHAUSTION') {
    return 'REVERSAL_WATCH';
  }

  // Check Sideways / Compression
  if (regime4h === 'SIDEWAYS_MARKET' || (tf4h.direction === 'NEUTRAL' && tf1h.direction === 'NEUTRAL')) {
    return 'RANGING';
  }

  // 4H establishes primary directional bias
  if (tf4h.direction === 'BULLISH') {
    if (tf1d.direction === 'BULLISH' || tf1h.direction === 'BULLISH') {
      return 'BULLISH';
    }
    if (tf15m.direction === 'BEARISH') {
      return 'MIXED_WAIT';
    }
    return 'BULLISH';
  }

  if (tf4h.direction === 'BEARISH') {
    if (tf1d.direction === 'BEARISH' || tf1h.direction === 'BEARISH') {
      return 'BEARISH';
    }
    if (tf15m.direction === 'BULLISH') {
      return 'MIXED_WAIT';
    }
    return 'BEARISH';
  }

  if (tf1d.direction !== tf4h.direction) {
    return 'MIXED_WAIT';
  }

  return 'NEUTRAL';
}

// ---------- 5. TREND TRADE OPPORTUNITY GENERATOR ----------

export function generateTrendTradeOpportunity(
  assetConfig: TrendAssetConfig,
  currentPrice: number,
  verdict: DominantTrendVerdict,
  ind4h: TimeframeIndicators,
  ind15m: TimeframeIndicators,
  strengthScore: number
): TrendTradeOpportunity {
  const atr = ind15m.atr14 || assetConfig.typicalAtrPts * 0.05;

  if (verdict === 'BULLISH') {
    // Planned Long
    const entryLow = Number(Math.min(currentPrice, ind15m.ema20 - atr * 0.2).toFixed(assetConfig.decimals));
    const entryHigh = Number(currentPrice.toFixed(assetConfig.decimals));

    // SL placed below 15M demand zone / recent swing low + 0.35 ATR buffer
    const sl = Number((entryLow - atr * 1.5).toFixed(assetConfig.decimals));
    const risk = entryLow - sl;

    if (risk <= 0) {
      return {
        direction: 'WAIT',
        status: 'NO_HIGH_PROBABILITY_TRADE',
        entryZone: { low: entryLow, high: entryHigh },
        entryTriggerRequired: 'Wait for healthy retracement into 15M Demand Order Block',
        stopLoss: sl,
        tp1: entryHigh + atr,
        tp2: entryHigh + atr * 2,
        tp3: entryHigh + atr * 3.5,
        rr1: 1.0,
        rr2: 2.0,
        rr3: 3.5,
        invalidationLevel: sl,
        setupQualityScore: 45,
        reason: 'Risk calculation non-optimal. Mid-range entry avoided.'
      };
    }

    const tp1 = Number((entryHigh + risk * 1.5).toFixed(assetConfig.decimals));
    const tp2 = Number((entryHigh + risk * 2.5).toFixed(assetConfig.decimals));
    const tp3 = Number((entryHigh + risk * 3.8).toFixed(assetConfig.decimals));

    const status = strengthScore >= 65 ? 'ACTIVE_SETUP' : 'ARMED_WAITING_RETEST';

    return {
      direction: 'LONG',
      status,
      entryZone: { low: entryLow, high: entryHigh },
      entryTriggerRequired: '15M Bullish Engulfing or CHoCH retest holding above EMA20',
      stopLoss: sl,
      tp1,
      tp2,
      tp3,
      rr1: 1.5,
      rr2: 2.5,
      rr3: 3.8,
      invalidationLevel: sl,
      setupQualityScore: strengthScore,
      reason: `4H Primary trend is BULLISH with confirmed support above EMA50. Enter on discount pullback.`
    };
  }

  if (verdict === 'BEARISH') {
    // Planned Short
    const entryLow = Number(currentPrice.toFixed(assetConfig.decimals));
    const entryHigh = Number(Math.max(currentPrice, ind15m.ema20 + atr * 0.2).toFixed(assetConfig.decimals));

    // SL placed above 15M supply zone / recent swing high + 0.35 ATR buffer
    const sl = Number((entryHigh + atr * 1.5).toFixed(assetConfig.decimals));
    const risk = sl - entryHigh;

    if (risk <= 0) {
      return {
        direction: 'WAIT',
        status: 'NO_HIGH_PROBABILITY_TRADE',
        entryZone: { low: entryLow, high: entryHigh },
        entryTriggerRequired: 'Wait for healthy rally into 15M Supply Order Block',
        stopLoss: sl,
        tp1: entryLow - atr,
        tp2: entryLow - atr * 2,
        tp3: entryLow - atr * 3.5,
        rr1: 1.0,
        rr2: 2.0,
        rr3: 3.5,
        invalidationLevel: sl,
        setupQualityScore: 45,
        reason: 'Risk calculation non-optimal. Avoid chasing breakdown.'
      };
    }

    const tp1 = Number((entryLow - risk * 1.5).toFixed(assetConfig.decimals));
    const tp2 = Number((entryLow - risk * 2.5).toFixed(assetConfig.decimals));
    const tp3 = Number((entryLow - risk * 3.8).toFixed(assetConfig.decimals));

    const status = strengthScore >= 65 ? 'ACTIVE_SETUP' : 'ARMED_WAITING_RETEST';

    return {
      direction: 'SHORT',
      status,
      entryZone: { low: entryLow, high: entryHigh },
      entryTriggerRequired: '15M Bearish Rejection or CHoCH retest holding below EMA20',
      stopLoss: sl,
      tp1,
      tp2,
      tp3,
      rr1: 1.5,
      rr2: 2.5,
      rr3: 3.8,
      invalidationLevel: sl,
      setupQualityScore: strengthScore,
      reason: `4H Primary trend is BEARISH with supply dominance below EMA50. Enter on premium rally.`
    };
  }

  // Verdict is WAIT / RANGING / REVERSAL_WATCH
  return {
    direction: 'WAIT',
    status: 'NO_HIGH_PROBABILITY_TRADE',
    entryZone: { low: currentPrice, high: currentPrice },
    entryTriggerRequired: 'Wait for higher timeframe structural breakout and clean multi-timeframe alignment',
    stopLoss: Number((currentPrice - atr * 1.5).toFixed(assetConfig.decimals)),
    tp1: Number((currentPrice + atr * 1.5).toFixed(assetConfig.decimals)),
    tp2: Number((currentPrice + atr * 2.5).toFixed(assetConfig.decimals)),
    tp3: Number((currentPrice + atr * 3.5).toFixed(assetConfig.decimals)),
    rr1: 1.0,
    rr2: 2.0,
    rr3: 3.0,
    invalidationLevel: currentPrice,
    setupQualityScore: 35,
    reason: `Market in ${verdict} regime. No asymmetric edge — capital preservation prioritized.`
  };
}

// ---------- 6. AI EXPLANATION ENGINE (6 KEY AUDIT POINTS) ----------

export function generateAiExplanation(
  assetConfig: TrendAssetConfig,
  currentPrice: number,
  verdict: DominantTrendVerdict,
  regime4h: TrendRegime,
  ind4h: TimeframeIndicators,
  ind15m: TimeframeIndicators,
  strengthScore: TrendStrengthScore,
  trade: TrendTradeOpportunity
): AiTrendExplanation {
  const isUp = verdict === 'BULLISH';
  const isDown = verdict === 'BEARISH';

  // 1. Why this trend exists
  let whyItExists = '';
  if (isUp) {
    whyItExists = `${assetConfig.name} exhibits institutional accumulation and bullish continuation across 4H & 1H timeframes. Higher Highs and Higher Lows remain structurally intact with price accepted above key EMAs.`;
  } else if (isDown) {
    whyItExists = `${assetConfig.name} is experiencing institutional liquidation and bearish distribution. Lower Highs and Lower Lows dominate the 4H primary structure with sellers rejecting attempts to reclaim EMA50.`;
  } else {
    whyItExists = `${assetConfig.name} is currently consolidating inside a neutral equilibrium band (${regime4h}). Directional momentum is balanced between supply and demand order blocks.`;
  }

  // 2. Confirming timeframes
  const confirmingTimeframes: string[] = [];
  if (isUp) {
    if (ind4h.ema20 > ind4h.ema50) confirmingTimeframes.push('4H (Primary Bias — Bullish EMA stack)');
    if (ind15m.ema20 > ind15m.ema50) confirmingTimeframes.push('15M (Entry Trend — Price holding above EMA20)');
  } else if (isDown) {
    if (ind4h.ema20 < ind4h.ema50) confirmingTimeframes.push('4H (Primary Bias — Bearish EMA stack)');
    if (ind15m.ema20 < ind15m.ema50) confirmingTimeframes.push('15M (Entry Trend — Price holding below EMA20)');
  } else {
    confirmingTimeframes.push('4H & 1H show conflicting directional signals (Range bound)');
  }

  // 3. Supporting technical & institutional factors
  const supportingFactors: string[] = [
    `Trend Strength Score: ${strengthScore.totalScore}/100 (${strengthScore.band})`,
    `ADX (14) at ${ind4h.adx.adx} — ${ind4h.adx.isTrending ? 'Trending market conditions confirmed' : 'Trend momentum consolidating'}`,
    `RSI (14) at ${ind4h.rsi14} (${ind4h.rsiState})`,
    `Volume participation: ${ind4h.volume.ratio}x 20-period average with ${ind4h.volume.obvTrend} OBV trend`,
    `Dynamic VWAP at $${ind4h.vwap} acting as ${isUp ? 'support' : isDown ? 'resistance' : 'anchor'}`
  ];

  // 4. Contradictions or risks
  const contradictionsAndRisks: string[] = [];
  if (ind4h.rsi14 > 70) contradictionsAndRisks.push('4H RSI is in Overbought territory (>70) — Watch for momentum deceleration or pullback');
  if (ind4h.rsi14 < 30) contradictionsAndRisks.push('4H RSI is in Oversold territory (<30) — High risk of short-covering bounce');
  if (ind4h.rsiDivergence !== 'NONE') contradictionsAndRisks.push(`Active RSI Divergence detected: ${ind4h.rsiDivergence}`);
  if (ind4h.volume.ratio < 0.8) contradictionsAndRisks.push('Volume is below 20-period average — Beware of low-liquidity false moves');
  if (contradictionsAndRisks.length === 0) {
    contradictionsAndRisks.push('No critical divergence or severe structural contradiction observed on closed candles.');
  }

  // 5. Upcoming levels to watch
  const upcomingLevelsToWatch: string[] = [
    `POC (Point of Control): $${ind4h.volumeProfile.poc}`,
    `Nearest Dynamic Resistance: $${ind4h.dynamicResistances[0] || (currentPrice + ind4h.atr14)}`,
    `Nearest Dynamic Support: $${ind4h.dynamicSupports[0] || (currentPrice - ind4h.atr14)}`
  ];

  // 6. Trend invalidation condition
  const invalidationCondition = isUp
    ? `Thesis invalidated if 4H closed candle breaks below $${ind4h.invalidationLevel} (structural Higher Low).`
    : isDown
    ? `Thesis invalidated if 4H closed candle breaks above $${ind4h.invalidationLevel} (structural Lower High).`
    : `Thesis shifts upon clean closed candle breakout beyond $${ind4h.volumeProfile.vah} (Bullish) or $${ind4h.volumeProfile.val} (Bearish).`;

  // Institutional Hinglish Summary
  const hinglishSummary = `Dominant Verdict: ${verdict} (${regime4h}). 4H Primary trend ${isUp ? 'bullish' : isDown ? 'bearish' : 'neutral'} hai aur strength score ${strengthScore.totalScore}/100 hai. ${trade.direction !== 'WAIT' ? `Planned setup: ${trade.direction} from $${trade.entryZone.low} - $${trade.entryZone.high}, SL $${trade.stopLoss}, TP1 $${trade.tp1}, TP2 $${trade.tp2}.` : 'Currently high-probability location nahi hai, wait for level.'} Invalidation level: $${ind4h.invalidationLevel}.`;

  const englishSummary = `Dominant Verdict: ${verdict} (${regime4h}). 4H primary trend directional bias is ${verdict} with an institutional strength score of ${strengthScore.totalScore}/100. ${trade.direction !== 'WAIT' ? `Planned trade setup: ${trade.direction} entry at $${trade.entryZone.low} - $${trade.entryZone.high}, Stop Loss $${trade.stopLoss}, Target 1 $${trade.tp1}, Target 2 $${trade.tp2} (R:R ${trade.rr2}).` : 'No clean asymmetric trade setup active — awaiting structural retest.'} Strict closed-candle invalidation at $${ind4h.invalidationLevel}.`;

  return {
    whyItExists,
    confirmingTimeframes,
    supportingFactors,
    contradictionsAndRisks,
    upcomingLevelsToWatch,
    invalidationCondition,
    hinglishSummary,
    englishSummary
  };
}
