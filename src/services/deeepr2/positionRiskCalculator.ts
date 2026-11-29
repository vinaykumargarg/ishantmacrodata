import { getImmutableLedger } from './signalLifecycleStore';
import {
  DailyRiskGuardState,
  DEEEPR_ASSET_SPECS,
  PositionSizingInput,
  PositionSizingOutput,
  TrackedSignalRecord,
} from './types';

function utcDateKey(ms: number = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Computes live daily risk protection state from completed ledger trades + current daily caps.
 * Never allows position scaling / martingale increases after losing trades.
 */
export function evaluateDailyRiskGuard(
  accountBalanceUsd: number,
  dailyLossLimitUsd: number,
  maxTradesPerDay: number,
  ledgerOverride?: TrackedSignalRecord[]
): DailyRiskGuardState {
  const todayKey = utcDateKey();
  const ledger = ledgerOverride ?? getImmutableLedger();

  const todaysClosed = ledger
    .filter((r) => r.closedAtMs !== null && utcDateKey(r.closedAtMs) === todayKey)
    .sort((a, b) => (a.closedAtMs ?? 0) - (b.closedAtMs ?? 0));

  let consecutiveLossesToday = 0;
  let realizedPctToday = 0;

  for (const t of todaysClosed) {
    const r = t.realizedR ?? 0;
    realizedPctToday += t.realizedPct ?? 0;
    if (r <= 0) consecutiveLossesToday++;
    else consecutiveLossesToday = 0;
  }

  // Approximate realized PnL USD conservatively using 1% default baseline if unit size unknown
  const realizedPnlUsdToday = Number(
    ((accountBalanceUsd * realizedPctToday) / 100).toFixed(2)
  );

  const dailyLossLimitReached =
    dailyLossLimitUsd > 0 && realizedPnlUsdToday <= -Math.abs(dailyLossLimitUsd);
  const maxTradesReached =
    maxTradesPerDay > 0 && todaysClosed.length >= maxTradesPerDay;

  return {
    dateKey: todayKey,
    tradesToday: todaysClosed.length,
    realizedPnlUsdToday,
    consecutiveLossesToday,
    dailyLossLimitReached,
    maxTradesReached,
    lossRecoveryLockActive: dailyLossLimitReached || consecutiveLossesToday >= 2,
  };
}

/**
 * Pure position sizing and risk management calculator.
 * Anti-martingale rule: strictly caps risk at min(account * riskPct, maxAcceptableLossUsd),
 * and cuts permitted risk by 50% if consecutiveLossesToday >= 1 (never scales up after losses).
 */
export function calculatePositionSizing(
  input: PositionSizingInput,
  guard?: DailyRiskGuardState
): PositionSizingOutput {
  const spec = DEEEPR_ASSET_SPECS[input.symbol];
  const {
    accountBalanceUsd,
    riskPercent,
    maxAcceptableLossUsd,
    leverage,
    entryPrice,
    stopLoss,
    tp1,
    tp2,
    tp3,
  } = input;

  if (accountBalanceUsd <= 0 || entryPrice <= 0 || stopLoss <= 0) {
    return {
      valid: false,
      reason: 'Valid balance, entry price, and stop-loss required',
      allowedRiskUsd: 0,
      stopDistancePts: 0,
      stopDistancePct: 0,
      positionUnits: 0,
      positionNotionalUsd: 0,
      requiredMarginUsd: 0,
      slLossUsd: 0,
      tp1ProfitUsd: null,
      tp2ProfitUsd: null,
      tp3ProfitUsd: null,
      rrTp1: null,
      rrTp2: null,
      rrTp3: null,
      overLeverageWarning: null,
    };
  }

  if (guard?.dailyLossLimitReached) {
    return {
      valid: false,
      reason: 'DAILY LOSS LIMIT REACHED — Trading locked to protect capital',
      allowedRiskUsd: 0,
      stopDistancePts: 0,
      stopDistancePct: 0,
      positionUnits: 0,
      positionNotionalUsd: 0,
      requiredMarginUsd: 0,
      slLossUsd: 0,
      tp1ProfitUsd: null,
      tp2ProfitUsd: null,
      tp3ProfitUsd: null,
      rrTp1: null,
      rrTp2: null,
      rrTp3: null,
      overLeverageWarning: 'Capital Protection Lock Active',
    };
  }

  if (guard?.maxTradesReached) {
    return {
      valid: false,
      reason: `MAX TRADES/DAY (${input.maxTradesPerDay}) REACHED — Overtrading guard active`,
      allowedRiskUsd: 0,
      stopDistancePts: 0,
      stopDistancePct: 0,
      positionUnits: 0,
      positionNotionalUsd: 0,
      requiredMarginUsd: 0,
      slLossUsd: 0,
      tp1ProfitUsd: null,
      tp2ProfitUsd: null,
      tp3ProfitUsd: null,
      rrTp1: null,
      rrTp2: null,
      rrTp3: null,
      overLeverageWarning: 'Daily Trade Cap Active',
    };
  }

  const stopDistPts = Math.abs(entryPrice - stopLoss);
  if (stopDistPts <= spec.tickSize * 0.5) {
    return {
      valid: false,
      reason: 'Stop distance too narrow (< 0.5 tick)',
      allowedRiskUsd: 0,
      stopDistancePts: 0,
      stopDistancePct: 0,
      positionUnits: 0,
      positionNotionalUsd: 0,
      requiredMarginUsd: 0,
      slLossUsd: 0,
      tp1ProfitUsd: null,
      tp2ProfitUsd: null,
      tp3ProfitUsd: null,
      rrTp1: null,
      rrTp2: null,
      rrTp3: null,
      overLeverageWarning: null,
    };
  }

  const pctRiskUsd = (accountBalanceUsd * Math.max(0.1, Math.min(5, riskPercent))) / 100;
  let allowedRiskUsd =
    maxAcceptableLossUsd > 0 ? Math.min(pctRiskUsd, maxAcceptableLossUsd) : pctRiskUsd;

  // Anti-martingale drawdown protection: halve size after a session loss, never increase
  if (guard && guard.consecutiveLossesToday >= 1) {
    allowedRiskUsd = allowedRiskUsd * 0.5;
  }

  const effectiveLev = Math.max(1, leverage);
  const rawUnits = allowedRiskUsd / (stopDistPts * spec.contractSize);
  const steppedUnits = Math.max(
    spec.minLotSize,
    Math.floor(rawUnits / spec.lotStep) * spec.lotStep
  );
  const roundedUnits = Number(steppedUnits.toFixed(4));
  const positionNotionalUsd = Number((roundedUnits * entryPrice * spec.contractSize).toFixed(2));
  const requiredMarginUsd = Number((positionNotionalUsd / effectiveLev).toFixed(2));
  const slLossUsd = Number((roundedUnits * stopDistPts * spec.contractSize).toFixed(2));

  let overLeverageWarning: string | null = null;
  if (effectiveLev > spec.maxRecommendedLeverage) {
    overLeverageWarning = `Leverage ${effectiveLev}x exceeds institutional cap (${spec.maxRecommendedLeverage}x for ${spec.shortLabel})`;
  } else if (requiredMarginUsd > accountBalanceUsd) {
    overLeverageWarning = `Required margin ($${requiredMarginUsd}) exceeds account balance ($${accountBalanceUsd}) — raise leverage or reduce risk %`;
  }

  const computeReward = (tp: number | null) => {
    if (tp === null || !Number.isFinite(tp)) return { usd: null, rr: null };
    const dist = Math.abs(tp - entryPrice);
    const usd = Number((roundedUnits * dist * spec.contractSize).toFixed(2));
    const rr = Number((dist / stopDistPts).toFixed(2));
    return { usd, rr };
  };

  const t1 = computeReward(tp1);
  const t2 = computeReward(tp2);
  const t3 = computeReward(tp3);

  return {
    valid: true,
    reason: null,
    allowedRiskUsd: Number(allowedRiskUsd.toFixed(2)),
    stopDistancePts: Number(stopDistPts.toFixed(spec.decimals)),
    stopDistancePct: Number(((stopDistPts / entryPrice) * 100).toFixed(2)),
    positionUnits: roundedUnits,
    positionNotionalUsd,
    requiredMarginUsd,
    slLossUsd,
    tp1ProfitUsd: t1.usd,
    tp2ProfitUsd: t2.usd,
    tp3ProfitUsd: t3.usd,
    rrTp1: t1.rr,
    rrTp2: t2.rr,
    rrTp3: t3.rr,
    overLeverageWarning,
  };
}
