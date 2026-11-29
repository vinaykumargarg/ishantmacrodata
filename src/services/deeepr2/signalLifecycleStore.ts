import {
  AlertRule,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  MasterDecisionPacket,
  OhlcCandle,
  PaperTradeOrder,
  SignalLifecycleState,
  TrackedSignalRecord,
} from './types';

const SIGNALS_STORAGE_KEY = 'DEEEPR2_ACTIVE_SIGNALS_V1';
const LEDGER_STORAGE_KEY = 'DEEEPR2_IMMUTABLE_LEDGER_V1';
const ALERTS_STORAGE_KEY = 'DEEEPR2_ALERTS_V1';
const PAPER_STORAGE_KEY = 'DEEEPR2_PAPER_ORDERS_V1';
const COOLDOWN_STORAGE_KEY = 'DEEEPR2_COOLDOWN_V1';

interface PostExitCooldown {
  symbol: DeeeprAssetSymbol;
  tf: DeeeprTimeframe;
  lastDirection: 'LONG' | 'SHORT';
  closedAtMs: number;
  closedAtBarTime: number | null;
  cooldownMs: number;
  reason: string;
}

function getCooldownMap(): Record<string, PostExitCooldown> {
  return readStorage<Record<string, PostExitCooldown>>(COOLDOWN_STORAGE_KEY, {});
}

function recordPostExitCooldown(
  symbol: DeeeprAssetSymbol,
  tf: DeeeprTimeframe,
  lastDirection: 'LONG' | 'SHORT',
  closedAtBarTime: number | null,
  reason: string
): void {
  const map = getCooldownMap();
  const cooldownMs =
    tf === '5M'
      ? 10 * 60 * 1000
      : tf === '15M'
        ? 25 * 60 * 1000
        : tf === '30M'
          ? 40 * 60 * 1000
          : 60 * 60 * 1000;
  map[slotKey(symbol, tf)] = {
    symbol,
    tf,
    lastDirection,
    closedAtMs: Date.now(),
    closedAtBarTime,
    cooldownMs,
    reason,
  };
  writeStorage(COOLDOWN_STORAGE_KEY, map);
}

const memStore = new Map<string, string>();

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(key)
        : memStore.get(key) ?? null;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  const encoded = JSON.stringify(value);
  memStore.set(key, encoded);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, encoded);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function slotKey(symbol: DeeeprAssetSymbol, tf: DeeeprTimeframe): string {
  return `${symbol}:${tf}`;
}

export function getActiveSignalsMap(): Record<string, TrackedSignalRecord> {
  return readStorage<Record<string, TrackedSignalRecord>>(SIGNALS_STORAGE_KEY, {});
}

export function getImmutableLedger(): TrackedSignalRecord[] {
  return readStorage<TrackedSignalRecord[]>(LEDGER_STORAGE_KEY, []);
}

export function getLedgerStatsForSymbol(symbol?: DeeeprAssetSymbol): {
  sampleSize: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  totalNetR: number;
} {
  const all = getImmutableLedger();
  const subset = symbol ? all.filter((r) => r.symbol === symbol) : all;
  const closed = subset.filter((r) => r.closedAtMs !== null && r.realizedR !== null);
  const wins = closed.filter((r) => (r.realizedR ?? 0) > 0).length;
  const losses = closed.filter((r) => (r.realizedR ?? 0) <= 0).length;
  const totalNetR = Number(
    closed.reduce((acc, r) => acc + (r.realizedR ?? 0), 0).toFixed(2)
  );
  return {
    sampleSize: closed.length,
    wins,
    losses,
    winRatePct: closed.length >= 1 ? Number(((wins / closed.length) * 100).toFixed(1)) : null,
    totalNetR,
  };
}

function isTerminalState(state: SignalLifecycleState): boolean {
  return state === 'TP3_HIT' || state === 'SL_HIT' || state === 'INVALIDATED';
}

function appendToImmutableLedger(record: TrackedSignalRecord): void {
  const ledger = getImmutableLedger();
  const existingIdx = ledger.findIndex((r) => r.id === record.id);
  const snapshot: TrackedSignalRecord = JSON.parse(JSON.stringify(record));
  if (existingIdx >= 0) {
    ledger[existingIdx] = snapshot;
  } else {
    ledger.unshift(snapshot);
  }
  writeStorage(LEDGER_STORAGE_KEY, ledger.slice(0, 250));
}

export function createSignalFromDecision(
  decision: MasterDecisionPacket
): TrackedSignalRecord | null {
  if (decision.verdict === 'WAIT') return null;
  const p = decision.plan;
  if (
    p.entryZone.low === null ||
    p.entryZone.high === null ||
    p.entryZone.optimal === null ||
    p.stopLoss === null ||
    p.tp1 === null ||
    p.tp2 === null ||
    p.tp3 === null ||
    p.invalidationLevel === null
  ) {
    return null;
  }

  const nowMs = Date.now();
  const direction = decision.verdict;
  const price = decision.assetPrice ?? p.entryZone.optimal;
  const inEntryZone = price >= p.entryZone.low && price <= p.entryZone.high;
  const initialState: SignalLifecycleState = inEntryZone ? 'ENTRY_TRIGGERED' : 'CONFIRMED';

  const record: TrackedSignalRecord = {
    id: `SIG-${decision.symbol}-${decision.timeframe}-${decision.evaluatedCandleCloseTime ?? nowMs}`,
    symbol: decision.symbol,
    timeframe: decision.timeframe,
    direction,
    createdAtMs: nowMs,
    signalCandleCloseTime: decision.evaluatedCandleCloseTime,
    lastClosedCandleTime: decision.evaluatedCandleCloseTime,
    state: initialState,
    entryMethod: p.entryMethod,
    entryZoneLow: p.entryZone.low,
    entryZoneHigh: p.entryZone.high,
    plannedEntry: p.entryZone.worstEdge ?? p.entryZone.optimal,
    filledEntry: inEntryZone ? price : null,
    stopLoss: p.stopLoss,
    initialStopLoss: p.stopLoss,
    tp1: p.tp1,
    tp2: p.tp2,
    tp3: p.tp3,
    tp1Hit: false,
    tp2Hit: false,
    tp3Hit: false,
    movedToBreakeven: false,
    invalidationLevel: p.invalidationLevel,
    invalidationCondition: p.invalidationCondition,
    setupQualityScore: decision.setupQualityScore,
    regimeLabel: decision.regime.label,
    keyDrivers: [...p.keyDrivers],
    laneBiases: {
      TECHNICAL: decision.lanes.find((l) => l.lane === 'TECHNICAL')?.bias ?? 'NEUTRAL',
      FLOW: decision.lanes.find((l) => l.lane === 'FLOW')?.bias ?? 'NEUTRAL',
      MACRO: decision.lanes.find((l) => l.lane === 'MACRO')?.bias ?? 'NEUTRAL',
      NEWS: decision.lanes.find((l) => l.lane === 'NEWS')?.bias ?? 'NEUTRAL',
    },
    closedAtMs: null,
    exitPrice: null,
    realizedR: null,
    realizedPct: null,
    mfeR: 0,
    maeR: 0,
    revisions: [
      {
        timestampMs: nowMs,
        fromState: 'NONE',
        toState: initialState,
        reason: `4-Lane Decision confirmed ${direction} (${decision.plan.setupGrade}, SQ ${decision.setupQualityScore})`,
        priceAtEvent: price,
        candleCloseTime: decision.evaluatedCandleCloseTime,
      },
    ],
  };

  return record;
}

/**
 * Evaluate lifecycle ONLY on closed candle progressions for outcome & invalidation
 * (never lets intra-candle wick flip thesis; never widens stop loss; preserves SL_HIT forever).
 */
export function advanceLifecycleOnClosedCandle(
  record: TrackedSignalRecord,
  closedCandle: OhlcCandle
): TrackedSignalRecord {
  if (isTerminalState(record.state)) return record;
  if (
    record.lastClosedCandleTime !== null &&
    closedCandle.time <= record.lastClosedCandleTime
  ) {
    return record;
  }

  const next: TrackedSignalRecord = {
    ...record,
    revisions: [...record.revisions],
    lastClosedCandleTime: closedCandle.time,
  };

  const entryRef = next.filledEntry ?? next.plannedEntry;
  const riskPts = Math.abs(entryRef - next.initialStopLoss);
  if (riskPts <= 0) return next;

  const transition = (toState: SignalLifecycleState, reason: string, eventPrice: number) => {
    const prev = next.state;
    next.state = toState;
    next.revisions.push({
      timestampMs: Date.now(),
      fromState: prev,
      toState,
      reason,
      priceAtEvent: eventPrice,
      candleCloseTime: closedCandle.time,
    });
  };

  // If CONFIRMED and waiting pullback into zone, check if candle filled the planned zone
  if (next.state === 'CONFIRMED') {
    const touchedZone =
      closedCandle.low <= next.entryZoneHigh && closedCandle.high >= next.entryZoneLow;
    if (touchedZone) {
      next.filledEntry = Math.min(Math.max(closedCandle.close, next.entryZoneLow), next.entryZoneHigh);
      transition(
        'ACTIVE',
        `Closed candle entered planned zone [${next.entryZoneLow} - ${next.entryZoneHigh}]`,
        next.filledEntry
      );
    } else if (
      (next.direction === 'LONG' && closedCandle.close < next.initialStopLoss) ||
      (next.direction === 'SHORT' && closedCandle.close > next.initialStopLoss)
    ) {
      next.closedAtMs = Date.now();
      next.exitPrice = closedCandle.close;
      next.realizedR = 0; // Expired/invalidated prior to entry fill
      next.realizedPct = 0;
      transition(
        'INVALIDATED',
        'Setup invalidated before entry fill: price closed beyond structural SL',
        closedCandle.close
      );
      appendToImmutableLedger(next);
      return next;
    } else {
      return next;
    }
  }

  if (next.state === 'ENTRY_TRIGGERED') {
    next.state = 'ACTIVE';
    if (next.filledEntry === null) next.filledEntry = next.plannedEntry;
  }

  const activeEntry = next.filledEntry ?? next.plannedEntry;

  // Update MFE & MAE strictly from bar extremes
  if (next.direction === 'LONG') {
    const favR = (closedCandle.high - activeEntry) / riskPts;
    const advR = (activeEntry - closedCandle.low) / riskPts;
    next.mfeR = Math.max(next.mfeR, Number(favR.toFixed(2)));
    next.maeR = Math.max(next.maeR, Number(advR.toFixed(2)));
  } else {
    const favR = (activeEntry - closedCandle.low) / riskPts;
    const advR = (closedCandle.high - activeEntry) / riskPts;
    next.mfeR = Math.max(next.mfeR, Number(favR.toFixed(2)));
    next.maeR = Math.max(next.maeR, Number(advR.toFixed(2)));
  }

  // SL evaluated BEFORE TP on the same bar (conservative institutional ordering — zero optimistic illusion)
  const slTouched =
    next.direction === 'LONG'
      ? closedCandle.low <= next.stopLoss
      : closedCandle.high >= next.stopLoss;

  if (slTouched) {
    next.exitPrice = next.stopLoss;
    next.closedAtMs = Date.now();
    const rawR =
      next.direction === 'LONG'
        ? (next.stopLoss - activeEntry) / riskPts
        : (activeEntry - next.stopLoss) / riskPts;
    // If TP1 was already banked (40% at TP1, rest exited at BE or SL), realize weighted R cleanly
    next.realizedR = next.tp1Hit
      ? Number((0.4 * ((Math.abs(next.tp1 - activeEntry)) / riskPts) + 0.6 * rawR).toFixed(2))
      : Number(rawR.toFixed(2));
    next.realizedPct = Number(
      (((next.direction === 'LONG' ? next.stopLoss - activeEntry : activeEntry - next.stopLoss) /
        activeEntry) *
        100).toFixed(2)
    );
    transition(
      'SL_HIT',
      `Stop loss hit at ${next.stopLoss} on bar ${new Date(closedCandle.time * 1000).toISOString()}`,
      next.stopLoss
    );
    appendToImmutableLedger(next);
    return next;
  }

  // Structural thesis invalidation by closed candle beyond invalidationLevel
  const invalidatedByClose =
    next.direction === 'LONG'
      ? closedCandle.close < next.invalidationLevel
      : closedCandle.close > next.invalidationLevel;
  if (invalidatedByClose) {
    next.exitPrice = closedCandle.close;
    next.closedAtMs = Date.now();
    const rawR =
      next.direction === 'LONG'
        ? (closedCandle.close - activeEntry) / riskPts
        : (activeEntry - closedCandle.close) / riskPts;
    next.realizedR = Number(rawR.toFixed(2));
    next.realizedPct = Number(
      (((next.direction === 'LONG' ? closedCandle.close - activeEntry : activeEntry - closedCandle.close) /
        activeEntry) *
        100).toFixed(2)
    );
    transition(
      'INVALIDATED',
      `Closed candle breached invalidation level ${next.invalidationLevel}`,
      closedCandle.close
    );
    appendToImmutableLedger(next);
    return next;
  }

  // Target progression: TP1 -> TP2 -> TP3
  const hitTp1 =
    !next.tp1Hit &&
    (next.direction === 'LONG' ? closedCandle.high >= next.tp1 : closedCandle.low <= next.tp1);
  if (hitTp1) {
    next.tp1Hit = true;
    next.movedToBreakeven = true;
    // Move protective SL to entry (breakeven), NEVER further away!
    if (
      (next.direction === 'LONG' && activeEntry > next.stopLoss) ||
      (next.direction === 'SHORT' && activeEntry < next.stopLoss)
    ) {
      next.stopLoss = activeEntry;
    }
    transition('TP1_HIT', `TP1 reached (${next.tp1}); SL trailed to Breakeven (${activeEntry})`, next.tp1);
  }

  const hitTp2 =
    !next.tp2Hit &&
    (next.direction === 'LONG' ? closedCandle.high >= next.tp2 : closedCandle.low <= next.tp2);
  if (hitTp2) {
    next.tp2Hit = true;
    transition('TP2_HIT', `TP2 reached (${next.tp2})`, next.tp2);
  }

  const hitTp3 =
    !next.tp3Hit &&
    (next.direction === 'LONG' ? closedCandle.high >= next.tp3 : closedCandle.low <= next.tp3);
  if (hitTp3) {
    next.tp3Hit = true;
    next.exitPrice = next.tp3;
    next.closedAtMs = Date.now();
    const fullR =
      next.direction === 'LONG'
        ? (next.tp3 - activeEntry) / riskPts
        : (activeEntry - next.tp3) / riskPts;
    next.realizedR = Number(fullR.toFixed(2));
    next.realizedPct = Number(
      (((next.direction === 'LONG' ? next.tp3 - activeEntry : activeEntry - next.tp3) /
        activeEntry) *
        100).toFixed(2)
    );
    transition('TP3_HIT', `Full structural TP3 achieved (${next.tp3})`, next.tp3);
    appendToImmutableLedger(next);
  }

  return next;
}

/**
 * Single source of truth reconciliation:
 * - If an active unclosed signal already exists for (symbol, tf), keep tracking it strictly!
 * - Prevents intra-candle / short-term opposite flipping unless SL/TP3/Invalidation was hit.
 * - Updates immutable ledger whenever a trade closes.
 */
export function reconcileDecisionWithLifecycle(
  decision: MasterDecisionPacket,
  latestClosedCandle: OhlcCandle | null
): {
  activeRecord: TrackedSignalRecord | null;
  effectiveDecision: MasterDecisionPacket;
  ledger: TrackedSignalRecord[];
} {
  const map = getActiveSignalsMap();
  const key = slotKey(decision.symbol, decision.timeframe);
  let current: TrackedSignalRecord | null = map[key] ?? null;

  if (current && latestClosedCandle) {
    current = advanceLifecycleOnClosedCandle(current, latestClosedCandle);
    if (isTerminalState(current.state)) {
      recordPostExitCooldown(
        decision.symbol,
        decision.timeframe,
        current.direction,
        latestClosedCandle.time,
        `Previous ${current.direction} trade closed (${current.state}) — waiting market cooldown before opposite or re-entry.`
      );
      delete map[key];
      writeStorage(SIGNALS_STORAGE_KEY, map);
      current = null;
    } else {
      map[key] = current;
      writeStorage(SIGNALS_STORAGE_KEY, map);
    }
  }

  // Enforce Post-Exit / Invalidation Anti-Flip Cooldown
  const cooldownMap = getCooldownMap();
  const cd = cooldownMap[key];
  let cooldownActive = false;
  let cooldownMsg: string | null = null;
  if (cd) {
    const elapsedMs = Date.now() - cd.closedAtMs;
    if (elapsedMs < cd.cooldownMs) {
      cooldownActive = true;
      const minsLeft = Math.max(1, Math.ceil((cd.cooldownMs - elapsedMs) / 60000));
      cooldownMsg = `ANTI-FLIP COOLDOWN ACTIVE (${minsLeft}m remaining): Previous ${cd.lastDirection} setup terminated. Waiting fresh closed-candle structure before next entry.`;
    } else {
      delete cooldownMap[key];
      writeStorage(COOLDOWN_STORAGE_KEY, cooldownMap);
    }
  }

  // Cross-Timeframe Consistency Guard: don't open 15M/1H opposite to active locked HTF trade on same symbol
  const htfConflictsLocked = Object.values(map).find(
    (rec) =>
      rec.symbol === decision.symbol &&
      !isTerminalState(rec.state) &&
      rec.timeframe !== decision.timeframe &&
      (rec.timeframe === '1D' || rec.timeframe === '4H' || (rec.timeframe === '1H' && decision.timeframe === '15M')) &&
      decision.verdict !== 'WAIT' &&
      rec.direction !== decision.verdict
  );

  let effectiveDecision = decision;

  if (!current && decision.verdict !== 'WAIT') {
    if (cooldownActive) {
      effectiveDecision = {
        ...decision,
        verdict: 'WAIT',
        armedState: 'WAIT',
        plan: {
          ...decision.plan,
          direction: 'WAIT',
          setupGrade: 'WAIT',
          cooldownActive: true,
          cooldownMessage: cooldownMsg,
          missingConditions: [cooldownMsg ?? 'Cooldown active', ...decision.plan.missingConditions],
          detailedReasoning: `${cooldownMsg} ${decision.plan.detailedReasoning}`,
        },
      };
    } else if (htfConflictsLocked) {
      const lockMsg = `HTF LOCK CONFLICT: ${decision.symbol} ${htfConflictsLocked.timeframe} is actively LOCKED ${htfConflictsLocked.direction}. Lower TF opposite ${decision.verdict} blocked to prevent flip-flop.`;
      effectiveDecision = {
        ...decision,
        verdict: 'WAIT',
        armedState: 'WAIT',
        plan: {
          ...decision.plan,
          direction: 'WAIT',
          setupGrade: 'WAIT',
          missingConditions: [lockMsg, ...decision.plan.missingConditions],
          detailedReasoning: lockMsg,
        },
      };
    } else {
      const created = createSignalFromDecision(decision);
      if (created) {
        map[key] = created;
        writeStorage(SIGNALS_STORAGE_KEY, map);
        current = created;
      }
    }
  }

  // If an active non-terminal thesis exists, prevent accidental flip to opposite direction
  if (current && !isTerminalState(current.state)) {
    const lockedDir = current.direction;
    const lockedSq = current.setupQualityScore;
    const lockedGrade = lockedSq >= 82 ? 'A+' : lockedSq >= 72 ? 'A' : 'B';
    effectiveDecision = {
      ...decision,
      verdict: lockedDir,
      armedState: lockedDir,
      setupQualityScore: lockedSq,
      plan: {
        ...decision.plan,
        direction: lockedDir,
        setupGrade: lockedGrade,
        entryZone: {
          low: current.entryZoneLow,
          high: current.entryZoneHigh,
          optimal: current.plannedEntry,
          worstEdge: current.plannedEntry,
          zoneLabel: decision.plan.entryZone.zoneLabel,
        },
        stopLoss: current.stopLoss,
        tp1: current.tp1,
        tp2: current.tp2,
        tp3: current.tp3,
        invalidationLevel: current.invalidationLevel,
        invalidationCondition: current.invalidationCondition,
        keyDrivers: current.keyDrivers.length > 0 ? current.keyDrivers : decision.plan.keyDrivers,
        missingConditions: [],
        detailedReasoning: `ACTIVE THESIS LOCKED (${current.state}): Holding ${lockedDir} from ${current.plannedEntry}. ${current.tp1Hit ? 'TP1 hit (SL moved to Breakeven). ' : ''}Opposite signals strictly blocked until SL (${current.stopLoss}), TP3 (${current.tp3}), or closed-candle invalidation (${current.invalidationLevel}).`,
        logicBreakdown: decision.plan.logicBreakdown
          ? {
              ...decision.plan.logicBreakdown,
              headline: `LOCKED ${lockedDir} — ${current.state} (${lockedSq}/100)`,
              antiFlipLockStatus: `LOCKED ${lockedDir} [${current.state}]: Opposite direction blocked until SL (${current.stopLoss}), TP3 (${current.tp3}), or closed candle close beyond ${current.invalidationLevel}.`,
            }
          : decision.plan.logicBreakdown,
      },
    };
  }

  return {
    activeRecord: current,
    effectiveDecision,
    ledger: getImmutableLedger(),
  };
}

export function manuallyCloseActiveSignal(
  symbol: DeeeprAssetSymbol,
  tf: DeeeprTimeframe,
  exitPrice: number,
  reason: string
): TrackedSignalRecord[] {
  const map = getActiveSignalsMap();
  const key = slotKey(symbol, tf);
  const current = map[key];
  if (!current) return getImmutableLedger();

  const entryRef = current.filledEntry ?? current.plannedEntry;
  const riskPts = Math.max(1e-8, Math.abs(entryRef - current.initialStopLoss));
  const realizedR = Number(
    ((current.direction === 'LONG' ? exitPrice - entryRef : entryRef - exitPrice) / riskPts).toFixed(2)
  );
  const realizedPct = Number(
    (((current.direction === 'LONG' ? exitPrice - entryRef : entryRef - exitPrice) / entryRef) * 100).toFixed(2)
  );

  const closed: TrackedSignalRecord = {
    ...current,
    state: 'INVALIDATED',
    closedAtMs: Date.now(),
    exitPrice,
    realizedR,
    realizedPct,
    revisions: [
      ...current.revisions,
      {
        timestampMs: Date.now(),
        fromState: current.state,
        toState: 'INVALIDATED',
        reason,
        priceAtEvent: exitPrice,
        candleCloseTime: current.lastClosedCandleTime,
      },
    ],
  };

  appendToImmutableLedger(closed);
  recordPostExitCooldown(
    symbol,
    tf,
    current.direction,
    current.lastClosedCandleTime,
    `Manually closed ${current.direction} thesis — brief cooldown active to avoid immediate re-entry.`
  );
  delete map[key];
  writeStorage(SIGNALS_STORAGE_KEY, map);
  return getImmutableLedger();
}

// ---------- ALERTS & PAPER ORDERS ----------

export function getAlertRules(): AlertRule[] {
  return readStorage<AlertRule[]>(ALERTS_STORAGE_KEY, []);
}

export function addAlertRule(
  rule: Omit<AlertRule, 'id' | 'active' | 'triggeredAtMs' | 'createdAtMs'>
): AlertRule[] {
  const existing = getAlertRules();
  const item: AlertRule = {
    ...rule,
    id: `ALT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    active: true,
    triggeredAtMs: null,
    createdAtMs: Date.now(),
  };
  const next = [item, ...existing].slice(0, 50);
  writeStorage(ALERTS_STORAGE_KEY, next);
  return next;
}

export function evaluateAlertTriggers(
  symbol: DeeeprAssetSymbol,
  livePrice: number | null,
  decision: MasterDecisionPacket
): { alerts: AlertRule[]; newlyTriggered: AlertRule[] } {
  const all = getAlertRules();
  const newlyTriggered: AlertRule[] = [];
  const next = all.map((a) => {
    if (!a.active || a.symbol !== symbol) return a;
    let fired = false;
    if (a.conditionType === 'PRICE_ABOVE' && a.targetPrice !== null && livePrice !== null && livePrice >= a.targetPrice) {
      fired = true;
    } else if (a.conditionType === 'PRICE_BELOW' && a.targetPrice !== null && livePrice !== null && livePrice <= a.targetPrice) {
      fired = true;
    } else if (a.conditionType === 'SIGNAL_CONFIRMED' && decision.verdict !== 'WAIT') {
      fired = true;
    } else if (
      a.conditionType === 'INVALIDATION_BREACHED' &&
      a.targetPrice !== null &&
      livePrice !== null &&
      Math.abs(livePrice - a.targetPrice) <= 0.0005 * a.targetPrice
    ) {
      fired = true;
    }
    if (fired) {
      const updated = { ...a, active: false, triggeredAtMs: Date.now() };
      newlyTriggered.push(updated);
      return updated;
    }
    return a;
  });
  if (newlyTriggered.length > 0) writeStorage(ALERTS_STORAGE_KEY, next);
  return { alerts: next, newlyTriggered };
}

export function deleteAlertRule(id: string): AlertRule[] {
  const next = getAlertRules().filter((a) => a.id !== id);
  writeStorage(ALERTS_STORAGE_KEY, next);
  return next;
}

export function getPaperTradeOrders(): PaperTradeOrder[] {
  return readStorage<PaperTradeOrder[]>(PAPER_STORAGE_KEY, []);
}

export function placePaperTradeOrder(
  order: Omit<PaperTradeOrder, 'id' | 'status' | 'openedAtMs' | 'closedAtMs' | 'exitPrice' | 'realizedPnlUsd'>
): PaperTradeOrder[] {
  const list = getPaperTradeOrders();
  const created: PaperTradeOrder = {
    ...order,
    id: `PPR-${Date.now()}`,
    status: 'OPEN',
    openedAtMs: Date.now(),
    closedAtMs: null,
    exitPrice: null,
    realizedPnlUsd: null,
  };
  const next = [created, ...list].slice(0, 100);
  writeStorage(PAPER_STORAGE_KEY, next);
  return next;
}

export function closePaperTradeOrder(id: string, exitPrice: number): PaperTradeOrder[] {
  const next = getPaperTradeOrders().map((o) => {
    if (o.id !== id || o.status === 'CLOSED') return o;
    const pnl =
      o.direction === 'LONG'
        ? (exitPrice - o.entryPrice) * o.units
        : (o.entryPrice - exitPrice) * o.units;
    return {
      ...o,
      status: 'CLOSED' as const,
      closedAtMs: Date.now(),
      exitPrice,
      realizedPnlUsd: Number(pnl.toFixed(2)),
    };
  });
  writeStorage(PAPER_STORAGE_KEY, next);
  return next;
}
