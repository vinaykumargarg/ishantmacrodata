/**
 * ============================================================================
 * ISHANT MACRO DATA — AI TREND INTELLIGENCE ENGINE 2.0
 * PURE TECHNICAL & INSTITUTIONAL MATHEMATICS ENGINE
 * ============================================================================
 */

import { OhlcCandle } from '../deeepr2/types';
import {
  FvgZone,
  OrderBlockZone,
  StructureEvent,
  SwingLevel,
  TimeframeIndicators,
  TrendTimeframe
} from './types';

// ---------- MOVING AVERAGES ----------

export function computeEmaSeries(values: number[], period: number): number[] {
  if (!values || values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = new Array(values.length);
  let prev = values[0];
  result[0] = prev;
  for (let i = 1; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    result[i] = prev;
  }
  return result;
}

export function computeSmaSeries(values: number[], period: number): number[] {
  if (!values || values.length === 0) return [];
  const result: number[] = new Array(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
      result[i] = sum / period;
    } else {
      result[i] = sum / (i + 1);
    }
  }
  return result;
}

// ---------- ATR (AVERAGE TRUE RANGE) ----------

export function computeAtr(candles: OhlcCandle[], period: number = 14): number {
  if (!candles || candles.length < 2) return 1;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const pc = candles[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  if (trs.length < period) {
    return trs.reduce((a, b) => a + b, 0) / (trs.length || 1);
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return Number.isFinite(atr) && atr > 0 ? atr : 1;
}

// ---------- RSI (RELATIVE STRENGTH INDEX) ----------

export function computeRsiSeries(closes: number[], period: number = 14): number[] {
  if (!closes || closes.length <= period) {
    return new Array(closes.length).fill(50);
  }
  const result: number[] = new Array(closes.length).fill(50);
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= period;
  avgLoss /= period;

  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[i] = Number((100 - 100 / (1 + rs)).toFixed(2));
    }
  }
  return result;
}

// ---------- MACD (12, 26, 9) ----------

export function computeMacd(
  closes: number[],
  fast: number = 12,
  slow: number = 26,
  signal: number = 9
): {
  macd: number;
  signal: number;
  hist: number;
  crossState: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE_ZERO' | 'BELOW_ZERO';
} {
  if (!closes || closes.length < slow + signal) {
    return { macd: 0, signal: 0, hist: 0, crossState: 'ABOVE_ZERO' };
  }
  const emaFast = computeEmaSeries(closes, fast);
  const emaSlow = computeEmaSeries(closes, slow);

  const macdLine: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    macdLine.push(emaFast[i] - emaSlow[i]);
  }
  const signalLine = computeEmaSeries(macdLine, signal);

  const lastIdx = closes.length - 1;
  const prevIdx = lastIdx - 1;

  const currentMacd = macdLine[lastIdx];
  const currentSignal = signalLine[lastIdx];
  const currentHist = currentMacd - currentSignal;

  const prevMacd = macdLine[prevIdx];
  const prevSignal = signalLine[prevIdx];

  let crossState: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'ABOVE_ZERO' | 'BELOW_ZERO';
  if (prevMacd <= prevSignal && currentMacd > currentSignal) {
    crossState = 'BULLISH_CROSS';
  } else if (prevMacd >= prevSignal && currentMacd < currentSignal) {
    crossState = 'BEARISH_CROSS';
  } else if (currentHist >= 0) {
    crossState = 'ABOVE_ZERO';
  } else {
    crossState = 'BELOW_ZERO';
  }

  return {
    macd: Number(currentMacd.toFixed(2)),
    signal: Number(currentSignal.toFixed(2)),
    hist: Number(currentHist.toFixed(2)),
    crossState
  };
}

// ---------- ADX (AVERAGE DIRECTIONAL INDEX) ----------

export function computeAdx(
  candles: OhlcCandle[],
  period: number = 14
): {
  adx: number;
  pDi: number;
  mDi: number;
  isTrending: boolean;
  strength: 'ABSENT' | 'WEAK' | 'MODERATE' | 'STRONG';
} {
  if (!candles || candles.length < period * 2) {
    return { adx: 20, pDi: 20, mDi: 20, isTrending: false, strength: 'WEAK' };
  }
  const tr: number[] = [];
  const pDm: number[] = [];
  const mDm: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];

    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;

    pDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    mDm.push(downMove > upMove && downMove > 0 ? downMove : 0);

    const trueRange = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    tr.push(trueRange);
  }

  let smoothedTr = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothedPDm = pDm.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothedMDm = mDm.slice(0, period).reduce((a, b) => a + b, 0);

  const dxList: number[] = [];

  for (let i = period; i < tr.length; i++) {
    smoothedTr = smoothedTr - smoothedTr / period + tr[i];
    smoothedPDm = smoothedPDm - smoothedPDm / period + pDm[i];
    smoothedMDm = smoothedMDm - smoothedMDm / period + mDm[i];

    const pDi = smoothedTr > 0 ? (smoothedPDm / smoothedTr) * 100 : 0;
    const mDi = smoothedTr > 0 ? (smoothedMDm / smoothedTr) * 100 : 0;

    const diSum = pDi + mDi;
    const dx = diSum > 0 ? (Math.abs(pDi - mDi) / diSum) * 100 : 0;
    dxList.push(dx);
  }

  if (dxList.length < period) {
    const pDi = smoothedTr > 0 ? (smoothedPDm / smoothedTr) * 100 : 0;
    const mDi = smoothedTr > 0 ? (smoothedMDm / smoothedTr) * 100 : 0;
    return {
      adx: 22,
      pDi: Number(pDi.toFixed(1)),
      mDi: Number(mDi.toFixed(1)),
      isTrending: false,
      strength: 'WEAK'
    };
  }

  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }

  const lastTr = smoothedTr;
  const pDi = lastTr > 0 ? (smoothedPDm / lastTr) * 100 : 0;
  const mDi = lastTr > 0 ? (smoothedMDm / lastTr) * 100 : 0;

  const finalAdx = Number(adx.toFixed(1));
  let strength: 'ABSENT' | 'WEAK' | 'MODERATE' | 'STRONG';
  if (finalAdx < 20) strength = 'ABSENT';
  else if (finalAdx < 25) strength = 'WEAK';
  else if (finalAdx < 40) strength = 'MODERATE';
  else strength = 'STRONG';

  return {
    adx: finalAdx,
    pDi: Number(pDi.toFixed(1)),
    mDi: Number(mDi.toFixed(1)),
    isTrending: finalAdx >= 25,
    strength
  };
}

// ---------- OBV (ON-BALANCE VOLUME) & VWAP ----------

export function computeObv(candles: OhlcCandle[]): {
  obv: number;
  trend: 'RISING' | 'FALLING' | 'FLAT';
} {
  if (!candles || candles.length === 0) return { obv: 0, trend: 'FLAT' };
  let obv = 0;
  const history: number[] = [0];

  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    if (cur.close > prev.close) {
      obv += cur.volume;
    } else if (cur.close < prev.close) {
      obv -= cur.volume;
    }
    history.push(obv);
  }

  const lookback = Math.min(10, history.length - 1);
  const diff = obv - history[history.length - 1 - lookback];

  let trend: 'RISING' | 'FALLING' | 'FLAT' = 'FLAT';
  if (diff > 0) trend = 'RISING';
  else if (diff < 0) trend = 'FALLING';

  return { obv: Math.round(obv), trend };
}

export function computeVwap(candles: OhlcCandle[]): number {
  if (!candles || candles.length === 0) return 0;
  let sumPv = 0;
  let sumV = 0;
  // Use last 40 candles for dynamic session VWAP
  const slice = candles.slice(-40);
  for (const c of slice) {
    const typicalPrice = (c.high + c.low + c.close) / 3;
    sumPv += typicalPrice * c.volume;
    sumV += c.volume;
  }
  return sumV > 0 ? Number((sumPv / sumV).toFixed(2)) : candles[candles.length - 1].close;
}

// ---------- VOLUME PROFILE (POC, VAH, VAL) ----------

export function computeVolumeProfile(
  candles: OhlcCandle[],
  binsCount: number = 24
): { poc: number; vah: number; val: number } {
  if (!candles || candles.length === 0) return { poc: 0, vah: 0, val: 0 };
  const slice = candles.slice(-80);
  let minP = Infinity;
  let maxP = -Infinity;

  for (const c of slice) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }

  if (maxP <= minP) {
    const p = candles[candles.length - 1].close;
    return { poc: p, vah: p, val: p };
  }

  const binSize = (maxP - minP) / binsCount;
  const binVolumes = new Array(binsCount).fill(0);

  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    const binIdx = Math.min(binsCount - 1, Math.max(0, Math.floor((typical - minP) / binSize)));
    binVolumes[binIdx] += c.volume;
  }

  let maxVolIdx = 0;
  let maxVol = 0;
  let totalVol = 0;

  for (let i = 0; i < binsCount; i++) {
    totalVol += binVolumes[i];
    if (binVolumes[i] > maxVol) {
      maxVol = binVolumes[i];
      maxVolIdx = i;
    }
  }

  const poc = minP + (maxVolIdx + 0.5) * binSize;

  // Value Area = 70% of total volume expanding from POC
  const targetAreaVol = totalVol * 0.7;
  let accumulatedVol = maxVol;
  let upIdx = maxVolIdx;
  let downIdx = maxVolIdx;

  while (accumulatedVol < targetAreaVol && (upIdx < binsCount - 1 || downIdx > 0)) {
    const upVol = upIdx < binsCount - 1 ? binVolumes[upIdx + 1] : 0;
    const downVol = downIdx > 0 ? binVolumes[downIdx - 1] : 0;

    if (upVol >= downVol && upIdx < binsCount - 1) {
      upIdx++;
      accumulatedVol += upVol;
    } else if (downIdx > 0) {
      downIdx--;
      accumulatedVol += downVol;
    } else if (upIdx < binsCount - 1) {
      upIdx++;
      accumulatedVol += upVol;
    } else {
      break;
    }
  }

  const val = minP + downIdx * binSize;
  const vah = minP + (upIdx + 1) * binSize;

  return {
    poc: Number(poc.toFixed(2)),
    vah: Number(vah.toFixed(2)),
    val: Number(val.toFixed(2))
  };
}

// ---------- FRACTAL SWINGS & SWING LABELS (HH, HL, LH, LL) ----------

export function detectSwings(
  candles: OhlcCandle[],
  atr: number,
  leftBars: number = 3,
  rightBars: number = 3
): SwingLevel[] {
  if (!candles || candles.length < leftBars + rightBars + 5) return [];
  const rawSwings: Array<{ time: number; price: number; type: 'HIGH' | 'LOW'; idx: number }> = [];

  for (let i = leftBars; i < candles.length - rightBars; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;

    for (let j = 1; j <= leftBars; j++) {
      if (candles[i - j].high >= cur.high) isHigh = false;
      if (candles[i - j].low <= cur.low) isLow = false;
    }
    for (let j = 1; j <= rightBars; j++) {
      if (candles[i + j].high > cur.high) isHigh = false;
      if (candles[i + j].low < cur.low) isLow = false;
    }

    if (isHigh) {
      rawSwings.push({ time: cur.time, price: cur.high, type: 'HIGH', idx: i });
    }
    if (isLow) {
      rawSwings.push({ time: cur.time, price: cur.low, type: 'LOW', idx: i });
    }
  }

  // Label strictly mathematically
  const result: SwingLevel[] = [];
  let prevHigh: number | null = null;
  let prevLow: number | null = null;

  for (const s of rawSwings) {
    if (s.type === 'HIGH') {
      const label = prevHigh === null || s.price > prevHigh ? 'HH' : 'LH';
      result.push({
        time: s.time,
        price: s.price,
        type: 'HIGH',
        label,
        atrDistance: prevHigh !== null ? (s.price - prevHigh) / atr : 0
      });
      prevHigh = s.price;
    } else {
      const label = prevLow === null || s.price < prevLow ? 'LL' : 'HL';
      result.push({
        time: s.time,
        price: s.price,
        type: 'LOW',
        label,
        atrDistance: prevLow !== null ? (prevLow - s.price) / atr : 0
      });
      prevLow = s.price;
    }
  }

  return result;
}

// ---------- ORDER BLOCKS (BULLISH DEMAND & BEARISH SUPPLY) ----------

export function detectOrderBlocks(
  candles: OhlcCandle[],
  tf: TrendTimeframe,
  atr: number
): OrderBlockZone[] {
  if (!candles || candles.length < 15) return [];
  const orderBlocks: OrderBlockZone[] = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const c0 = candles[i];
    const c1 = candles[i + 1];
    const c2 = candles[i + 2];

    // Bullish Demand OB: Down candle followed by strong upward displacement (> 1.4 ATR)
    if (c0.close < c0.open) {
      const upwardMove = Math.max(c1.close, c2.close) - c0.low;
      if (upwardMove >= atr * 1.3 && (c1.close > c0.high || c2.close > c0.high)) {
        const id = `OB-DEMAND-${tf}-${c0.time}`;
        const low = c0.low;
        const high = Math.max(c0.open, c0.close);

        // Check if tested or broken by subsequent candles
        let testedCount = 0;
        let broken = false;
        for (let k = i + 2; k < candles.length; k++) {
          if (candles[k].low <= high && candles[k].close >= low) {
            testedCount++;
          }
          if (candles[k].close < low) {
            broken = true;
            break;
          }
        }

        if (!broken) {
          orderBlocks.push({
            id,
            type: 'BULLISH_DEMAND',
            low: Number(low.toFixed(2)),
            high: Number(high.toFixed(2)),
            mid: Number(((low + high) / 2).toFixed(2)),
            timeframe: tf,
            testedCount,
            status: testedCount === 0 ? 'FRESH' : testedCount >= 3 ? 'MITIGATED' : 'TESTED',
            candleTime: c0.time
          });
        }
      }
    }

    // Bearish Supply OB: Up candle followed by strong downward displacement (> 1.4 ATR)
    if (c0.close > c0.open) {
      const downwardMove = c0.high - Math.min(c1.close, c2.close);
      if (downwardMove >= atr * 1.3 && (c1.close < c0.low || c2.close < c0.low)) {
        const id = `OB-SUPPLY-${tf}-${c0.time}`;
        const high = c0.high;
        const low = Math.min(c0.open, c0.close);

        let testedCount = 0;
        let broken = false;
        for (let k = i + 2; k < candles.length; k++) {
          if (candles[k].high >= low && candles[k].close <= high) {
            testedCount++;
          }
          if (candles[k].close > high) {
            broken = true;
            break;
          }
        }

        if (!broken) {
          orderBlocks.push({
            id,
            type: 'BEARISH_SUPPLY',
            low: Number(low.toFixed(2)),
            high: Number(high.toFixed(2)),
            mid: Number(((low + high) / 2).toFixed(2)),
            timeframe: tf,
            testedCount,
            status: testedCount === 0 ? 'FRESH' : testedCount >= 3 ? 'MITIGATED' : 'TESTED',
            candleTime: c0.time
          });
        }
      }
    }
  }

  // Return the most recent valid zones
  return orderBlocks.slice(-8);
}

// ---------- FAIR VALUE GAPS (FVG) ----------

export function detectFvgs(candles: OhlcCandle[], tf: TrendTimeframe): FvgZone[] {
  if (!candles || candles.length < 5) return [];
  const fvgs: FvgZone[] = [];

  for (let i = 2; i < candles.length - 1; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];

    // Bullish FVG: Low of candle 3 is higher than High of candle 1
    if (c3.low > c1.high) {
      const low = c1.high;
      const high = c3.low;
      let mitigated = false;
      for (let k = i + 1; k < candles.length; k++) {
        if (candles[k].low <= (low + high) / 2) {
          mitigated = true;
          break;
        }
      }
      if (!mitigated) {
        fvgs.push({
          id: `FVG-BULL-${tf}-${candles[i - 1].time}`,
          type: 'BULLISH',
          low: Number(low.toFixed(2)),
          high: Number(high.toFixed(2)),
          timeframe: tf,
          mitigated: false
        });
      }
    }

    // Bearish FVG: High of candle 3 is lower than Low of candle 1
    if (c3.high < c1.low) {
      const high = c1.low;
      const low = c3.high;
      let mitigated = false;
      for (let k = i + 1; k < candles.length; k++) {
        if (candles[k].high >= (low + high) / 2) {
          mitigated = true;
          break;
        }
      }
      if (!mitigated) {
        fvgs.push({
          id: `FVG-BEAR-${tf}-${candles[i - 1].time}`,
          type: 'BEARISH',
          low: Number(low.toFixed(2)),
          high: Number(high.toFixed(2)),
          timeframe: tf,
          mitigated: false
        });
      }
    }
  }

  return fvgs.slice(-6);
}

// ---------- BOS (BREAK OF STRUCTURE) & CHOCH (CHANGE OF CHARACTER) ----------

export function detectStructureEvents(
  candles: OhlcCandle[],
  swings: SwingLevel[]
): StructureEvent[] {
  if (!candles || swings.length < 3) return [];
  const events: StructureEvent[] = [];

  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];

    // Find preceding swing high
    const prevHighs = highs.filter((h) => h.time < c.time);
    if (prevHighs.length > 0) {
      const lastHigh = prevHighs[prevHighs.length - 1];
      // Closed candle breaking swing high
      if (c.close > lastHigh.price && candles[i - 1].close <= lastHigh.price) {
        const isChoch = lastHigh.label === 'LH'; // breaking lower high is CHoCH
        events.push({
          type: isChoch ? 'CHOCH_UP' : 'BOS_UP',
          level: lastHigh.price,
          time: c.time,
          candleClose: c.close,
          confirmed: true
        });
      }
    }

    // Find preceding swing low
    const prevLows = lows.filter((l) => l.time < c.time);
    if (prevLows.length > 0) {
      const lastLow = prevLows[prevLows.length - 1];
      // Closed candle breaking swing low
      if (c.close < lastLow.price && candles[i - 1].close >= lastLow.price) {
        const isChoch = lastLow.label === 'HL'; // breaking higher low is CHoCH
        events.push({
          type: isChoch ? 'CHOCH_DOWN' : 'BOS_DOWN',
          level: lastLow.price,
          time: c.time,
          candleClose: c.close,
          confirmed: true
        });
      }
    }
  }

  return events.slice(-8);
}

// ---------- RSI DIVERGENCE DETECTION ----------

export function detectRsiDivergence(
  candles: OhlcCandle[],
  rsiSeries: number[],
  swings: SwingLevel[]
): 'REGULAR_BULLISH' | 'REGULAR_BEARISH' | 'HIDDEN_BULLISH' | 'HIDDEN_BEARISH' | 'NONE' {
  if (swings.length < 4 || candles.length < 20) return 'NONE';

  const highs = swings.filter((s) => s.type === 'HIGH').slice(-3);
  const lows = swings.filter((s) => s.type === 'LOW').slice(-3);

  // Check Bearish Divergence on Highs
  if (highs.length >= 2) {
    const h1 = highs[highs.length - 2];
    const h2 = highs[highs.length - 1];

    const idx1 = candles.findIndex((c) => c.time === h1.time);
    const idx2 = candles.findIndex((c) => c.time === h2.time);

    if (idx1 >= 0 && idx2 >= 0 && idx2 > idx1) {
      const rsi1 = rsiSeries[idx1];
      const rsi2 = rsiSeries[idx2];

      // Regular Bearish: Higher High on price, Lower High on RSI
      if (h2.price > h1.price && rsi2 < rsi1 - 2) {
        return 'REGULAR_BEARISH';
      }
      // Hidden Bearish: Lower High on price, Higher High on RSI
      if (h2.price < h1.price && rsi2 > rsi1 + 2) {
        return 'HIDDEN_BEARISH';
      }
    }
  }

  // Check Bullish Divergence on Lows
  if (lows.length >= 2) {
    const l1 = lows[lows.length - 2];
    const l2 = lows[lows.length - 1];

    const idx1 = candles.findIndex((c) => c.time === l1.time);
    const idx2 = candles.findIndex((c) => c.time === l2.time);

    if (idx1 >= 0 && idx2 >= 0 && idx2 > idx1) {
      const rsi1 = rsiSeries[idx1];
      const rsi2 = rsiSeries[idx2];

      // Regular Bullish: Lower Low on price, Higher Low on RSI
      if (l2.price < l1.price && rsi2 > rsi1 + 2) {
        return 'REGULAR_BULLISH';
      }
      // Hidden Bullish: Higher Low on price, Lower Low on RSI
      if (l2.price > l1.price && rsi2 < rsi1 - 2) {
        return 'HIDDEN_BULLISH';
      }
    }
  }

  return 'NONE';
}

// ---------- PREMIUM & DISCOUNT CALCULATION ----------

export function computePremiumDiscount(
  candles: OhlcCandle[],
  swings: SwingLevel[],
  currentPrice: number
): {
  rangeHigh: number;
  rangeLow: number;
  equilibrium: number;
  pRatio: number;
  zone: 'DISCOUNT' | 'PREMIUM' | 'MIDDLE';
} {
  const highs = swings.filter((s) => s.type === 'HIGH').map((s) => s.price);
  const lows = swings.filter((s) => s.type === 'LOW').map((s) => s.price);

  const rangeHigh = highs.length > 0 ? Math.max(...highs.slice(-4)) : candles[candles.length - 1].high;
  const rangeLow = lows.length > 0 ? Math.min(...lows.slice(-4)) : candles[candles.length - 1].low;

  const rangeSpan = rangeHigh - rangeLow;
  const equilibrium = Number(((rangeHigh + rangeLow) / 2).toFixed(2));

  if (rangeSpan <= 0) {
    return { rangeHigh, rangeLow, equilibrium, pRatio: 0.5, zone: 'MIDDLE' };
  }

  const pRatio = Math.max(0, Math.min(1, (currentPrice - rangeLow) / rangeSpan));
  let zone: 'DISCOUNT' | 'PREMIUM' | 'MIDDLE' = 'MIDDLE';

  if (pRatio <= 0.40) zone = 'DISCOUNT';
  else if (pRatio >= 0.60) zone = 'PREMIUM';

  return {
    rangeHigh: Number(rangeHigh.toFixed(2)),
    rangeLow: Number(rangeLow.toFixed(2)),
    equilibrium,
    pRatio: Number(pRatio.toFixed(3)),
    zone
  };
}

// ---------- COMPUTE FULL TIMEFRAME INDICATORS BUNDLE ----------

export function computeTimeframeIndicators(
  tf: TrendTimeframe,
  candles: OhlcCandle[],
  livePrice: number
): TimeframeIndicators {
  const closes = candles.map((c) => c.close);
  const curPrice = livePrice || closes[closes.length - 1] || 100;

  const ema20Series = computeEmaSeries(closes, 20);
  const ema50Series = computeEmaSeries(closes, 50);
  const ema100Series = computeEmaSeries(closes, 100);
  const ema200Series = computeEmaSeries(closes, 200);

  const len = closes.length;
  const ema20 = ema20Series[len - 1] || curPrice;
  const ema50 = ema50Series[len - 1] || curPrice;
  const ema100 = ema100Series[len - 1] || curPrice;
  const ema200 = ema200Series[len - 1] || curPrice;

  // EMA Alignment
  let emaAlignment: 'BULLISH' | 'BEARISH' | 'MIXED' = 'MIXED';
  if (ema20 > ema50 && ema50 > ema100 && ema100 > ema200) {
    emaAlignment = 'BULLISH';
  } else if (ema20 < ema50 && ema50 < ema100 && ema100 < ema200) {
    emaAlignment = 'BEARISH';
  }

  const atr14 = computeAtr(candles, 14);

  // EMA 50 Slope in ATR
  const lookbackEma = Math.min(10, len - 1);
  const ema50Diff = ema50 - (ema50Series[len - 1 - lookbackEma] || ema50);
  const ema50SlopeAtr = Number(((ema50Diff / (atr14 || 1)) / (lookbackEma || 1)).toFixed(3));

  const priceVsEma20Pct = Number((((curPrice - ema20) / ema20) * 100).toFixed(2));

  // RSI
  const rsiSeries = computeRsiSeries(closes, 14);
  const rsi14 = rsiSeries[rsiSeries.length - 1] || 50;

  let rsiState: 'OVERBOUGHT' | 'OVERSOLD' | 'BULLISH_MOMENTUM' | 'BEARISH_MOMENTUM' | 'NEUTRAL' = 'NEUTRAL';
  if (rsi14 >= 70) rsiState = 'OVERBOUGHT';
  else if (rsi14 <= 30) rsiState = 'OVERSOLD';
  else if (rsi14 >= 55) rsiState = 'BULLISH_MOMENTUM';
  else if (rsi14 <= 45) rsiState = 'BEARISH_MOMENTUM';

  // MACD & ADX
  const macd = computeMacd(closes, 12, 26, 9);
  const adx = computeAdx(candles, 14);

  // Volume & OBV
  const volumes = candles.map((c) => c.volume);
  const volSma20Series = computeSmaSeries(volumes, 20);
  const currentVol = volumes[volumes.length - 1] || 1000;
  const sma20Vol = volSma20Series[volSma20Series.length - 1] || currentVol;
  const volRatio = Number((currentVol / (sma20Vol || 1)).toFixed(2));
  const obvResult = computeObv(candles);

  const vwap = computeVwap(candles);
  const volumeProfile = computeVolumeProfile(candles, 24);

  // Swings, SMC Zones & Events
  const swings = detectSwings(candles, atr14, 3, 3);
  const orderBlocks = detectOrderBlocks(candles, tf, atr14);
  const fvgs = detectFvgs(candles, tf);
  const events = detectStructureEvents(candles, swings);
  const rsiDivergence = detectRsiDivergence(candles, rsiSeries, swings);
  const premiumDiscount = computePremiumDiscount(candles, swings, curPrice);

  // Dynamic Supports & Resistances
  const dynamicSupports: number[] = [
    Number(ema20.toFixed(2)),
    Number(ema50.toFixed(2)),
    volumeProfile.val,
    premiumDiscount.rangeLow
  ]
    .filter((v) => v < curPrice)
    .sort((a, b) => b - a);

  const dynamicResistances: number[] = [
    Number(ema20.toFixed(2)),
    Number(ema50.toFixed(2)),
    volumeProfile.vah,
    premiumDiscount.rangeHigh
  ]
    .filter((v) => v > curPrice)
    .sort((a, b) => a - b);

  // Invalidation Level: Structural low of demand or last swing low for long, or swing high for short
  let invalidationLevel = curPrice - atr14 * 1.8;
  const lastLow = swings.filter((s) => s.type === 'LOW').slice(-1)[0];
  if (lastLow) {
    invalidationLevel = Number((lastLow.price - atr14 * 0.3).toFixed(2));
  }

  return {
    ema20: Number(ema20.toFixed(2)),
    ema50: Number(ema50.toFixed(2)),
    ema100: Number(ema100.toFixed(2)),
    ema200: Number(ema200.toFixed(2)),
    emaAlignment,
    ema50SlopeAtr,
    priceVsEma20Pct,
    rsi14,
    rsiState,
    rsiDivergence,
    macd,
    adx,
    atr14: Number(atr14.toFixed(2)),
    volume: {
      current: Math.round(currentVol),
      sma20: Math.round(sma20Vol),
      ratio: volRatio,
      obv: obvResult.obv,
      obvTrend: obvResult.trend
    },
    vwap,
    volumeProfile,
    swings,
    orderBlocks,
    fvgs,
    events,
    premiumDiscount,
    dynamicSupports: dynamicSupports.slice(0, 3),
    dynamicResistances: dynamicResistances.slice(0, 3),
    invalidationLevel
  };
}
