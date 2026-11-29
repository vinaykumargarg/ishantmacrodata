import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Target,
  Zap,
} from 'lucide-react';
import {
  DEEEPR_ASSET_SPECS,
  formatAssetPrice,
  LiveQuoteSnapshot,
  MasterDecisionPacket,
  PositionSizingOutput,
  TrackedSignalRecord,
} from '../../services/deeepr2/types';

interface Props {
  quote: LiveQuoteSnapshot | null;
  decision: MasterDecisionPacket | null;
  activeRecord: TrackedSignalRecord | null;
  sizing: PositionSizingOutput | null;
  loading: boolean;
  onTradeNow: () => void;
  onSetAlert: () => void;
}

export const Deeepr2RightPanel: React.FC<Props> = ({
  quote,
  decision,
  activeRecord,
  sizing,
  loading,
  onTradeNow,
  onSetAlert,
}) => {
  if (loading && !decision) {
    return (
      <div className="w-full lg:w-[400px] xl:w-[420px] shrink-0 bg-[#0b0f17] border border-[#1b2436] rounded-lg p-4 flex flex-col gap-3">
        <div className="h-6 bg-slate-800/60 rounded animate-pulse w-2/3" />
        <div className="h-20 bg-slate-800/40 rounded animate-pulse" />
        <div className="h-32 bg-slate-800/40 rounded animate-pulse" />
        <div className="h-28 bg-slate-800/40 rounded animate-pulse" />
      </div>
    );
  }

  if (!decision) {
    return (
      <div className="w-full lg:w-[400px] xl:w-[420px] shrink-0 bg-[#0b0f17] border border-[#1b2436] rounded-lg p-5 text-xs text-slate-400">
        Select an asset and click <strong className="text-slate-200">ANALYZE MARKET</strong> to initialize DEEEPR AI 2.0 4-lane analysis.
      </div>
    );
  }

  const spec = DEEEPR_ASSET_SPECS[decision.symbol];
  const livePrice = quote?.price ?? decision.assetPrice;
  const chg24 = quote?.change24hPct ?? decision.change24hPct;
  const plan = decision.plan;
  const displayState = decision.armedState ?? decision.verdict;

  const verdictStyle =
    displayState === 'LONG'
      ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
      : displayState === 'SHORT'
        ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
        : displayState === 'ARMED-LONG'
          ? 'bg-teal-500/15 border-teal-400/50 text-teal-200'
          : displayState === 'ARMED-SHORT'
            ? 'bg-orange-500/15 border-orange-400/50 text-orange-200'
            : 'bg-amber-500/15 border-amber-500/40 text-amber-300';

  const sqColor =
    decision.setupQualityScore >= 75
      ? 'text-emerald-400'
      : decision.setupQualityScore >= 55
        ? 'text-amber-400'
        : 'text-rose-400';

  const stateSubLabel =
    plan.setupGrade !== 'WAIT'
      ? `[Grade ${plan.setupGrade}]`
      : displayState === 'ARMED-LONG'
        ? '[At Demand — Trigger Pending]'
        : displayState === 'ARMED-SHORT'
          ? '[At Supply — Trigger Pending]'
          : '[Standby — No Trigger / Filter]';

  return (
    <div className="w-full lg:w-[400px] xl:w-[420px] shrink-0 bg-[#0b0f17] border border-[#1b2436] rounded-lg flex flex-col overflow-hidden text-xs">
      {/* Header: Asset Overview & Live Price */}
      <div className="p-3.5 border-b border-[#1b2436] bg-[#0e1420]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-100">{spec.shortLabel}</span>
              <span className="text-[11px] text-slate-400 font-mono">{decision.symbol}</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 font-mono">
                {decision.timeframe}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[230px]">
              {quote?.meta.source ?? spec.displayName}
            </div>
          </div>

          <div className="text-right">
            <div className="text-base font-bold font-mono text-slate-100">
              {livePrice !== null ? `$${formatAssetPrice(livePrice, decision.symbol)}` : 'UNAVAILABLE'}
            </div>
            <div
              className={`text-[11px] font-mono font-semibold flex items-center justify-end gap-0.5 ${
                chg24 === null
                  ? 'text-slate-500'
                  : chg24 >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
              }`}
            >
              {chg24 !== null ? (
                <>
                  {chg24 >= 0 ? (
                    <ArrowUpRight className="w-3 h-3" />
                  ) : (
                    <ArrowDownRight className="w-3 h-3" />
                  )}
                  {chg24 >= 0 ? '+' : ''}
                  {chg24.toFixed(2)}%
                </>
              ) : (
                '24h: —'
              )}
            </div>
          </div>
        </div>

        {/* Metrics Strip: RSI, ADX, Regime */}
        <div className="grid grid-cols-3 gap-1.5 mt-3 pt-2.5 border-t border-[#1b2436]/80">
          <div className="bg-[#070a10] rounded px-2 py-1 border border-[#1b2436]">
            <div className="text-[10px] text-slate-500">RSI (14)</div>
            <div className="font-mono font-semibold text-slate-200">
              {decision.rsi14 !== null ? decision.rsi14.toFixed(1) : '—'}
            </div>
          </div>
          <div className="bg-[#070a10] rounded px-2 py-1 border border-[#1b2436]">
            <div className="text-[10px] text-slate-500">ADX (14)</div>
            <div className="font-mono font-semibold text-slate-200">
              {decision.regime.adx14 !== null ? decision.regime.adx14.toFixed(1) : '—'}
            </div>
          </div>
          <div className="bg-[#070a10] rounded px-2 py-1 border border-[#1b2436]">
            <div className="text-[10px] text-slate-500">ATR %</div>
            <div className="font-mono font-semibold text-slate-200">
              {decision.regime.atrPct !== null ? `${decision.regime.atrPct}%` : '—'}
            </div>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between text-[11px] bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-1.5">
          <span className="text-slate-400">Market Regime</span>
          <span className="font-semibold text-sky-300">{decision.regime.label}</span>
        </div>
      </div>

      {/* Scrollable Position Analysis Body */}
      <div className="p-3.5 space-y-3 overflow-y-auto max-h-[680px]">
        {/* Dominant Verdict + Separated Score Metrics */}
        <div className={`rounded-lg border p-3 ${verdictStyle}`}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-wider opacity-80 flex items-center gap-1">
                Dominant Master Decision
                {activeRecord && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] bg-black/30 px-1.5 py-0.5 rounded">
                    <Lock className="w-2.5 h-2.5" /> {activeRecord.state}
                  </span>
                )}
              </div>
              <div className="text-xl font-black tracking-wide mt-0.5">
                {displayState}{' '}
                <span className="text-xs font-semibold opacity-80">
                  {stateSubLabel}
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase opacity-80">Setup Quality</div>
              <div className={`text-lg font-mono font-bold ${sqColor}`}>
                {decision.setupQualityScore}
                <span className="text-xs text-slate-400">/100</span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[11px]">
            <span>
              Historical Win Rate:{' '}
              <b className="font-mono">
                {decision.historicalWinRate !== null
                  ? `${decision.historicalWinRate}%`
                  : 'N/A'}
              </b>{' '}
              <span className="opacity-75">({decision.confidenceBasis})</span>
            </span>
            <span className="font-mono">Conf: {decision.calibratedConfidence}%</span>
          </div>

          {/* Side-by-Side Long vs Short Readiness Bar */}
          <div className="mt-2 pt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-[10px]">
            <div className="bg-black/25 rounded px-2 py-1 flex items-center justify-between">
              <span className="text-emerald-300 font-semibold">LONG Readiness</span>
              <span className="font-mono font-bold text-white">{decision.longQualityScore}/100</span>
            </div>
            <div className="bg-black/25 rounded px-2 py-1 flex items-center justify-between">
              <span className="text-rose-300 font-semibold">SHORT Readiness</span>
              <span className="font-mono font-bold text-white">{decision.shortQualityScore}/100</span>
            </div>
          </div>
        </div>

        {/* Anti-Flip Cooldown / Stability Alert */}
        {plan.cooldownActive && plan.cooldownMessage && (
          <div className="bg-amber-500/15 border border-amber-500/45 rounded-lg p-2.5 text-[11px] text-amber-200 flex items-start gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-amber-300">ANTI-FLIP COOLDOWN LOCK</div>
              <div className="mt-0.5 leading-snug">{plan.cooldownMessage}</div>
            </div>
          </div>
        )}

        {/* Intermarket Dynamic Flow (USDT.D for Crypto / DXY for Gold) */}
        {decision.intermarket && (
          <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                {decision.intermarket.referenceIndexName}
              </span>
              <div className="flex items-center gap-1.5">
                {decision.intermarket.referencePrice !== null && (
                  <span className="font-mono font-bold text-slate-100 text-xs">
                    {decision.intermarket.assetCategory === 'CRYPTO'
                      ? `${decision.intermarket.referencePrice.toFixed(2)}%`
                      : decision.intermarket.referencePrice.toFixed(2)}
                  </span>
                )}
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                    decision.intermarket.macroPermission === 'VETO_LONG' ||
                    decision.intermarket.macroPermission === 'VETO_SHORT'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : decision.intermarket.macroPermission === 'PERMIT_LONG' ||
                        decision.intermarket.macroPermission === 'PERMIT_SHORT'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                  }`}
                >
                  {decision.intermarket.macroPermission.replace(/_/g, ' ')}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-amber-200/90 bg-[#0b0f17] border border-[#1b2436] rounded p-2 leading-relaxed">
              <b className="text-slate-300">Macro Flow:</b> {decision.intermarket.hinglishSummary}
            </div>
          </div>
        )}

        {/* Exact Trade Parameters (Entry, SL, TP1/2/3, R:R, Size) */}
        <div className={`bg-[#070a10] border rounded-lg p-3 space-y-2 ${decision.verdict === 'WAIT' ? 'border-amber-500/25' : 'border-[#1b2436]'}`}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400 font-medium flex items-center gap-1">
              <Target className="w-3.5 h-3.5 text-sky-400" />
              {decision.verdict === 'WAIT' ? 'Standby Watch Zone (Not Active)' : 'Active Entry Method'}
            </span>
            <span className="font-mono text-sky-300 font-semibold">
              {plan.entryMethod.replace(/_/g, ' ')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="bg-[#0b0f17] rounded p-2 border border-[#1b2436]">
              <div className="text-[10px] text-slate-500">
                {decision.verdict === 'WAIT' ? 'Standby Zone (Wait Retest)' : 'Active Entry Zone'}
              </div>
              <div className="font-mono font-semibold text-amber-300 mt-0.5">
                {plan.entryZone.low !== null && plan.entryZone.high !== null
                  ? `${formatAssetPrice(plan.entryZone.low, decision.symbol)} – ${formatAssetPrice(
                      plan.entryZone.high,
                      decision.symbol
                    )}`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                Worst edge: {formatAssetPrice(plan.entryZone.worstEdge, decision.symbol)}
              </div>
            </div>

            <div className="bg-[#0b0f17] rounded p-2 border border-rose-500/25">
              <div className="text-[10px] text-rose-400">Stop Loss (Hard)</div>
              <div className="font-mono font-bold text-rose-300 mt-0.5">
                {formatAssetPrice(plan.stopLoss, decision.symbol)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Width: {plan.stopDistanceAtr !== null ? `${plan.stopDistanceAtr} ATR` : '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <div className="bg-[#0b0f17] rounded p-1.5 border border-emerald-500/20">
              <div className="text-[10px] text-emerald-400">TP1 (40%)</div>
              <div className="font-mono font-semibold text-emerald-300">
                {formatAssetPrice(plan.tp1, decision.symbol)}
              </div>
              <div className="text-[10px] text-slate-400 font-mono">
                {plan.rrTp1 !== null ? `${plan.rrTp1}R` : '—'}
              </div>
            </div>
            <div className="bg-[#0b0f17] rounded p-1.5 border border-emerald-500/20">
              <div className="text-[10px] text-emerald-400">TP2 (30%)</div>
              <div className="font-mono font-semibold text-emerald-300">
                {formatAssetPrice(plan.tp2, decision.symbol)}
              </div>
              <div className="text-[10px] text-slate-400 font-mono">
                {plan.rrTp2 !== null ? `${plan.rrTp2}R` : '—'}
              </div>
            </div>
            <div className="bg-[#0b0f17] rounded p-1.5 border border-emerald-500/20">
              <div className="text-[10px] text-emerald-400">TP3 (30%)</div>
              <div className="font-mono font-semibold text-emerald-300">
                {formatAssetPrice(plan.tp3, decision.symbol)}
              </div>
              <div className="text-[10px] text-slate-400 font-mono">
                {plan.rrTp3 !== null ? `${plan.rrTp3}R` : '—'}
              </div>
            </div>
          </div>

          {/* Recommended Sizing Summary */}
          <div className="flex items-center justify-between pt-2 border-t border-[#1b2436] text-[11px]">
            <span className="text-slate-400">Recommended Size</span>
            <span className="font-mono text-slate-200 font-semibold">
              {sizing && sizing.valid
                ? `${sizing.positionUnits} ${spec.unitLabel.split(' ')[0]} (Risk $${sizing.slLossUsd})`
                : 'Configure Risk tab'}
            </span>
          </div>
        </div>

        {/* Four Evidence Lanes */}
        <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3 space-y-2">
          <div className="text-[11px] font-semibold text-slate-300 uppercase tracking-wide flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400" /> Four-Lane Evidence Synthesis
          </div>
          <div className="space-y-1.5">
            {decision.lanes.map((lane) => {
              const badgeColor =
                lane.bias === 'BULLISH'
                  ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                  : lane.bias === 'BEARISH'
                    ? 'text-rose-300 bg-rose-500/15 border-rose-500/30'
                    : 'text-slate-300 bg-slate-800/60 border-slate-700';
              return (
                <div
                  key={lane.lane}
                  className="bg-[#0b0f17] border border-[#1b2436] rounded px-2.5 py-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-200">{lane.lane}</span>
                      <span className="text-[10px] font-mono text-slate-500">
                        wt {(lane.weightApplied * 100).toFixed(0)}% • {lane.dataStatus}
                      </span>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeColor}`}>
                      {lane.bias} {lane.evidenceStrength > 0 ? `(${lane.evidenceStrength})` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    {lane.explanation}
                  </p>
                  {lane.vetoActive && (
                    <div className="mt-1 text-[10px] text-rose-400 font-semibold">
                      VETO ACTIVE: {lane.vetoReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Key Drivers & Missing Conditions / Invalidation */}
        <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3 space-y-2">
          {plan.keyDrivers.length > 0 && (
            <div>
              <div className="text-[10px] uppercase text-emerald-400 font-semibold mb-1">
                Top Structural & Evidence Drivers
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300">
                {plan.keyDrivers.slice(0, 3).map((d, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{d}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {decision.verdict === 'WAIT' && plan.missingConditions.length > 0 && (
            <div className="pt-1 border-t border-[#1b2436]">
              <div className="text-[10px] uppercase text-amber-400 font-semibold mb-1 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Missing Confirmations to Trigger Entry
              </div>
              <ul className="space-y-1 text-[11px] text-amber-200/90">
                {plan.missingConditions.map((m, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-1.5 border-t border-[#1b2436]">
            <div className="text-[10px] uppercase text-rose-400 font-semibold">
              Exact Structural Invalidation
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">{plan.invalidationCondition}</div>
          </div>

          <div className="pt-2 border-t border-[#1b2436] space-y-2">
            <div className="text-[10px] uppercase text-sky-400 font-bold flex items-center justify-between">
              <span className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />
                Proper Trade Logic (Long / Short Kyun Diya?)
              </span>
              {plan.logicBreakdown && (
                <span className="text-[9px] text-slate-400 font-mono">{plan.logicBreakdown.headline}</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1">
                <span className="text-slate-500">Location: </span>
                <span className={plan.locationValid ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                  {plan.locationType.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1">
                <span className="text-slate-500">1D Context: </span>
                <span className="text-slate-200 font-semibold">{decision.smcReport.dailyContext}</span>
              </div>
              <div className="bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1">
                <span className="text-slate-500">4H Bias: </span>
                <span className="text-slate-200 font-semibold">{decision.smcReport.bias4H}</span>
              </div>
              <div className="bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1">
                <span className="text-slate-500">1H / Trigger: </span>
                <span className={decision.verdict !== 'WAIT' ? 'text-emerald-300 font-semibold' : decision.armedState && decision.armedState !== 'WAIT' ? 'text-cyan-300 font-semibold' : 'text-amber-300'}>
                  {decision.smcReport.setup1H} • {decision.verdict !== 'WAIT' ? 'CONFIRMED' : decision.armedState && decision.armedState !== 'WAIT' ? `${decision.armedState} (PENDING)` : 'WAITING'}
                </span>
              </div>
            </div>

            {plan.logicBreakdown ? (
              <div className="space-y-1.5 text-[11px] leading-relaxed bg-[#0b0f17] border border-[#1b2436] rounded p-2.5 text-slate-300">
                <div>
                  <span className="font-bold text-sky-300">1. Decision Reason: </span>
                  {plan.logicBreakdown.directionLogicHinglish}
                </div>
                {plan.logicBreakdown.technicalSummaryHinglish && (
                  <div>
                    <span className="font-bold text-indigo-300">2. Technical & Chart Structure: </span>
                    {plan.logicBreakdown.technicalSummaryHinglish}
                  </div>
                )}
                <div>
                  <span className="font-bold text-emerald-300">3. Entry Location & Trigger Proof: </span>
                  {plan.logicBreakdown.locationReason} • {plan.logicBreakdown.triggerProof}
                </div>
                <div>
                  <span className="font-bold text-cyan-300">4. SL & Targets Logic: </span>
                  {plan.logicBreakdown.slTargetReason}
                </div>
                {plan.logicBreakdown.fundamentalReason && (
                  <div>
                    <span className="font-bold text-teal-300">5. Fundamentals: </span>
                    {plan.logicBreakdown.fundamentalReason}
                  </div>
                )}
                <div>
                  <span className="font-bold text-amber-300">6. Micro Flow (L2 / CVD / OI): </span>
                  {plan.logicBreakdown.microReason ?? plan.logicBreakdown.orderFlowReason}
                </div>
                <div>
                  <span className="font-bold text-fuchsia-300">7. Macro & Intermarket: </span>
                  {plan.logicBreakdown.macroReason ?? plan.logicBreakdown.intermarketReason}
                </div>
                {plan.logicBreakdown.newsReason && (
                  <div>
                    <span className="font-bold text-orange-300">8. Live News Wire: </span>
                    {plan.logicBreakdown.newsReason}
                  </div>
                )}
                {plan.logicBreakdown.globalWorldReason && (
                  <div>
                    <span className="font-bold text-blue-300">9. Global World Context: </span>
                    {plan.logicBreakdown.globalWorldReason}
                  </div>
                )}
                <div>
                  <span className="font-bold text-purple-300">10. Opposite Side Rejected: </span>
                  {plan.logicBreakdown.whyOtherSideRejected}
                </div>
                <div className="pt-1 border-t border-[#1b2436] text-[10px] text-slate-400">
                  <span className="font-bold text-rose-300">Anti-Flip Lock: </span>
                  {plan.logicBreakdown.antiFlipLockStatus}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-300 leading-relaxed bg-[#0b0f17] border border-[#1b2436] rounded p-2.5">
                {plan.detailedReasoning}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Sticky Action Footer */}
      <div className="p-3 border-t border-[#1b2436] bg-[#0e1420] flex items-center gap-2">
        <button
          type="button"
          onClick={onTradeNow}
          disabled={!sizing?.valid && decision.verdict === 'WAIT'}
          className={`flex-1 py-2 px-3 rounded font-semibold text-xs transition ${
            decision.verdict === 'LONG'
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
              : decision.verdict === 'SHORT'
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-sky-600/80 hover:bg-sky-500 text-white'
          }`}
        >
          TRADE NOW (PAPER)
        </button>
        <button
          type="button"
          onClick={onSetAlert}
          className="py-2 px-3 rounded font-semibold text-xs bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 flex items-center gap-1.5 transition"
        >
          <Bell className="w-3.5 h-3.5 text-amber-400" /> SET ALERT
        </button>
      </div>
    </div>
  );
};
