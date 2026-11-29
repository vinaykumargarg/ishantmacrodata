import { computeAtr14, computeEmaSeries } from './marketDataService';
import {
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  InstitutionalZone,
  LiquidityPool,
  MultiTimeframeBundle,
  OhlcCandle,
  PremiumDiscountMap,
  SmcMultiTimeframeReport,
  SmcTimeframeAnalysis,
  SmcTrendline,
  StructureEvent,
  SwingLabel,
  SwingPoint,
  TimeframeCandles,
  VolumeProfileLevels,
} from './types';

function detectSwings(
  candles: OhlcCandle[],
  lookback: number,
  scope: 'INTERNAL' | 'EXTERNAL'
): SwingPoint[] {
  const raw: SwingPoint[] = [];
  if (candles.length < lookback * 2 + 1) return raw;

  for (let i = lookback; i < candles.length - lookback; i++) {
    let isHigh = true;
    let isLow = true;
    const h = candles[i].high;
    const l = candles[i].low;

    for (let j = 1; j <= lookback; j++) {
      if (candles[i - j].high >= h || candles[i + j].high > h) isHigh = false;
      if (candles[i - j].low <= l || candles[i + j].low < l) isLow = false;
    }

    if (isHigh) {
      raw.push({
        index: i,
        time: candles[i].time,
        price: h,
        kind: 'HIGH',
        label: null,
        scope,
      });
    }
    if (isLow) {
      raw.push({
        index: i,
        time: candles[i].time,
        price: l,
        kind: 'LOW',
        label: null,
        scope,
      });
    }
  }

  // Strictly rule-derived labels (R10): HH strictly > prev HIGH, LH <= prev HIGH, HL strictly > prev LOW, LL <= prev LOW
  let lastHigh: number | null = null;
  let lastLow: number | null = null;

  for (const s of raw) {
    if (s.kind === 'HIGH') {
      if (lastHigh !== null) {
        const lbl: SwingLabel = s.price > lastHigh ? 'HH' : 'LH';
        s.label = lbl;
      }
      lastHigh = s.price;
    } else {
      if (lastLow !== null) {
        const lbl: SwingLabel = s.price < lastLow ? 'LL' : 'HL';
        s.label = lbl;
      }
      lastLow = s.price;
    }
  }

  return raw;
}

function detectTrendlines(
  candles: OhlcCandle[],
  swings: SwingPoint[],
  tf: DeeeprTimeframe,
  atr: number
): SmcTrendline[] {
  const result: SmcTrendline[] = [];
  if (candles.length < 20 || swings.length < 3) return result;

  const lastBar = candles[candles.length - 1];
  const lastPrice = lastBar.close;

  // 1. Ascending Support Trendline (from Swing Lows)
  const swingLows = swings.filter((s) => s.kind === 'LOW' && s.index < candles.length - 1);
  if (swingLows.length >= 2) {
    const recentLows = swingLows.slice(-6);
    let bestAsc: SmcTrendline | null = null;
    let maxTouches = 0;

    for (let i = 0; i < recentLows.length - 1; i++) {
      for (let j = i + 1; j < recentLows.length; j++) {
        const s1 = recentLows[i];
        const s2 = recentLows[j];
        if (s2.time <= s1.time || s2.price <= s1.price) continue; // must be ascending

        const slope = (s2.price - s1.price) / (s2.time - s1.time);
        let touches = 2;
        let violated = false;

        // Check bars between and after
        for (let k = s1.index; k < candles.length; k++) {
          const c = candles[k];
          const lineP = s1.price + slope * (c.time - s1.time);
          if (c.close < lineP - 0.3 * atr) {
            // Closed significantly below trendline prior to touch 2
            if (k < s2.index) {
              violated = true;
              break;
            }
          }
          if (k !== s1.index && k !== s2.index && Math.abs(c.low - lineP) <= 0.25 * atr) {
            touches++;
          }
        }

        if (!violated && touches >= 2) {
          const curLineP = s1.price + slope * (lastBar.time - s1.time);
          const broken = lastPrice < curLineP - 0.2 * atr;
          if (touches > maxTouches) {
            maxTouches = touches;
            bestAsc = {
              id: `tl-asc-${tf}-${s1.time}`,
              kind: 'SUPPORT_ASCENDING',
              tf,
              startTime: s1.time,
              startPrice: s1.price,
              endTime: lastBar.time,
              endPrice: Number(curLineP.toFixed(2)),
              slope,
              touches,
              broken,
              active: !broken,
              label: `${tf} Ascending Support (${touches}T)`,
            };
          }
        }
      }
    }
    if (bestAsc) result.push(bestAsc);
  }

  // 2. Descending Resistance Trendline (from Swing Highs)
  const swingHighs = swings.filter((s) => s.kind === 'HIGH' && s.index < candles.length - 1);
  if (swingHighs.length >= 2) {
    const recentHighs = swingHighs.slice(-6);
    let bestDesc: SmcTrendline | null = null;
    let maxTouches = 0;

    for (let i = 0; i < recentHighs.length - 1; i++) {
      for (let j = i + 1; j < recentHighs.length; j++) {
        const s1 = recentHighs[i];
        const s2 = recentHighs[j];
        if (s2.time <= s1.time || s2.price >= s1.price) continue; // must be descending

        const slope = (s2.price - s1.price) / (s2.time - s1.time);
        let touches = 2;
        let violated = false;

        for (let k = s1.index; k < candles.length; k++) {
          const c = candles[k];
          const lineP = s1.price + slope * (c.time - s1.time);
          if (c.close > lineP + 0.3 * atr) {
            if (k < s2.index) {
              violated = true;
              break;
            }
          }
          if (k !== s1.index && k !== s2.index && Math.abs(c.high - lineP) <= 0.25 * atr) {
            touches++;
          }
        }

        if (!violated && touches >= 2) {
          const curLineP = s1.price + slope * (lastBar.time - s1.time);
          const broken = lastPrice > curLineP + 0.2 * atr;
          if (touches > maxTouches) {
            maxTouches = touches;
            bestDesc = {
              id: `tl-desc-${tf}-${s1.time}`,
              kind: 'RESISTANCE_DESCENDING',
              tf,
              startTime: s1.time,
              startPrice: s1.price,
              endTime: lastBar.time,
              endPrice: Number(curLineP.toFixed(2)),
              slope,
              touches,
              broken,
              active: !broken,
              label: `${tf} Descending Resistance (${touches}T)`,
            };
          }
        }
      }
    }
    if (bestDesc) result.push(bestDesc);
  }

  return result;
}

function computeVolumeProfileAndVwap(candles: OhlcCandle[]): VolumeProfileLevels {
  if (candles.length === 0) {
    return { poc: null, vah: null, val: null, vwap: null, sessionVwap: null };
  }

  const windowBars = candles.slice(-120);
  let totalVol = 0;
  let pvSum = 0;
  let minP = Infinity;
  let maxP = -Infinity;

  // Session VWAP since start of latest UTC day
  const lastDayBucket = Math.floor(windowBars[windowBars.length - 1].time / 86400);
  let sessionPv = 0;
  let sessionVol = 0;

  for (const c of windowBars) {
    const tp = (c.high + c.low + c.close) / 3;
    const vol = c.volume > 0 ? c.volume : Math.max(c.high - c.low, 0.0001);
    pvSum += tp * vol;
    totalVol += vol;
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;

    if (Math.floor(c.time / 86400) === lastDayBucket) {
      sessionPv += tp * vol;
      sessionVol += vol;
    }
  }

  const vwap = totalVol > 0 ? pvSum / totalVol : null;
  const sessionVwap = sessionVol > 0 ? sessionPv / sessionVol : vwap;

  const span = maxP - minP;
  if (span <= 0) {
    return {
      poc: windowBars[windowBars.length - 1].close,
      vah: maxP,
      val: minP,
      vwap,
      sessionVwap,
    };
  }

  const bins = 36;
  const step = span / bins;
  const hist = new Array<number>(bins).fill(0);

  for (const c of windowBars) {
    const vol = c.volume > 0 ? c.volume : Math.max(c.high - c.low, 0.0001);
    const tp = (c.high + c.low + c.close) / 3;
    const binIdx = Math.min(bins - 1, Math.max(0, Math.floor((tp - minP) / step)));
    hist[binIdx] += vol;
  }

  let pocIdx = 0;
  for (let i = 1; i < bins; i++) {
    if (hist[i] > hist[pocIdx]) pocIdx = i;
  }

  const poc = minP + (pocIdx + 0.5) * step;
  const targetVol = hist.reduce((a, b) => a + b, 0) * 0.7;
  let accVol = hist[pocIdx];
  let lowIdx = pocIdx;
  let highIdx = pocIdx;

  while (accVol < targetVol && (lowIdx > 0 || highIdx < bins - 1)) {
    const belowVol = lowIdx > 0 ? hist[lowIdx - 1] : -1;
    const aboveVol = highIdx < bins - 1 ? hist[highIdx + 1] : -1;
    if (aboveVol >= belowVol && highIdx < bins - 1) {
      highIdx++;
      accVol += hist[highIdx];
    } else if (lowIdx > 0) {
      lowIdx--;
      accVol += hist[lowIdx];
    } else {
      break;
    }
  }

  return {
    poc,
    vah: minP + (highIdx + 1) * step,
    val: minP + lowIdx * step,
    vwap,
    sessionVwap,
  };
}

function getTfOriginWeight(tf: DeeeprTimeframe): number {
  switch (tf) {
    case '1W':
      return 30;
    case '1D':
      return 25;
    case '4H':
      return 20;
    case '1H':
      return 12;
    case '30M':
      return 8;
    case '15M':
      return 5;
    case '5M':
      return 4;
  }
}

export function analyzeSingleTimeframeSmc(
  tf: DeeeprTimeframe,
  tfData: TimeframeCandles,
  dailyHighLow: { pdh: number | null; pdl: number | null; pwh: number | null; pwl: number | null },
  htfTrendHint?: 'BULLISH' | 'BEARISH' | 'RANGE'
): SmcTimeframeAnalysis {
  // Use strictly closed candles when at least 25 are available so live intra-bar wicks cannot trigger fake breaks
  const candles =
    tfData.closedCandles.length >= 25 ? tfData.closedCandles : tfData.candles;
  if (candles.length < 20) {
    return {
      tf,
      trend: 'RANGE',
      lastClosedBarTime: null,
      lastClosedPrice: null,
      atr14: tfData.atr14,
      swings: [],
      events: [],
      zones: [],
      liquidityPools: [],
      trendlines: [],
      premiumDiscount: null,
      volumeProfile: { poc: null, vah: null, val: null, vwap: null, sessionVwap: null },
      displacementDetected: false,
      lastSweepEvent: null,
      retestHeld: false,
      notes: [`Insufficient ${tf} closed bars (${candles.length}) for structure mapping`],
    };
  }

  const atr = tfData.atr14 ?? computeAtr14(candles, 14) ?? candles[candles.length - 1].close * 0.005;
  const lastBar = candles[candles.length - 1];
  const lastPrice = lastBar.close;
  const closes = candles.map((c) => c.close);
  const ema20Arr = computeEmaSeries(closes, 20);
  const ema50Arr = computeEmaSeries(closes, 50);
  const ema20 = ema20Arr[ema20Arr.length - 1];
  const ema50 = ema50Arr[ema50Arr.length - 1];

  const extSwings = detectSwings(candles, 4, 'EXTERNAL');
  const intSwings = detectSwings(candles, 2, 'INTERNAL');
  const allSwings = [...extSwings, ...intSwings].sort((a, b) => a.index - b.index);

  const extHighs = extSwings.filter((s) => s.kind === 'HIGH');
  const extLows = extSwings.filter((s) => s.kind === 'LOW');

  // Detect structure events (BOS, CHoCH, MSS, SFP) with closed-candle >= 0.15 ATR confirmation
  const events: StructureEvent[] = [];
  let runningTrend: 'BULLISH' | 'BEARISH' | 'RANGE' = 'RANGE';
  const minBreakBuffer = 0.15 * atr;

  // Walk chronologically through bars against active external high/low
  let activeExtHigh: SwingPoint | null = extHighs[0] ?? null;
  let activeExtLow: SwingPoint | null = extLows[0] ?? null;
  let extHighIdxPtr = 1;
  let extLowIdxPtr = 1;

  for (let i = 10; i < candles.length; i++) {
    const bar = candles[i];
    const body = Math.abs(bar.close - bar.open);
    const hasDisplacement = body >= 1.25 * atr;

    while (extHighIdxPtr < extHighs.length && extHighs[extHighIdxPtr].index < i - 3) {
      activeExtHigh = extHighs[extHighIdxPtr];
      extHighIdxPtr++;
    }
    while (extLowIdxPtr < extLows.length && extLows[extLowIdxPtr].index < i - 3) {
      activeExtLow = extLows[extLowIdxPtr];
      extLowIdxPtr++;
    }

    if (activeExtHigh) {
      if (bar.close > activeExtHigh.price + minBreakBuffer) {
        const isReversal = runningTrend === 'BEARISH';
        const evType = isReversal ? (hasDisplacement ? 'MSS' : 'CHoCH') : 'BOS';
        events.push({
          id: `${tf}-${evType}-UP-${bar.time}`,
          type: evType,
          direction: 'BULLISH',
          tf,
          brokenLevel: activeExtHigh.price,
          closePrice: bar.close,
          atrMultipleBeyond: Number(((bar.close - activeExtHigh.price) / atr).toFixed(2)),
          timestamp: bar.time,
          scope: 'EXTERNAL',
          confirmedByClose: true,
        });
        runningTrend = 'BULLISH';
        activeExtHigh = null; // Consumed break
      } else if (bar.high > activeExtHigh.price + 0.05 * atr && bar.close < activeExtHigh.price) {
        events.push({
          id: `${tf}-SFP-BEAR-${bar.time}`,
          type: 'SFP',
          direction: 'BEARISH',
          tf,
          brokenLevel: activeExtHigh.price,
          closePrice: bar.close,
          atrMultipleBeyond: 0,
          timestamp: bar.time,
          scope: 'EXTERNAL',
          confirmedByClose: true,
        });
      }
    }

    if (activeExtLow) {
      if (bar.close < activeExtLow.price - minBreakBuffer) {
        const isReversal = runningTrend === 'BULLISH';
        const evType = isReversal ? (hasDisplacement ? 'MSS' : 'CHoCH') : 'BOS';
        events.push({
          id: `${tf}-${evType}-DN-${bar.time}`,
          type: evType,
          direction: 'BEARISH',
          tf,
          brokenLevel: activeExtLow.price,
          closePrice: bar.close,
          atrMultipleBeyond: Number(((activeExtLow.price - bar.close) / atr).toFixed(2)),
          timestamp: bar.time,
          scope: 'EXTERNAL',
          confirmedByClose: true,
        });
        runningTrend = 'BEARISH';
        activeExtLow = null;
      } else if (bar.low < activeExtLow.price - 0.05 * atr && bar.close > activeExtLow.price) {
        events.push({
          id: `${tf}-SFP-BULL-${bar.time}`,
          type: 'SFP',
          direction: 'BULLISH',
          tf,
          brokenLevel: activeExtLow.price,
          closePrice: bar.close,
          atrMultipleBeyond: 0,
          timestamp: bar.time,
          scope: 'EXTERNAL',
          confirmedByClose: true,
        });
      }
    }
  }

  // Objective TF Trend (R21): requires swings alignment + EMA20/EMA50 + last directional BOS/CHoCH
  const lastTwoHighs = extHighs.slice(-2);
  const lastTwoLows = extLows.slice(-2);
  const hh = lastTwoHighs.length === 2 && lastTwoHighs[1].price > lastTwoHighs[0].price;
  const hl = lastTwoLows.length === 2 && lastTwoLows[1].price > lastTwoLows[0].price;
  const lh = lastTwoHighs.length === 2 && lastTwoHighs[1].price < lastTwoHighs[0].price;
  const ll = lastTwoLows.length === 2 && lastTwoLows[1].price < lastTwoLows[0].price;
  const structuralEvents = events.filter((e) => e.type === 'BOS' || e.type === 'CHoCH' || e.type === 'MSS');
  const lastStructEvent = structuralEvents[structuralEvents.length - 1] ?? null;

  let trend: 'BULLISH' | 'BEARISH' | 'RANGE' = 'RANGE';
  if (
    lastPrice > ema20 &&
    ema20 >= ema50 &&
    (hh || hl) &&
    lastStructEvent?.direction === 'BULLISH'
  ) {
    trend = 'BULLISH';
  } else if (
    lastPrice < ema20 &&
    ema20 <= ema50 &&
    (lh || ll) &&
    lastStructEvent?.direction === 'BEARISH'
  ) {
    trend = 'BEARISH';
  } else if (hh && hl && lastStructEvent?.direction === 'BULLISH') {
    trend = 'BULLISH';
  } else if (lh && ll && lastStructEvent?.direction === 'BEARISH') {
    trend = 'BEARISH';
  }

  // Volume Profile & VWAP
  const volumeProfile = computeVolumeProfileAndVwap(candles);

  // Premium / Discount dealing range:
  // In trending conditions, anchor to the active impulse leg (30 bars);
  // in sideways/range conditions, span the wider 72-bar dealing box so small LTF swings don't look distorted.
  const rangeWindow = trend === 'RANGE' ? candles.slice(-72) : candles.slice(-30);
  const legHigh = Math.max(...rangeWindow.map((c) => c.high));
  const legLow = Math.min(...rangeWindow.map((c) => c.low));
  const recentHigh =
    trend === 'BEARISH'
      ? legHigh
      : Math.max(extHighs[extHighs.length - 1]?.price ?? legHigh, legHigh);
  const recentLow =
    trend === 'BULLISH'
      ? legLow
      : Math.min(extLows[extLows.length - 1]?.price ?? legLow, legLow);

  let premiumDiscount: PremiumDiscountMap | null = null;
  if (recentHigh > recentLow) {
    const p = Math.min(1.2, Math.max(-0.2, (lastPrice - recentLow) / (recentHigh - recentLow)));
    let zoneLabel: PremiumDiscountMap['zoneLabel'] = 'EQUILIBRIUM_NO_TRADE';
    if (p <= 0.25) zoneLabel = 'DEEP_DISCOUNT';
    else if (p <= 0.4) zoneLabel = 'DISCOUNT';
    else if (p >= 0.75) zoneLabel = 'DEEP_PREMIUM';
    else if (p >= 0.6) zoneLabel = 'PREMIUM';
    premiumDiscount = {
      rangeHigh: recentHigh,
      rangeLow: recentLow,
      equilibrium: (recentHigh + recentLow) / 2,
      positionRatioP: Number(p.toFixed(3)),
      zoneLabel,
    };
  }

  // Build Institutional Zones: OB, Breaker, Mitigation, Rejection, FVG, IFVG, BPR, Supply/Demand
  const rawZones: InstitutionalZone[] = [];
  const tfOriginPts = getTfOriginWeight(tf);
  const nowSec = lastBar.time;

  const evaluateZoneMitigation = (
    lower: number,
    upper: number,
    bias: 'BULLISH' | 'BEARISH',
    createdIdx: number
  ) => {
    let touches = 0;
    let maxPenetration = 0;
    let invalidated = false;
    let bestBouncePct: number | null = null;
    const height = Math.max(upper - lower, atr * 0.05);

    for (let j = createdIdx + 1; j < candles.length; j++) {
      const b = candles[j];
      if (bias === 'BULLISH') {
        if (b.close < lower) {
          invalidated = true;
          break;
        }
        if (b.low <= upper && b.high >= lower) {
          touches++;
          const pen = Math.min(1, Math.max(0, (upper - Math.max(b.low, lower)) / height));
          if (pen > maxPenetration) maxPenetration = pen;
          if (b.close > upper) {
            const react = ((b.close - lower) / lower) * 100;
            bestBouncePct = bestBouncePct === null ? react : Math.max(bestBouncePct, react);
          }
        }
      } else {
        if (b.close > upper) {
          invalidated = true;
          break;
        }
        if (b.high >= lower && b.low <= upper) {
          touches++;
          const pen = Math.min(1, Math.max(0, (Math.min(b.high, upper) - lower) / height));
          if (pen > maxPenetration) maxPenetration = pen;
          if (b.close < lower) {
            const react = ((upper - b.close) / upper) * 100;
            bestBouncePct = bestBouncePct === null ? react : Math.max(bestBouncePct, react);
          }
        }
      }
    }

    let status: InstitutionalZone['status'] = 'UNTESTED';
    if (invalidated) status = 'INVALIDATED';
    else if (maxPenetration >= 0.6) status = 'MITIGATED';
    else if (touches > 0) status = 'TESTED';

    return {
      touches,
      mitigationPct: Number((maxPenetration * 100).toFixed(1)),
      status,
      bestBouncePct: bestBouncePct !== null ? Number(bestBouncePct.toFixed(2)) : null,
    };
  };

  const scoreZone = (
    bias: 'BULLISH' | 'BEARISH',
    lower: number,
    upper: number,
    displacementAtr: number,
    touches: number,
    createdTime: number
  ): number => {
    let score = tfOriginPts;
    if (displacementAtr >= 1.5) score += 15;
    else if (displacementAtr >= 1.1) score += 10;

    if (touches === 0) score += 15;
    else if (touches === 1) score += 5;
    else if (touches >= 3) score -= 10;

    let conf = 0;
    const mid = (lower + upper) / 2;
    if (Math.abs(mid - ema50) <= 0.6 * atr) conf += 5;
    if (volumeProfile.poc && Math.abs(mid - volumeProfile.poc) <= 0.6 * atr) conf += 5;
    if (volumeProfile.vwap && Math.abs(mid - volumeProfile.vwap) <= 0.6 * atr) conf += 5;
    if (
      (dailyHighLow.pdl && Math.abs(mid - dailyHighLow.pdl) <= 0.6 * atr) ||
      (dailyHighLow.pdh && Math.abs(mid - dailyHighLow.pdh) <= 0.6 * atr)
    ) {
      conf += 5;
    }
    score += Math.min(20, conf);

    if ((htfTrendHint === 'BULLISH' && bias === 'BULLISH') || (htfTrendHint === 'BEARISH' && bias === 'BEARISH')) {
      score += 10;
    }
    if ((nowSec - createdTime) > 5 * 86400 && touches === 0) score -= 15;
    return Math.min(96, Math.max(15, Math.round(score)));
  };

  // 1) Order Blocks, Breaker Blocks & Rejection Blocks
  const startIdx = Math.max(3, candles.length - 95);
  for (let i = startIdx; i < candles.length - 2; i++) {
    const obBar = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];
    const next1Body = next1.close - next1.open;
    const next2Body = next2.close - next2.open;

    // Bullish OB: bearish candle followed by strong bullish displacement
    const bullDisp =
      Math.max(next1Body, next1Body + next2Body) / atr;
    if (
      obBar.close < obBar.open &&
      bullDisp >= 1.1 &&
      (next1.close > obBar.high || next2.close > obBar.high)
    ) {
      const lower = obBar.low;
      const upper = obBar.high;
      const mit = evaluateZoneMitigation(lower, upper, 'BULLISH', i + 1);
      if (mit.status !== 'INVALIDATED') {
        rawZones.push({
          id: `${tf}-OB-BULL-${obBar.time}`,
          kind: 'OB',
          bias: 'BULLISH',
          tf,
          lower,
          upper,
          midpoint: (lower + upper) / 2,
          createdAt: obBar.time,
          strength: scoreZone('BULLISH', lower, upper, bullDisp, mit.touches, obBar.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number(bullDisp.toFixed(2)),
          contested: false,
          label: `${tf} Bullish OB`,
        });
      } else {
        // Broken Bullish OB below price acts as Bearish Breaker Block!
        const brkMit = evaluateZoneMitigation(lower, upper, 'BEARISH', i + 2);
        if (brkMit.status !== 'INVALIDATED' && lastPrice < lower) {
          rawZones.push({
            id: `${tf}-BRK-BEAR-${obBar.time}`,
            kind: 'BREAKER',
            bias: 'BEARISH',
            tf,
            lower,
            upper,
            midpoint: (lower + upper) / 2,
            createdAt: obBar.time,
            strength: Math.max(40, scoreZone('BEARISH', lower, upper, bullDisp, brkMit.touches, obBar.time) - 5),
            status: brkMit.status,
            testCount: brkMit.touches,
            mitigationPct: brkMit.mitigationPct,
            historicalReactionPct: brkMit.bestBouncePct,
            displacementAtr: Number(bullDisp.toFixed(2)),
            contested: false,
            label: `${tf} Bearish Breaker`,
          });
        }
      }
    }

    // Bearish OB: bullish candle followed by strong bearish displacement
    const bearDisp =
      Math.max(-next1Body, -(next1Body + next2Body)) / atr;
    if (
      obBar.close > obBar.open &&
      bearDisp >= 1.1 &&
      (next1.close < obBar.low || next2.close < obBar.low)
    ) {
      const lower = obBar.low;
      const upper = obBar.high;
      const mit = evaluateZoneMitigation(lower, upper, 'BEARISH', i + 1);
      if (mit.status !== 'INVALIDATED') {
        rawZones.push({
          id: `${tf}-OB-BEAR-${obBar.time}`,
          kind: 'OB',
          bias: 'BEARISH',
          tf,
          lower,
          upper,
          midpoint: (lower + upper) / 2,
          createdAt: obBar.time,
          strength: scoreZone('BEARISH', lower, upper, bearDisp, mit.touches, obBar.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number(bearDisp.toFixed(2)),
          contested: false,
          label: `${tf} Bearish OB`,
        });
      } else {
        const brkMit = evaluateZoneMitigation(lower, upper, 'BULLISH', i + 2);
        if (brkMit.status !== 'INVALIDATED' && lastPrice > upper) {
          rawZones.push({
            id: `${tf}-BRK-BULL-${obBar.time}`,
            kind: 'BREAKER',
            bias: 'BULLISH',
            tf,
            lower,
            upper,
            midpoint: (lower + upper) / 2,
            createdAt: obBar.time,
            strength: Math.max(40, scoreZone('BULLISH', lower, upper, bearDisp, brkMit.touches, obBar.time) - 5),
            status: brkMit.status,
            testCount: brkMit.touches,
            mitigationPct: brkMit.mitigationPct,
            historicalReactionPct: brkMit.bestBouncePct,
            displacementAtr: Number(bearDisp.toFixed(2)),
            contested: false,
            label: `${tf} Bullish Breaker`,
          });
        }
      }
    }

    // 2) FVG & IFVG
    const cPrev = candles[i - 1];
    const cMid = candles[i];
    const cNext = candles[i + 1];

    // Bullish FVG: cNext.low > cPrev.high
    if (cNext.low - cPrev.high >= 0.15 * atr) {
      const lower = cPrev.high;
      const upper = cNext.low;
      const mit = evaluateZoneMitigation(lower, upper, 'BULLISH', i + 1);
      if (mit.status !== 'INVALIDATED' && mit.mitigationPct < 55) {
        rawZones.push({
          id: `${tf}-FVG-BULL-${cMid.time}`,
          kind: 'FVG',
          bias: 'BULLISH',
          tf,
          lower,
          upper,
          midpoint: (lower + upper) / 2,
          createdAt: cMid.time,
          strength: scoreZone('BULLISH', lower, upper, (upper - lower) / atr + 0.8, mit.touches, cMid.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number(((upper - lower) / atr).toFixed(2)),
          contested: false,
          label: `${tf} Bullish FVG`,
        });
      } else if (mit.status === 'INVALIDATED' && lastPrice < lower) {
        const ifvgMit = evaluateZoneMitigation(lower, upper, 'BEARISH', i + 2);
        if (ifvgMit.status !== 'INVALIDATED') {
          rawZones.push({
            id: `${tf}-IFVG-BEAR-${cMid.time}`,
            kind: 'IFVG',
            bias: 'BEARISH',
            tf,
            lower,
            upper,
            midpoint: (lower + upper) / 2,
            createdAt: cMid.time,
            strength: 62,
            status: ifvgMit.status,
            testCount: ifvgMit.touches,
            mitigationPct: ifvgMit.mitigationPct,
            historicalReactionPct: ifvgMit.bestBouncePct,
            displacementAtr: Number(((upper - lower) / atr).toFixed(2)),
            contested: false,
            label: `${tf} Bearish IFVG`,
          });
        }
      }
    }

    // Bearish FVG: cPrev.low > cNext.high
    if (cPrev.low - cNext.high >= 0.15 * atr) {
      const lower = cNext.high;
      const upper = cPrev.low;
      const mit = evaluateZoneMitigation(lower, upper, 'BEARISH', i + 1);
      if (mit.status !== 'INVALIDATED' && mit.mitigationPct < 55) {
        rawZones.push({
          id: `${tf}-FVG-BEAR-${cMid.time}`,
          kind: 'FVG',
          bias: 'BEARISH',
          tf,
          lower,
          upper,
          midpoint: (lower + upper) / 2,
          createdAt: cMid.time,
          strength: scoreZone('BEARISH', lower, upper, (upper - lower) / atr + 0.8, mit.touches, cMid.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number(((upper - lower) / atr).toFixed(2)),
          contested: false,
          label: `${tf} Bearish FVG`,
        });
      } else if (mit.status === 'INVALIDATED' && lastPrice > upper) {
        const ifvgMit = evaluateZoneMitigation(lower, upper, 'BULLISH', i + 2);
        if (ifvgMit.status !== 'INVALIDATED') {
          rawZones.push({
            id: `${tf}-IFVG-BULL-${cMid.time}`,
            kind: 'IFVG',
            bias: 'BULLISH',
            tf,
            lower,
            upper,
            midpoint: (lower + upper) / 2,
            createdAt: cMid.time,
            strength: 62,
            status: ifvgMit.status,
            testCount: ifvgMit.touches,
            mitigationPct: ifvgMit.mitigationPct,
            historicalReactionPct: ifvgMit.bestBouncePct,
            displacementAtr: Number(((upper - lower) / atr).toFixed(2)),
            contested: false,
            label: `${tf} Bullish IFVG`,
          });
        }
      }
    }

    // 3) Rejection Blocks (extreme wick rejection >= 1.35x ATR)
    const lowerWick = Math.min(cMid.open, cMid.close) - cMid.low;
    const upperWick = cMid.high - Math.max(cMid.open, cMid.close);
    const bodyMid = Math.max(Math.abs(cMid.close - cMid.open), atr * 0.05);
    if (lowerWick >= 1.1 * atr && lowerWick >= 1.8 * bodyMid) {
      const zLow = cMid.low;
      const zHigh = Math.min(cMid.open, cMid.close);
      const mit = evaluateZoneMitigation(zLow, zHigh, 'BULLISH', i);
      if (mit.status !== 'INVALIDATED') {
        rawZones.push({
          id: `${tf}-REJ-BULL-${cMid.time}`,
          kind: 'REJECTION',
          bias: 'BULLISH',
          tf,
          lower: zLow,
          upper: zHigh,
          midpoint: (zLow + zHigh) / 2,
          createdAt: cMid.time,
          strength: scoreZone('BULLISH', zLow, zHigh, lowerWick / atr, mit.touches, cMid.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number((lowerWick / atr).toFixed(2)),
          contested: false,
          label: `${tf} Demand Rejection`,
        });
      }
    }
    if (upperWick >= 1.1 * atr && upperWick >= 1.8 * bodyMid) {
      const zLow = Math.max(cMid.open, cMid.close);
      const zHigh = cMid.high;
      const mit = evaluateZoneMitigation(zLow, zHigh, 'BEARISH', i);
      if (mit.status !== 'INVALIDATED') {
        rawZones.push({
          id: `${tf}-REJ-BEAR-${cMid.time}`,
          kind: 'REJECTION',
          bias: 'BEARISH',
          tf,
          lower: zLow,
          upper: zHigh,
          midpoint: (zLow + zHigh) / 2,
          createdAt: cMid.time,
          strength: scoreZone('BEARISH', zLow, zHigh, upperWick / atr, mit.touches, cMid.time),
          status: mit.status,
          testCount: mit.touches,
          mitigationPct: mit.mitigationPct,
          historicalReactionPct: mit.bestBouncePct,
          displacementAtr: Number((upperWick / atr).toFixed(2)),
          contested: false,
          label: `${tf} Supply Rejection`,
        });
      }
    }
  }

  // 4) Structural Swing Demand / Supply Zones (so valid range edges & pivot S/R reversals never go undetected)
  const intHighs = intSwings.filter((s) => s.kind === 'HIGH');
  const intLows = intSwings.filter((s) => s.kind === 'LOW');
  const swingLowsToCheck = [...extLows.slice(-4), ...intLows.slice(-2)].filter(
    (s, idx, arr) => arr.findIndex((x) => x.index === s.index) === idx
  );
  const swingHighsToCheck = [...extHighs.slice(-4), ...intHighs.slice(-2)].filter(
    (s, idx, arr) => arr.findIndex((x) => x.index === s.index) === idx
  );

  for (const sLow of swingLowsToCheck) {
    if (sLow.index >= candles.length - 1) continue;
    const bar = candles[sLow.index];
    const zLow = bar.low;
    const zHigh = Math.min(bar.high, Math.min(bar.open, bar.close) + 0.2 * atr, zLow + 0.6 * atr);
    const zMid = (zLow + zHigh) / 2;
    const dup = rawZones.some(
      (z) => z.bias === 'BULLISH' && Math.abs(z.midpoint - zMid) <= 0.45 * atr
    );
    if (dup || zHigh <= zLow) continue;
    const mit = evaluateZoneMitigation(zLow, zHigh, 'BULLISH', sLow.index + 1);
    if (mit.status !== 'INVALIDATED') {
      rawZones.push({
        id: `${tf}-DEM-SWING-${sLow.time}`,
        kind: 'DEMAND',
        bias: 'BULLISH',
        tf,
        lower: zLow,
        upper: zHigh,
        midpoint: zMid,
        createdAt: sLow.time,
        strength: Math.max(
          38,
          scoreZone('BULLISH', zLow, zHigh, sLow.scope === 'EXTERNAL' ? 1.2 : 0.9, mit.touches, sLow.time) - 4
        ),
        status: mit.status,
        testCount: mit.touches,
        mitigationPct: mit.mitigationPct,
        historicalReactionPct: mit.bestBouncePct,
        displacementAtr: Number(((zHigh - zLow) / atr).toFixed(2)),
        contested: false,
        label: `${tf} ${sLow.scope === 'EXTERNAL' ? 'Major' : 'Key'} Support Demand`,
      });
    }
  }

  for (const sHigh of swingHighsToCheck) {
    if (sHigh.index >= candles.length - 1) continue;
    const bar = candles[sHigh.index];
    const zHigh = bar.high;
    const zLow = Math.max(bar.low, Math.max(bar.open, bar.close) - 0.2 * atr, zHigh - 0.6 * atr);
    const zMid = (zLow + zHigh) / 2;
    const dup = rawZones.some(
      (z) => z.bias === 'BEARISH' && Math.abs(z.midpoint - zMid) <= 0.45 * atr
    );
    if (dup || zHigh <= zLow) continue;
    const mit = evaluateZoneMitigation(zLow, zHigh, 'BEARISH', sHigh.index + 1);
    if (mit.status !== 'INVALIDATED') {
      rawZones.push({
        id: `${tf}-SUP-SWING-${sHigh.time}`,
        kind: 'SUPPLY',
        bias: 'BEARISH',
        tf,
        lower: zLow,
        upper: zHigh,
        midpoint: zMid,
        createdAt: sHigh.time,
        strength: Math.max(
          38,
          scoreZone('BEARISH', zLow, zHigh, sHigh.scope === 'EXTERNAL' ? 1.2 : 0.9, mit.touches, sHigh.time) - 4
        ),
        status: mit.status,
        testCount: mit.touches,
        mitigationPct: mit.mitigationPct,
        historicalReactionPct: mit.bestBouncePct,
        displacementAtr: Number(((zHigh - zLow) / atr).toFixed(2)),
        contested: false,
        label: `${tf} ${sHigh.scope === 'EXTERNAL' ? 'Major' : 'Key'} Resistance Supply`,
      });
    }
  }

  // Detect Balanced Price Range (overlapping active bull + bear FVGs)
  const bullFvgs = rawZones.filter((z) => z.kind === 'FVG' && z.bias === 'BULLISH');
  const bearFvgs = rawZones.filter((z) => z.kind === 'FVG' && z.bias === 'BEARISH');
  for (const bf of bullFvgs) {
    for (const sf of bearFvgs) {
      const overlapLow = Math.max(bf.lower, sf.lower);
      const overlapHigh = Math.min(bf.upper, sf.upper);
      if (overlapHigh > overlapLow) {
        const bias: 'BULLISH' | 'BEARISH' = lastPrice >= overlapHigh ? 'BULLISH' : 'BEARISH';
        rawZones.push({
          id: `${tf}-BPR-${bf.createdAt}-${sf.createdAt}`,
          kind: 'BPR',
          bias,
          tf,
          lower: overlapLow,
          upper: overlapHigh,
          midpoint: (overlapLow + overlapHigh) / 2,
          createdAt: Math.max(bf.createdAt, sf.createdAt),
          strength: Math.min(88, Math.round((bf.strength + sf.strength) / 2 + 8)),
          status: 'UNTESTED',
          testCount: 0,
          mitigationPct: 0,
          historicalReactionPct: null,
          displacementAtr: Number(((bf.displacementAtr + sf.displacementAtr) / 2).toFixed(2)),
          contested: false,
          label: `${tf} Balanced Price Range`,
        });
      }
    }
  }

  // Contested band check (R13): if valid demand and supply overlap or sit within 0.5 ATR, flag contested & cap strength
  const validZones = rawZones.filter((z) => z.status !== 'INVALIDATED');
  for (const bZone of validZones.filter((z) => z.bias === 'BULLISH')) {
    for (const sZone of validZones.filter((z) => z.bias === 'BEARISH')) {
      const gap = Math.max(bZone.lower, sZone.lower) - Math.min(bZone.upper, sZone.upper);
      if (gap <= 0.5 * atr) {
        bZone.contested = true;
        sZone.contested = true;
        bZone.strength = Math.min(bZone.strength, 74);
        sZone.strength = Math.min(sZone.strength, 74);
      }
    }
  }

  // Keep highest-strength non-redundant zones per TF
  validZones.sort((a, b) => b.strength - a.strength || b.createdAt - a.createdAt);

  // Build Liquidity Pools (BSL, SSL, EQH, EQL, PDH/PDL, PWH/PWL, Session H/L)
  const liquidityPools: LiquidityPool[] = [];
  const checkPoolSweep = (price: number, side: 'BUY_SIDE' | 'SELL_SIDE', sinceIdx: number) => {
    let swept = false;
    let reclaimed = false;
    let sweptTimestamp: number | null = null;
    for (let k = sinceIdx; k < candles.length; k++) {
      const bar = candles[k];
      if (side === 'BUY_SIDE' && bar.high > price + 0.03 * atr) {
        swept = true;
        sweptTimestamp = bar.time;
        if (bar.close < price) reclaimed = true;
      } else if (side === 'SELL_SIDE' && bar.low < price - 0.03 * atr) {
        swept = true;
        sweptTimestamp = bar.time;
        if (bar.close > price) reclaimed = true;
      }
    }
    return { swept, reclaimed, sweptTimestamp };
  };

  for (const sh of extHighs.slice(-4)) {
    const sw = checkPoolSweep(sh.price, 'BUY_SIDE', sh.index + 1);
    liquidityPools.push({
      id: `${tf}-BSL-${sh.time}`,
      type: 'BSL',
      side: 'BUY_SIDE',
      tf,
      price: sh.price,
      bandLow: sh.price - 0.08 * atr,
      bandHigh: sh.price + 0.12 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 75,
      touches: 1,
    });
  }

  for (const sl of extLows.slice(-4)) {
    const sw = checkPoolSweep(sl.price, 'SELL_SIDE', sl.index + 1);
    liquidityPools.push({
      id: `${tf}-SSL-${sl.time}`,
      type: 'SSL',
      side: 'SELL_SIDE',
      tf,
      price: sl.price,
      bandLow: sl.price - 0.12 * atr,
      bandHigh: sl.price + 0.08 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 75,
      touches: 1,
    });
  }

  // EQH / EQL detection across recent external highs/lows
  for (let i = 0; i < extHighs.length; i++) {
    for (let j = i + 1; j < extHighs.length; j++) {
      if (Math.abs(extHighs[i].price - extHighs[j].price) <= 0.18 * atr) {
        const level = (extHighs[i].price + extHighs[j].price) / 2;
        const sw = checkPoolSweep(level, 'BUY_SIDE', extHighs[j].index + 1);
        liquidityPools.push({
          id: `${tf}-EQH-${extHighs[j].time}`,
          type: 'EQH',
          side: 'BUY_SIDE',
          tf,
          price: level,
          bandLow: level - 0.1 * atr,
          bandHigh: level + 0.1 * atr,
          swept: sw.swept,
          reclaimed: sw.reclaimed,
          sweptTimestamp: sw.sweptTimestamp,
          strength: 86,
          touches: 2,
        });
      }
    }
  }
  for (let i = 0; i < extLows.length; i++) {
    for (let j = i + 1; j < extLows.length; j++) {
      if (Math.abs(extLows[i].price - extLows[j].price) <= 0.18 * atr) {
        const level = (extLows[i].price + extLows[j].price) / 2;
        const sw = checkPoolSweep(level, 'SELL_SIDE', extLows[j].index + 1);
        liquidityPools.push({
          id: `${tf}-EQL-${extLows[j].time}`,
          type: 'EQL',
          side: 'SELL_SIDE',
          tf,
          price: level,
          bandLow: level - 0.1 * atr,
          bandHigh: level + 0.1 * atr,
          swept: sw.swept,
          reclaimed: sw.reclaimed,
          sweptTimestamp: sw.sweptTimestamp,
          strength: 86,
          touches: 2,
        });
      }
    }
  }

  // Add PDH/PDL & PWH/PWL pools
  const checkRecentBarsSweep = (price: number, side: 'BUY_SIDE' | 'SELL_SIDE') =>
    checkPoolSweep(price, side, Math.max(0, candles.length - 12));

  if (dailyHighLow.pdh !== null) {
    const sw = checkRecentBarsSweep(dailyHighLow.pdh, 'BUY_SIDE');
    liquidityPools.push({
      id: `${tf}-PDH`,
      type: 'PDH',
      side: 'BUY_SIDE',
      tf: '1D',
      price: dailyHighLow.pdh,
      bandLow: dailyHighLow.pdh - 0.1 * atr,
      bandHigh: dailyHighLow.pdh + 0.1 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 88,
      touches: 1,
    });
  }
  if (dailyHighLow.pdl !== null) {
    const sw = checkRecentBarsSweep(dailyHighLow.pdl, 'SELL_SIDE');
    liquidityPools.push({
      id: `${tf}-PDL`,
      type: 'PDL',
      side: 'SELL_SIDE',
      tf: '1D',
      price: dailyHighLow.pdl,
      bandLow: dailyHighLow.pdl - 0.1 * atr,
      bandHigh: dailyHighLow.pdl + 0.1 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 88,
      touches: 1,
    });
  }
  if (dailyHighLow.pwh !== null) {
    const sw = checkRecentBarsSweep(dailyHighLow.pwh, 'BUY_SIDE');
    liquidityPools.push({
      id: `${tf}-PWH`,
      type: 'PWH',
      side: 'BUY_SIDE',
      tf: '1W',
      price: dailyHighLow.pwh,
      bandLow: dailyHighLow.pwh - 0.1 * atr,
      bandHigh: dailyHighLow.pwh + 0.1 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 92,
      touches: 1,
    });
  }
  if (dailyHighLow.pwl !== null) {
    const sw = checkRecentBarsSweep(dailyHighLow.pwl, 'SELL_SIDE');
    liquidityPools.push({
      id: `${tf}-PWL`,
      type: 'PWL',
      side: 'SELL_SIDE',
      tf: '1W',
      price: dailyHighLow.pwl,
      bandLow: dailyHighLow.pwl - 0.1 * atr,
      bandHigh: dailyHighLow.pwl + 0.1 * atr,
      swept: sw.swept,
      reclaimed: sw.reclaimed,
      sweptTimestamp: sw.sweptTimestamp,
      strength: 92,
      touches: 1,
    });
  }

  // Session Highs/Lows (Asia 00-07 UTC, London 07-13 UTC, NY 13-21 UTC) on intraday timeframes
  if (tf === '15M' || tf === '30M' || tf === '1H') {
    const recentSessionBars = candles.slice(-96);
    const asiaBars = recentSessionBars.filter((c) => {
      const hr = new Date(c.time * 1000).getUTCHours();
      return hr >= 0 && hr < 7;
    });
    const londonBars = recentSessionBars.filter((c) => {
      const hr = new Date(c.time * 1000).getUTCHours();
      return hr >= 7 && hr < 13;
    });
    const nyBars = recentSessionBars.filter((c) => {
      const hr = new Date(c.time * 1000).getUTCHours();
      return hr >= 13 && hr < 21;
    });

    if (asiaBars.length >= 2) {
      const aH = Math.max(...asiaBars.map((b) => b.high));
      const aL = Math.min(...asiaBars.map((b) => b.low));
      liquidityPools.push({
        id: `${tf}-ASIA-H`,
        type: 'ASIA_H',
        side: 'BUY_SIDE',
        tf,
        price: aH,
        bandLow: aH - 0.08 * atr,
        bandHigh: aH + 0.08 * atr,
        ...checkRecentBarsSweep(aH, 'BUY_SIDE'),
        strength: 72,
        touches: 1,
      });
      liquidityPools.push({
        id: `${tf}-ASIA-L`,
        type: 'ASIA_L',
        side: 'SELL_SIDE',
        tf,
        price: aL,
        bandLow: aL - 0.08 * atr,
        bandHigh: aL + 0.08 * atr,
        ...checkRecentBarsSweep(aL, 'SELL_SIDE'),
        strength: 72,
        touches: 1,
      });
    }
    if (londonBars.length >= 2) {
      const lH = Math.max(...londonBars.map((b) => b.high));
      const lL = Math.min(...londonBars.map((b) => b.low));
      liquidityPools.push({
        id: `${tf}-LONDON-H`,
        type: 'LONDON_H',
        side: 'BUY_SIDE',
        tf,
        price: lH,
        bandLow: lH - 0.08 * atr,
        bandHigh: lH + 0.08 * atr,
        ...checkRecentBarsSweep(lH, 'BUY_SIDE'),
        strength: 76,
        touches: 1,
      });
      liquidityPools.push({
        id: `${tf}-LONDON-L`,
        type: 'LONDON_L',
        side: 'SELL_SIDE',
        tf,
        price: lL,
        bandLow: lL - 0.08 * atr,
        bandHigh: lL + 0.08 * atr,
        ...checkRecentBarsSweep(lL, 'SELL_SIDE'),
        strength: 76,
        touches: 1,
      });
    }
    if (nyBars.length >= 2) {
      const nH = Math.max(...nyBars.map((b) => b.high));
      const nL = Math.min(...nyBars.map((b) => b.low));
      liquidityPools.push({
        id: `${tf}-NY-H`,
        type: 'NY_H',
        side: 'BUY_SIDE',
        tf,
        price: nH,
        bandLow: nH - 0.08 * atr,
        bandHigh: nH + 0.08 * atr,
        ...checkRecentBarsSweep(nH, 'BUY_SIDE'),
        strength: 78,
        touches: 1,
      });
      liquidityPools.push({
        id: `${tf}-NY-L`,
        type: 'NY_L',
        side: 'SELL_SIDE',
        tf,
        price: nL,
        bandLow: nL - 0.08 * atr,
        bandHigh: nL + 0.08 * atr,
        ...checkRecentBarsSweep(nL, 'SELL_SIDE'),
        strength: 78,
        touches: 1,
      });
    }
  }

  // Detect Inducement (internal swing right ahead of highest-rated active OB)
  const topZone = validZones[0];
  if (topZone) {
    const induceCandidate = intSwings
      .slice(-5)
      .find((s) =>
        topZone.bias === 'BULLISH'
          ? s.kind === 'LOW' && s.price > topZone.upper && s.price < topZone.upper + 1.8 * atr
          : s.kind === 'HIGH' && s.price < topZone.lower && s.price > topZone.lower - 1.8 * atr
      );
    if (induceCandidate) {
      liquidityPools.push({
        id: `${tf}-INDUCEMENT-${induceCandidate.time}`,
        type: 'INDUCEMENT',
        side: induceCandidate.kind === 'LOW' ? 'SELL_SIDE' : 'BUY_SIDE',
        tf,
        price: induceCandidate.price,
        bandLow: induceCandidate.price - 0.08 * atr,
        bandHigh: induceCandidate.price + 0.08 * atr,
        ...checkPoolSweep(
          induceCandidate.price,
          induceCandidate.kind === 'LOW' ? 'SELL_SIDE' : 'BUY_SIDE',
          induceCandidate.index + 1
        ),
        strength: 74,
        touches: 1,
      });
    }
  }

  // Displacement on last 3 closed candles
  const lastThreeBars = candles.slice(-3);
  const displacementDetected = lastThreeBars.some(
    (b) => Math.abs(b.close - b.open) >= 1.35 * atr
  );

  // Recent sweep + reclaim event check
  const sweptReclaimed = liquidityPools
    .filter((p) => p.swept && p.reclaimed && p.sweptTimestamp !== null)
    .sort((a, b) => (b.sweptTimestamp ?? 0) - (a.sweptTimestamp ?? 0));
  const lastSweepEvent = sweptReclaimed[0] ?? null;

  // Retest held check: last 2 closed candles respecting a valid untested/tested zone within 0.45 ATR
  const retestHeld = validZones.some((z) => {
    if (z.contested) return false;
    const barPrev = candles[candles.length - 2];
    if (z.bias === 'BULLISH') {
      const touched =
        barPrev.low <= z.upper + 0.25 * atr && barPrev.low >= z.lower - 0.25 * atr;
      return touched && lastPrice > z.midpoint && lastBar.close >= lastBar.open;
    }
    const touched =
      barPrev.high >= z.lower - 0.25 * atr && barPrev.high <= z.upper + 0.25 * atr;
    return touched && lastPrice < z.midpoint && lastBar.close <= lastBar.open;
  });

  const notes: string[] = [];
  notes.push(`${tf} Trend: ${trend} | Last Struct Event: ${lastStructEvent ? `${lastStructEvent.type} ${lastStructEvent.direction}` : 'None'}`);
  if (premiumDiscount) {
    notes.push(`Range Position p=${(premiumDiscount.positionRatioP * 100).toFixed(1)}% (${premiumDiscount.zoneLabel})`);
  }

  const trendlines = detectTrendlines(candles, allSwings, tf, atr);

  return {
    tf,
    trend,
    lastClosedBarTime: lastBar.time,
    lastClosedPrice: lastPrice,
    atr14: atr,
    swings: allSwings.slice(-24),
    events: events.slice(-12),
    zones: validZones.slice(0, 14),
    liquidityPools: liquidityPools.slice(0, 16),
    trendlines,
    premiumDiscount,
    volumeProfile,
    displacementDetected,
    lastSweepEvent,
    retestHeld,
    notes,
  };
}

export function analyzeMultiTimeframeSmc(
  bundle: MultiTimeframeBundle
): SmcMultiTimeframeReport {
  const symbol: DeeeprAssetSymbol = bundle.symbol;
  const executionTf = bundle.activeTimeframe;

  // Extract PDH/PDL and PWH/PWL from 1D candles (strictly completed previous periods)
  const dCandles = bundle.candlesByTf['1D']?.closedCandles ?? bundle.candlesByTf['1D']?.candles ?? [];
  const wCandles = bundle.candlesByTf['1W']?.closedCandles ?? [];
  const prevDaily = dCandles.length >= 2 ? dCandles[dCandles.length - 2] : dCandles[0] ?? null;

  let pwh: number | null = null;
  let pwl: number | null = null;
  if (wCandles.length >= 2) {
    pwh = wCandles[wCandles.length - 2].high;
    pwl = wCandles[wCandles.length - 2].low;
  } else if (dCandles.length >= 14) {
    const prevWeekSlice = dCandles.slice(-14, -7);
    pwh = Math.max(...prevWeekSlice.map((c) => c.high));
    pwl = Math.min(...prevWeekSlice.map((c) => c.low));
  }

  const keyDailyLevels = {
    pdh: prevDaily?.high ?? null,
    pdl: prevDaily?.low ?? null,
    pwh,
    pwl,
  };

  const byTimeframe: Partial<Record<DeeeprTimeframe, SmcTimeframeAnalysis>> = {};

  // Strict top-down hierarchy: 1D -> 4H -> 1H -> 15M (+ 30M / 1W if active)
  const orderedTfs: DeeeprTimeframe[] = Array.from(
    new Set<DeeeprTimeframe>(['1D', '4H', '1H', '15M', executionTf])
  );

  let htfHint: 'BULLISH' | 'BEARISH' | 'RANGE' = 'RANGE';
  for (const tf of orderedTfs) {
    const tfData = bundle.candlesByTf[tf];
    if (!tfData) continue;
    const analysis = analyzeSingleTimeframeSmc(tf, tfData, keyDailyLevels, htfHint);
    byTimeframe[tf] = analysis;
    if (tf === '1D' && analysis.trend !== 'RANGE') htfHint = analysis.trend;
    if (tf === '4H' && analysis.trend !== 'RANGE') htfHint = analysis.trend;
  }

  const a1d = byTimeframe['1D'];
  const a4h = byTimeframe['4H'];
  const a1h = byTimeframe['1H'];
  const a15m = byTimeframe['15M'];
  const aExec = byTimeframe[executionTf] ?? a15m ?? a1h;

  // Daily context 5-tier label
  let dailyContext: SmcMultiTimeframeReport['dailyContext'] = 'NEUTRAL';
  const d1Data = bundle.candlesByTf['1D'];
  if (a1d) {
    const dPrice = a1d.lastClosedPrice;
    const dEma200 = d1Data?.ema200 ?? null;
    if (a1d.trend === 'BULLISH') {
      dailyContext =
        dPrice && dEma200 && dPrice > dEma200 ? 'STRONG_BULLISH' : 'BULLISH';
    } else if (a1d.trend === 'BEARISH') {
      dailyContext =
        dPrice && dEma200 && dPrice < dEma200 ? 'STRONG_BEARISH' : 'BEARISH';
    }
  }

  const bias4H: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    a4h?.trend === 'BULLISH' ? 'BULLISH' : a4h?.trend === 'BEARISH' ? 'BEARISH' : 'NEUTRAL';
  const setup1H: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    a1h?.trend === 'BULLISH' ? 'BULLISH' : a1h?.trend === 'BEARISH' ? 'BEARISH' : 'NEUTRAL';
  const last15mEv = a15m?.events[a15m.events.length - 1] ?? null;
  const trigger15M: 'BULLISH' | 'BEARISH' | 'NONE' =
    a15m?.trend === 'BULLISH' || last15mEv?.direction === 'BULLISH'
      ? 'BULLISH'
      : a15m?.trend === 'BEARISH' || last15mEv?.direction === 'BEARISH'
        ? 'BEARISH'
        : 'NONE';

  // Structure weights (R23): 1D=35, 4H=30, 1H=20, 15M=15
  let bullWeight = 0;
  let bearWeight = 0;
  if (dailyContext === 'STRONG_BULLISH' || dailyContext === 'BULLISH') bullWeight += 35;
  else if (dailyContext === 'STRONG_BEARISH' || dailyContext === 'BEARISH') bearWeight += 35;
  else {
    bullWeight += 17.5;
    bearWeight += 17.5;
  }

  if (bias4H === 'BULLISH') bullWeight += 30;
  else if (bias4H === 'BEARISH') bearWeight += 30;
  else {
    bullWeight += 15;
    bearWeight += 15;
  }

  if (setup1H === 'BULLISH') bullWeight += 20;
  else if (setup1H === 'BEARISH') bearWeight += 20;
  else {
    bullWeight += 10;
    bearWeight += 10;
  }

  if (trigger15M === 'BULLISH') bullWeight += 15;
  else if (trigger15M === 'BEARISH') bearWeight += 15;
  else {
    bullWeight += 7.5;
    bearWeight += 7.5;
  }

  const alignmentScore = Math.round(Math.max(bullWeight, bearWeight));

  // HTF Allowed Direction Rule (R22) — Prevent falling/trending markets from flip-flopping on BOTH_EDGES_ONLY
  let htfAllowedDirection: SmcMultiTimeframeReport['htfAllowedDirection'] = 'NONE';
  if (
    (dailyContext === 'STRONG_BULLISH' || dailyContext === 'BULLISH') &&
    (bias4H === 'BULLISH' || setup1H === 'BULLISH')
  ) {
    htfAllowedDirection = 'LONG';
  } else if (
    (dailyContext === 'STRONG_BEARISH' || dailyContext === 'BEARISH') &&
    (bias4H === 'BEARISH' || setup1H === 'BEARISH')
  ) {
    htfAllowedDirection = 'SHORT';
  } else if (bullWeight >= 58 && bearWeight <= 42) {
    htfAllowedDirection = 'LONG';
  } else if (bearWeight >= 58 && bullWeight <= 42) {
    htfAllowedDirection = 'SHORT';
  } else if (dailyContext === 'NEUTRAL' && bias4H === 'BULLISH') {
    htfAllowedDirection = 'LONG';
  } else if (dailyContext === 'NEUTRAL' && bias4H === 'BEARISH') {
    htfAllowedDirection = 'SHORT';
  } else {
    htfAllowedDirection = 'BOTH_EDGES_ONLY';
  }

  // Aggregate valid demand/supply scoped sensibly to execution timeframe (+ 1 higher TF preferred)
  // so 9+ ATR macro zones do not blow up intraday SL geometry
  const refPrice = bundle.quote.price ?? aExec?.lastClosedPrice ?? 0;
  const refAtr = aExec?.atr14 ?? (refPrice > 0 ? refPrice * 0.005 : 1);
  const preferredTfs: DeeeprTimeframe[] =
    executionTf === '5M' || executionTf === '15M' || executionTf === '30M'
      ? [executionTf, '1H']
      : executionTf === '1H'
        ? ['1H', '4H']
        : ['4H', '1D'];

  const scopedZones: InstitutionalZone[] = [
    ...(byTimeframe[executionTf]?.zones ?? []),
    ...(byTimeframe['1H']?.zones ?? []),
    ...(byTimeframe['4H']?.zones ?? []),
    ...(byTimeframe['1D']?.zones ?? []),
  ].filter((z, idx, arr) => arr.findIndex((o) => o.id === z.id) === idx);

  const pickBestZones = (bias: 'BULLISH' | 'BEARISH'): InstitutionalZone[] => {
    const candidates = scopedZones.filter(
      (z) =>
        z.bias === bias &&
        z.status !== 'INVALIDATED' &&
        !z.contested &&
        (bias === 'BULLISH'
          ? z.lower <= refPrice + 0.35 * refAtr && z.upper <= refPrice + 1.85 * refAtr
          : z.upper >= refPrice - 0.35 * refAtr && z.lower >= refPrice - 1.85 * refAtr)
    );
    const nonOversized = candidates.filter((z) => (z.upper - z.lower) <= 3.1 * refAtr);
    const pool = nonOversized.length > 0 ? nonOversized : candidates;
    const calcDist = (z: InstitutionalZone): number => {
      if (refPrice >= z.lower && refPrice <= z.upper) return 0;
      return bias === 'BULLISH' ? Math.abs(refPrice - z.upper) : Math.abs(z.lower - refPrice);
    };
    return pool.sort((a, b) => {
      const distA = calcDist(a);
      const distB = calcDist(b);
      const bucketA = distA <= 0.45 * refAtr ? 0 : distA <= 1.2 * refAtr ? 1 : 2;
      const bucketB = distB <= 0.45 * refAtr ? 0 : distB <= 1.2 * refAtr ? 1 : 2;
      if (bucketA !== bucketB) return bucketA - bucketB;
      const prefA = preferredTfs.includes(a.tf) ? 1 : 0;
      const prefB = preferredTfs.includes(b.tf) ? 1 : 0;
      if (bucketA === 0 && b.strength !== a.strength) return b.strength - a.strength;
      if (prefA !== prefB && Math.abs(distA - distB) <= 0.65 * refAtr) return prefB - prefA;
      return distA - distB || b.strength - a.strength;
    });
  };

  // Nearest valid demand strictly AT or BELOW price
  const validDemands = pickBestZones('BULLISH');

  // Nearest valid supply strictly AT or ABOVE price
  const validSupplies = pickBestZones('BEARISH');

  const allSweeps = [
    ...(aExec?.liquidityPools ?? []),
    ...(a1h?.liquidityPools ?? []),
    ...(a4h?.liquidityPools ?? []),
  ]
    .filter((p) => p.swept && p.reclaimed && p.sweptTimestamp !== null)
    .sort((a, b) => (b.sweptTimestamp ?? 0) - (a.sweptTimestamp ?? 0));

  const keySrLevels: SmcMultiTimeframeReport['keySrLevels'] = [];
  if (keyDailyLevels.pdh) keySrLevels.push({ level: keyDailyLevels.pdh, kind: 'PDH', tf: '1D', touches: 1 });
  if (keyDailyLevels.pdl) keySrLevels.push({ level: keyDailyLevels.pdl, kind: 'PDL', tf: '1D', touches: 1 });
  if (keyDailyLevels.pwh) keySrLevels.push({ level: keyDailyLevels.pwh, kind: 'PWH', tf: '1W', touches: 1 });
  if (keyDailyLevels.pwl) keySrLevels.push({ level: keyDailyLevels.pwl, kind: 'PWL', tf: '1W', touches: 1 });
  if (aExec?.volumeProfile.poc) {
    keySrLevels.push({ level: aExec.volumeProfile.poc, kind: 'POC', tf: executionTf, touches: 3 });
  }
  for (const s of (a4h?.swings ?? []).slice(-4)) {
    keySrLevels.push({
      level: s.price,
      kind: s.kind === 'HIGH' ? 'RESISTANCE' : 'SUPPORT',
      tf: '4H',
      touches: 1,
    });
  }
  if (validDemands[0]) {
    keySrLevels.push({
      level: validDemands[0].upper,
      kind: 'SUPPORT',
      tf: validDemands[0].tf,
      touches: validDemands[0].testCount,
    });
  }
  if (validSupplies[0]) {
    keySrLevels.push({
      level: validSupplies[0].lower,
      kind: 'RESISTANCE',
      tf: validSupplies[0].tf,
      touches: validSupplies[0].testCount,
    });
  }

  const pooledTrendlines: SmcTrendline[] = [
    ...(aExec?.trendlines ?? []),
    ...(a1h?.trendlines ?? []),
    ...(a4h?.trendlines ?? []),
  ].filter((tl, idx, arr) => arr.findIndex((t) => t.id === tl.id) === idx);

  return {
    symbol,
    executionTf,
    byTimeframe,
    dailyContext,
    bias4H,
    setup1H,
    trigger15M,
    htfAllowedDirection,
    alignmentScore,
    nearestValidDemand: validDemands[0] ?? null,
    nearestValidSupply: validSupplies[0] ?? null,
    activeLiquiditySweep: allSweeps[0] ?? null,
    trendlines: pooledTrendlines,
    keySrLevels,
    summary: `1D: ${dailyContext} | 4H: ${bias4H} | 1H: ${setup1H} | 15M: ${trigger15M} (Align ${alignmentScore}/100, Allowed: ${htfAllowedDirection})`,
  };
}
