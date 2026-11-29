import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ExternalLink,
  Globe,
  History,
  Newspaper,
  Play,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AlertRule,
  BacktestReport,
  BacktestRequest,
  DailyRiskGuardState,
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  formatAssetPrice,
  MasterDecisionPacket,
  PaperTradeOrder,
  PositionSizingOutput,
  TrackedSignalRecord,
} from '../../services/deeepr2/types';

export interface RiskConfigFormState {
  accountBalanceUsd: number;
  riskPercent: number;
  maxAcceptableLossUsd: number;
  leverage: number;
  dailyLossLimitUsd: number;
  maxTradesPerDay: number;
}

interface Props {
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  livePrice: number | null;
  decision: MasterDecisionPacket | null;
  activeRecord: TrackedSignalRecord | null;
  ledger: TrackedSignalRecord[];
  alerts: AlertRule[];
  paperOrders: PaperTradeOrder[];
  riskConfig: RiskConfigFormState;
  onChangeRiskConfig: (next: RiskConfigFormState) => void;
  sizing: PositionSizingOutput | null;
  guard: DailyRiskGuardState;
  backtestReport: BacktestReport | null;
  backtestRunning: boolean;
  onRunBacktest: (req: BacktestRequest) => void;
  onManualCloseSignal: () => void;
  onDeleteAlert: (id: string) => void;
  onClosePaperOrder: (id: string) => void;
}

type BottomTabKey = 'MONITOR' | 'SMC_FLOW' | 'GLOBAL_NEWS' | 'RISK' | 'LEDGER' | 'BACKTEST';

export const Deeepr2BottomPanels: React.FC<Props> = ({
  symbol,
  timeframe,
  livePrice,
  decision,
  activeRecord,
  ledger,
  alerts,
  paperOrders,
  riskConfig,
  onChangeRiskConfig,
  sizing,
  guard,
  backtestReport,
  backtestRunning,
  onRunBacktest,
  onManualCloseSignal,
  onDeleteAlert,
  onClosePaperOrder,
}) => {
  const [tab, setTab] = useState<BottomTabKey>('MONITOR');
  const [btFeesBps, setBtFeesBps] = useState(5);
  const [btSlipBps, setBtSlipBps] = useState(2);
  const [btFundingBps, setBtFundingBps] = useState(1);

  const spec = DEEEPR_ASSET_SPECS[symbol];
  const smc = decision?.smcReport;
  const flow = decision?.orderFlow;

  const execAnalysis = smc ? (smc.byTimeframe[timeframe] ?? smc.byTimeframe['1H']) : undefined;
  const allZones = smc
    ? [
        ...(smc.byTimeframe[timeframe]?.zones ?? []),
        ...(smc.byTimeframe['1H']?.zones ?? []),
        ...(smc.byTimeframe['4H']?.zones ?? []),
        ...(smc.byTimeframe['1D']?.zones ?? []),
      ].slice(0, 18)
    : [];

  const allPools = execAnalysis?.liquidityPools.slice(0, 12) ?? [];

  const closedCount = ledger.length;
  const winsCount = ledger.filter((r) => (r.realizedR ?? 0) > 0).length;
  const netLedgerR = ledger.reduce((s, r) => s + (r.realizedR ?? 0), 0);

  return (
    <div className="bg-[#0b0f17] border border-[#1b2436] rounded-lg overflow-hidden text-xs">
      {/* Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#1b2436] bg-[#0e1420]">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'MONITOR' as const, label: 'Active Monitor & Paper', icon: Activity },
            { id: 'SMC_FLOW' as const, label: 'MTF / SMC / Order Flow', icon: BarChart3 },
            { id: 'GLOBAL_NEWS' as const, label: '360° Global, Fundamentals & News', icon: Globe },
            { id: 'RISK' as const, label: 'Capital Protection & Risk', icon: ShieldAlert },
            { id: 'LEDGER' as const, label: `Immutable Ledger (${closedCount})`, icon: History },
            { id: 'BACKTEST' as const, label: 'Walk-Forward Backtest', icon: BookOpen },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="text-[11px] font-mono text-slate-400">
          {activeRecord ? (
            <span className="text-emerald-400">
              ACTIVE LOCKED: {activeRecord.symbol} {activeRecord.direction} [{activeRecord.state}]
            </span>
          ) : (
            <span>NO LOCKED POSITION ({symbol} {timeframe})</span>
          )}
        </div>
      </div>

      {/* Tab Contents */}
      <div className="p-4">
        {tab === 'MONITOR' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Active Lifecycle State Machine */}
            <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-200">
                  Live Signal Lifecycle ({symbol} {timeframe})
                </h3>
                {activeRecord && (
                  <button
                    type="button"
                    onClick={onManualCloseSignal}
                    className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[11px] flex items-center gap-1 hover:bg-rose-500/25"
                  >
                    <XCircle className="w-3 h-3" /> Close / Invalidate Thesis
                  </button>
                )}
              </div>

              {activeRecord ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                      <div className="text-slate-500 text-[10px]">State</div>
                      <div className="font-bold text-sky-300">{activeRecord.state}</div>
                    </div>
                    <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                      <div className="text-slate-500 text-[10px]">Planned / Fill</div>
                      <div className="font-mono text-slate-200">
                        {formatAssetPrice(activeRecord.filledEntry ?? activeRecord.plannedEntry, symbol)}
                      </div>
                    </div>
                    <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                      <div className="text-slate-500 text-[10px]">MFE / MAE</div>
                      <div className="font-mono text-slate-200">
                        <span className="text-emerald-400">+{activeRecord.mfeR}R</span> /{' '}
                        <span className="text-rose-400">-{activeRecord.maeR}R</span>
                      </div>
                    </div>
                    <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                      <div className="text-slate-500 text-[10px]">Active SL</div>
                      <div className="font-mono text-rose-300">
                        {formatAssetPrice(activeRecord.stopLoss, symbol)}
                        {activeRecord.movedToBreakeven ? ' (BE)' : ''}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] uppercase text-slate-400 font-semibold mb-1.5">
                      Immutable Revision Log
                    </div>
                    <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                      {activeRecord.revisions.map((rev, i) => (
                        <div
                          key={i}
                          className="text-[11px] bg-[#0b0f17] border border-[#1b2436] rounded px-2.5 py-1.5 flex items-start justify-between gap-2"
                        >
                          <div>
                            <span className="font-mono font-semibold text-sky-300">
                              {rev.fromState} → {rev.toState}
                            </span>
                            <div className="text-slate-400">{rev.reason}</div>
                          </div>
                          <div className="text-right font-mono text-[10px] text-slate-500 shrink-0">
                            <div>${formatAssetPrice(rev.priceAtEvent, symbol)}</div>
                            <div>{new Date(rev.timestampMs).toLocaleTimeString()}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-slate-400 text-[11px] py-6 text-center border border-dashed border-[#1b2436] rounded">
                  No active CONFIRMED/ACTIVE thesis locked for {symbol} {timeframe}. Engine is monitoring closed candles cleanly without intra-bar repainting.
                </div>
              )}

              {/* Alerts Section */}
              <div className="pt-2 border-t border-[#1b2436]">
                <div className="text-[10px] uppercase text-slate-400 font-semibold mb-1.5">
                  Active & Triggered Alerts ({alerts.length})
                </div>
                {alerts.length === 0 ? (
                  <div className="text-[11px] text-slate-500">No alerts configured. Use SET ALERT on right panel.</div>
                ) : (
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {alerts.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1 text-[11px]"
                      >
                        <div>
                          <span className="font-mono font-semibold text-slate-200">{a.symbol}</span>{' '}
                          <span className="text-slate-400">
                            {a.conditionType} {a.targetPrice !== null ? `@ ${formatAssetPrice(a.targetPrice, a.symbol)}` : ''}
                          </span>
                          <span
                            className={`ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              a.active ? 'bg-sky-500/20 text-sky-300' : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {a.active ? 'ARMED' : 'TRIGGERED'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteAlert(a.id)}
                          className="text-slate-500 hover:text-rose-400 p-1"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Separate Paper Trading Orders Table */}
            <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-200">
                  Paper Trading Execution Desk (Simulated Only)
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  NO LIVE EXCHANGE KEYS
                </span>
              </div>

              {paperOrders.length === 0 ? (
                <div className="text-slate-400 text-[11px] py-8 text-center border border-dashed border-[#1b2436] rounded">
                  No paper positions placed yet. Click <b>TRADE NOW (PAPER)</b> after reviewing stop-loss and position size.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[#1b2436] text-slate-500">
                        <th className="py-1.5 pr-2">Asset</th>
                        <th className="py-1.5 pr-2">Dir</th>
                        <th className="py-1.5 pr-2">Entry</th>
                        <th className="py-1.5 pr-2">Units</th>
                        <th className="py-1.5 pr-2">SL / TP2</th>
                        <th className="py-1.5">Status / PnL</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paperOrders.map((o) => {
                        const mark = o.symbol === symbol && livePrice ? livePrice : o.entryPrice;
                        const floatingUsd =
                          o.status === 'OPEN'
                            ? Number(
                                (
                                  (o.direction === 'LONG' ? mark - o.entryPrice : o.entryPrice - mark) *
                                  o.units
                                ).toFixed(2)
                              )
                            : o.realizedPnlUsd ?? 0;
                        return (
                          <tr key={o.id} className="border-b border-[#1b2436]/60">
                            <td className="py-1.5 pr-2 font-mono font-semibold text-slate-200">
                              {DEEEPR_ASSET_SPECS[o.symbol].shortLabel}
                            </td>
                            <td
                              className={`py-1.5 pr-2 font-bold ${
                                o.direction === 'LONG' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {o.direction}
                            </td>
                            <td className="py-1.5 pr-2 font-mono text-slate-300">
                              {formatAssetPrice(o.entryPrice, o.symbol)}
                            </td>
                            <td className="py-1.5 pr-2 font-mono text-slate-300">{o.units}</td>
                            <td className="py-1.5 pr-2 font-mono text-slate-400">
                              {formatAssetPrice(o.stopLoss, o.symbol)} / {formatAssetPrice(o.tp2, o.symbol)}
                            </td>
                            <td className="py-1.5 flex items-center justify-between gap-1">
                              <span
                                className={`font-mono font-semibold ${
                                  floatingUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {floatingUsd >= 0 ? '+' : ''}${floatingUsd}
                              </span>
                              {o.status === 'OPEN' && (
                                <button
                                  type="button"
                                  onClick={() => onClosePaperOrder(o.id)}
                                  className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] text-slate-200 hover:bg-slate-700"
                                >
                                  Close
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'SMC_FLOW' && decision && smc && flow && (
          <div className="space-y-4">
            {/* MTF Alignment Matrix */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              {(['1D', '4H', '1H', '15M'] as DeeeprTimeframe[]).map((tf) => {
                const a = smc.byTimeframe[tf];
                const trendColor =
                  a?.trend === 'BULLISH'
                    ? 'text-emerald-400'
                    : a?.trend === 'BEARISH'
                      ? 'text-rose-400'
                      : 'text-amber-300';
                const lastEv = a?.events[a.events.length - 1];
                return (
                  <div
                    key={tf}
                    className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-200">{tf} STRUCTURE</span>
                      <span className={`font-bold text-[11px] ${trendColor}`}>
                        {a?.trend ?? 'UNAVAILABLE'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Last Event:{' '}
                      <b className="text-slate-200">
                        {lastEv ? `${lastEv.type} (${lastEv.direction})` : 'None'}
                      </b>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      PD Pos:{' '}
                      <b className="text-slate-200">
                        {a?.premiumDiscount
                          ? `${(a.premiumDiscount.positionRatioP * 100).toFixed(0)}% ${a.premiumDiscount.zoneLabel}`
                          : '—'}
                      </b>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      POC: {formatAssetPrice(a?.volumeProfile.poc, symbol)} | VWAP:{' '}
                      {formatAssetPrice(a?.volumeProfile.vwap, symbol)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Institutional Zone Map Table */}
              <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5">
                <h3 className="font-semibold text-slate-200 mb-2">
                  Institutional Zones (OB / Breaker / FVG / BPR / Rejection)
                </h3>
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[#1b2436] text-slate-500">
                        <th className="py-1.5 pr-2">Zone</th>
                        <th className="py-1.5 pr-2">TF</th>
                        <th className="py-1.5 pr-2">Lower – Upper</th>
                        <th className="py-1.5 pr-2">Strength</th>
                        <th className="py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allZones.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-slate-500">
                            No valid uninvalidated SMC zones detected.
                          </td>
                        </tr>
                      ) : (
                        allZones.map((z) => (
                          <tr key={z.id} className="border-b border-[#1b2436]/50">
                            <td className="py-1.5 pr-2">
                              <span
                                className={`font-semibold ${
                                  z.bias === 'BULLISH' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {z.label}
                              </span>
                            </td>
                            <td className="py-1.5 pr-2 font-mono text-slate-300">{z.tf}</td>
                            <td className="py-1.5 pr-2 font-mono text-slate-200">
                              {formatAssetPrice(z.lower, symbol)} – {formatAssetPrice(z.upper, symbol)}
                            </td>
                            <td className="py-1.5 pr-2 font-mono text-sky-300">
                              {z.strength}/100 {z.contested ? '(CONTESTED)' : ''}
                            </td>
                            <td className="py-1.5 text-slate-400">
                              {z.status} ({z.mitigationPct}%)
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Order Flow, Derivatives, Liquidations & Liquidity Pools */}
              <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-3">
                <h3 className="font-semibold text-slate-200">
                  Order Flow, Liquidity Pools & Derivatives Telemetry
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">L2 Book ({flow.orderBook.status})</div>
                    <div className="font-mono font-semibold text-slate-200">
                      {flow.orderBook.imbalanceRatio !== null
                        ? `Imbal ${(flow.orderBook.imbalanceRatio * 100).toFixed(1)}%`
                        : 'DATA UNAVAILABLE'}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">AggTrades CVD ({flow.cvd.status})</div>
                    <div className="font-mono font-semibold text-slate-200">
                      {flow.cvd.netDeltaUsd !== null
                        ? `${flow.cvd.netDeltaUsd >= 0 ? '+' : ''}$${(flow.cvd.netDeltaUsd / 1000).toFixed(1)}k`
                        : 'DATA UNAVAILABLE'}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Open Interest ({flow.derivatives.status})</div>
                    <div className="font-mono font-semibold text-slate-200">
                      {flow.derivatives.openInterestUsd !== null
                        ? `$${(flow.derivatives.openInterestUsd / 1e6).toFixed(1)}M (${flow.derivatives.oiChangePct24h ?? 0}%)`
                        : 'DATA UNAVAILABLE'}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Funding / L:S Ratio</div>
                    <div className="font-mono font-semibold text-slate-200">
                      {flow.derivatives.fundingRatePct !== null
                        ? `${flow.derivatives.fundingRatePct}% / ${flow.derivatives.longShortAccountRatio ?? '—'}`
                        : 'DATA UNAVAILABLE'}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436] col-span-2">
                    <div className="text-slate-500 text-[10px]">
                      Liquidation Clusters ({flow.liquidations.sourceLabel})
                    </div>
                    <div className="font-mono text-slate-300 text-[11px]">
                      {flow.liquidations.clusters.length > 0
                        ? `Short Liq Squeeze: ${flow.liquidations.shortSqueezeRisk} | Long Squeeze: ${flow.liquidations.longSqueezeRisk}`
                        : 'DATA UNAVAILABLE (No perp liquidation feed)'}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] uppercase text-slate-400 font-semibold mb-1">
                    Key Liquidity Pools ({timeframe})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-32 overflow-y-auto">
                    {allPools.map((p) => (
                      <div
                        key={p.id}
                        className="bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1 text-[10px] font-mono flex items-center justify-between"
                      >
                        <span className={p.side === 'BUY_SIDE' ? 'text-rose-300' : 'text-emerald-300'}>
                          {p.type}
                        </span>
                        <span className="text-slate-200">
                          {formatAssetPrice(p.price, symbol)} {p.swept ? '⚡' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'GLOBAL_NEWS' && decision && (
          <div className="space-y-4">
            {/* Global World Barometer */}
            <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-sky-400" />
                  Global World Markets & Cross-Asset Macro Regime
                </h3>
                {decision.globalWorld && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      decision.globalWorld.riskRegime === 'RISK_ON'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : decision.globalWorld.riskRegime === 'RISK_OFF'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    }`}
                  >
                    GLOBAL: {decision.globalWorld.riskRegime}
                  </span>
                )}
              </div>

              <p className="text-[11px] text-amber-200/90 bg-[#0b0f17] border border-[#1b2436] rounded p-2.5 leading-relaxed">
                {decision.globalWorld?.hinglishSummary ?? 'Global telemetry connecting...'}
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-[11px]">
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">ICE DXY (10D MA)</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.dxyPrice !== null && decision.globalWorld?.dxyPrice !== undefined
                      ? `${decision.globalWorld.dxyPrice.toFixed(2)} (${(decision.globalWorld.dxyChangePct ?? 0) >= 0 ? '+' : ''}${decision.globalWorld.dxyChangePct ?? 0}%)`
                      : '—'}
                  </div>
                </div>
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">USD/JPY Carry</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.usdJpy !== null && decision.globalWorld?.usdJpy !== undefined
                      ? `${decision.globalWorld.usdJpy} (${(decision.globalWorld.usdJpyChangePct ?? 0) >= 0 ? '+' : ''}${decision.globalWorld.usdJpyChangePct ?? 0}%)`
                      : '—'}
                  </div>
                </div>
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">EUR/USD & USD/INR</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.eurUsd ?? '—'} / ₹{decision.globalWorld?.usdInr ?? '—'}
                  </div>
                </div>
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">S&amp;P 500 / Treasury Rate</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.sp500Price !== null && decision.globalWorld?.sp500Price !== undefined
                      ? `${decision.globalWorld.sp500Price.toFixed(0)} (${(decision.globalWorld.sp500ChangePct ?? 0) >= 0 ? '+' : ''}${decision.globalWorld.sp500ChangePct ?? 0}%)`
                      : decision.globalWorld?.usTreasuryAvgRatePct !== null && decision.globalWorld?.usTreasuryAvgRatePct !== undefined
                        ? `US Rate ${decision.globalWorld.usTreasuryAvgRatePct}%`
                        : '—'}
                  </div>
                </div>
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">USDT.D / BTC.D</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.usdtDominancePct ?? '—'}% / {decision.globalWorld?.btcDominancePct ?? '—'}%
                  </div>
                </div>
                <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                  <div className="text-slate-500 text-[10px]">Gold/Silver &amp; F&amp;G</div>
                  <div className="font-mono font-semibold text-slate-200">
                    {decision.globalWorld?.goldSilverRatio ?? '—'}x • F&amp;G {decision.globalWorld?.fearGreedIndex ?? '—'}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Asset Fundamental Valuation Card */}
              <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-200">
                    {spec.shortLabel} Fundamental Intelligence
                  </h3>
                  {decision.fundamentals && (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-semibold">
                      {decision.fundamentals.fundamentalBias} • {decision.fundamentals.status}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300 bg-[#0b0f17] border border-[#1b2436] rounded p-2.5 leading-relaxed">
                  {decision.fundamentals?.hinglishSummary ?? 'No fundamental feed connected.'}
                </p>

                {decision.fundamentals && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                    {spec.category === 'CRYPTO' ? (
                      <>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">Market Cap (24h)</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.marketCapUsd
                              ? `$${(decision.fundamentals.marketCapUsd / 1e9).toFixed(1)}B (${(decision.fundamentals.marketCapChange24hPct ?? 0) >= 0 ? '+' : ''}${decision.fundamentals.marketCapChange24hPct ?? 0}%)`
                              : '—'}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">Vol / MCap Turnover</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.volumeToMcapPct !== null
                              ? `${decision.fundamentals.volumeToMcapPct}%`
                              : '—'}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">ATH Drawdown</div>
                          <div className="font-mono font-semibold text-rose-300">
                            {decision.fundamentals.pctFromAth !== null
                              ? `${decision.fundamentals.pctFromAth.toFixed(1)}%`
                              : '—'}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">Supply Issued / Beta</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.supplyIssuedPct !== null
                              ? `${decision.fundamentals.supplyIssuedPct}%`
                              : 'Uncapped'}{' '}
                            / {decision.fundamentals.betaValue ?? '—'}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">7D / 30D Change</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.change7dPct?.toFixed(1) ?? '—'}% /{' '}
                            {decision.fundamentals.change30dPct?.toFixed(1) ?? '—'}%
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">On-Chain / F&amp;G</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.btcMempoolFeeSatVb !== null
                              ? `${decision.fundamentals.btcMempoolFeeSatVb} sat/vB (${decision.fundamentals.btcDifficultyRetargetPct ?? '—'}%)`
                              : `F&G ${decision.globalWorld?.fearGreedIndex ?? '—'}/100`}
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">30D Range Low–High</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {formatAssetPrice(decision.fundamentals.low30d, symbol)} –{' '}
                            {formatAssetPrice(decision.fundamentals.high30d, symbol)}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">vs 30D High</div>
                          <div className="font-mono font-semibold text-amber-300">
                            {decision.fundamentals.pctFrom30dHigh !== null
                              ? `${decision.fundamentals.pctFrom30dHigh}%`
                              : '—'}
                          </div>
                        </div>
                        <div className="bg-[#0b0f17] p-2 rounded border border-[#1b2436]">
                          <div className="text-slate-500 text-[10px]">30D Realized Vol</div>
                          <div className="font-mono font-semibold text-slate-200">
                            {decision.fundamentals.realizedVol30dPct !== null
                              ? `${decision.fundamentals.realizedVol30dPct}% ann.`
                              : '—'}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Live Market News Wire */}
              <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Newspaper className="w-4 h-4 text-amber-400" />
                    Verified Live News Wire ({spec.shortLabel} &amp; Macro)
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {decision.newsDigest?.status ?? 'UNAVAILABLE'}
                  </span>
                </div>

                {decision.newsDigest && decision.newsDigest.headlines.length > 0 ? (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {decision.newsDigest.headlines.map((h, i) => {
                      const sCls =
                        h.sentimentHint === 'BULLISH'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                          : h.sentimentHint === 'BEARISH'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/35'
                            : 'bg-slate-800 text-slate-300 border-slate-700';
                      return (
                        <a
                          key={i}
                          href={h.url || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block bg-[#0b0f17] border border-[#1b2436] hover:border-sky-500/40 rounded p-2 transition"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[11px] text-slate-200 font-medium leading-snug">
                              {h.title}
                            </span>
                            <ExternalLink className="w-3 h-3 text-slate-500 shrink-0 mt-0.5" />
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px]">
                            <span className="text-slate-500">
                              {h.source} • {new Date(h.publishedAtMs).toLocaleTimeString()}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded border font-bold text-[9px] ${sCls}`}>
                              {h.sentimentHint}
                            </span>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 py-8 text-center border border-dashed border-[#1b2436] rounded">
                    {decision.newsDigest?.error ?? 'Live news wire unavailable — scheduled macro guard remains active.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'RISK' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-3">
              <h3 className="font-semibold text-slate-200">
                Capital Protection Parameters ({spec.shortLabel})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  { key: 'accountBalanceUsd', label: 'Account Balance ($)', step: 100 },
                  { key: 'riskPercent', label: 'Risk per Trade (%)', step: 0.25 },
                  { key: 'maxAcceptableLossUsd', label: 'Max Loss Cap ($)', step: 25 },
                  { key: 'leverage', label: 'Leverage (x)', step: 1 },
                  { key: 'dailyLossLimitUsd', label: 'Daily Loss Limit ($)', step: 50 },
                  { key: 'maxTradesPerDay', label: 'Max Trades / Day', step: 1 },
                ].map((field) => (
                  <label key={field.key} className="block">
                    <span className="text-[10px] text-slate-400 block mb-1">{field.label}</span>
                    <input
                      type="number"
                      step={field.step}
                      min={0}
                      value={riskConfig[field.key as keyof RiskConfigFormState]}
                      onChange={(e) =>
                        onChangeRiskConfig({
                          ...riskConfig,
                          [field.key]: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                  </label>
                ))}
              </div>

              <div className="bg-[#0b0f17] border border-[#1b2436] rounded p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span>
                  Today ({guard.dateKey}): <b>{guard.tradesToday}</b>/{riskConfig.maxTradesPerDay} trades
                </span>
                <span>
                  Consecutive Losses: <b className="text-amber-300">{guard.consecutiveLossesToday}</b>
                </span>
                <span
                  className={`font-semibold ${
                    guard.lossRecoveryLockActive ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {guard.lossRecoveryLockActive
                    ? 'ANTI-MARTINGALE SIZE CUT / LOCK ACTIVE'
                    : 'PROTECTION GUARD NORMAL'}
                </span>
              </div>
            </div>

            <div className="bg-[#070a10] border border-[#1b2436] rounded-lg p-3.5 space-y-2.5">
              <h3 className="font-semibold text-slate-200">Calculated Position Sizing Output</h3>
              {sizing && sizing.valid ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Position Units</div>
                    <div className="font-mono font-bold text-slate-100 text-sm">
                      {sizing.positionUnits} {spec.shortLabel}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Position Notional</div>
                    <div className="font-mono font-semibold text-slate-200">
                      ${sizing.positionNotionalUsd.toLocaleString()}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Required Margin</div>
                    <div className="font-mono font-semibold text-sky-300">
                      ${sizing.requiredMarginUsd.toLocaleString()}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-rose-500/30">
                    <div className="text-rose-400 text-[10px]">Max SL Loss</div>
                    <div className="font-mono font-bold text-rose-300">-${sizing.slLossUsd}</div>
                  </div>
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-emerald-500/30">
                    <div className="text-emerald-400 text-[10px]">TP1 / TP2 Target USD</div>
                    <div className="font-mono font-semibold text-emerald-300">
                      +${sizing.tp1ProfitUsd ?? 0} / +${sizing.tp2ProfitUsd ?? 0}
                    </div>
                  </div>
                  <div className="bg-[#0b0f17] p-2.5 rounded border border-emerald-500/30">
                    <div className="text-emerald-400 text-[10px]">TP3 Full Target USD</div>
                    <div className="font-mono font-bold text-emerald-300">
                      +${sizing.tp3ProfitUsd ?? 0}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-amber-300 text-[11px] bg-amber-500/10 border border-amber-500/30 rounded p-3">
                  {sizing?.reason ?? 'No active Entry / Stop-Loss pair on current analysis yet.'}
                </div>
              )}

              {sizing?.overLeverageWarning && (
                <div className="text-rose-300 text-[11px] bg-rose-500/10 border border-rose-500/30 rounded p-2">
                  WARNING: {sizing.overLeverageWarning}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'LEDGER' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#070a10] border border-[#1b2436] rounded p-3">
              <div className="flex flex-wrap items-center gap-4 text-[11px]">
                <span>
                  Closed Sample Size: <b className="font-mono text-slate-100">{closedCount}</b>{' '}
                  <span className="text-slate-500">(Calibrated threshold &ge; 30)</span>
                </span>
                <span>
                  Realized Win Rate:{' '}
                  <b className="font-mono text-sky-300">
                    {closedCount > 0 ? `${((winsCount / closedCount) * 100).toFixed(1)}%` : 'UNPROVEN (n=0)'}
                  </b>
                </span>
                <span>
                  Cumulative Net R:{' '}
                  <b className={`font-mono ${netLedgerR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {netLedgerR >= 0 ? '+' : ''}
                    {netLedgerR.toFixed(2)}R
                  </b>
                </span>
              </div>
              <span className="text-[10px] text-slate-500">
                Institutional Policy: Losing & invalidated setups are permanently preserved
              </span>
            </div>

            {ledger.length === 0 ? (
              <div className="text-center text-slate-400 py-8 border border-dashed border-[#1b2436] rounded">
                No completed signals archived yet. Historical trades appear automatically as tracked signals hit SL, TP3, or closed-candle invalidation.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto bg-[#070a10] border border-[#1b2436] rounded">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-[#1b2436] text-slate-500">
                      <th className="p-2">Asset / TF</th>
                      <th className="p-2">Dir</th>
                      <th className="p-2">Regime</th>
                      <th className="p-2">Entry → Exit</th>
                      <th className="p-2">Outcome</th>
                      <th className="p-2">Realized R</th>
                      <th className="p-2">MFE / MAE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((row) => (
                      <tr key={row.id} className="border-b border-[#1b2436]/60">
                        <td className="p-2 font-mono font-semibold text-slate-200">
                          {row.symbol} {row.timeframe}
                        </td>
                        <td
                          className={`p-2 font-bold ${
                            row.direction === 'LONG' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {row.direction}
                        </td>
                        <td className="p-2 text-slate-400">{row.regimeLabel}</td>
                        <td className="p-2 font-mono text-slate-300">
                          {formatAssetPrice(row.filledEntry ?? row.plannedEntry, row.symbol)} →{' '}
                          {formatAssetPrice(row.exitPrice, row.symbol)}
                        </td>
                        <td className="p-2 font-mono">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              row.state === 'SL_HIT'
                                ? 'bg-rose-500/20 text-rose-300'
                                : row.state === 'TP3_HIT'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {row.state}
                          </span>
                        </td>
                        <td
                          className={`p-2 font-mono font-bold ${
                            (row.realizedR ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {(row.realizedR ?? 0) >= 0 ? '+' : ''}
                          {row.realizedR ?? 0}R
                        </td>
                        <td className="p-2 font-mono text-slate-400">
                          +{row.mfeR}R / -{row.maeR}R
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'BACKTEST' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3 bg-[#070a10] border border-[#1b2436] rounded p-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-[11px]">
                  <span className="text-slate-400 block mb-0.5">Fee/Side (bps)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={btFeesBps}
                    onChange={(e) => setBtFeesBps(Number(e.target.value) || 0)}
                    className="w-20 bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="text-[11px]">
                  <span className="text-slate-400 block mb-0.5">Slippage/Side (bps)</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={btSlipBps}
                    onChange={(e) => setBtSlipBps(Number(e.target.value) || 0)}
                    className="w-20 bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>
                <label className="text-[11px]">
                  <span className="text-slate-400 block mb-0.5">Funding/8h (bps)</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={btFundingBps}
                    onChange={(e) => setBtFundingBps(Number(e.target.value) || 0)}
                    className="w-20 bg-[#0b0f17] border border-[#1b2436] rounded px-2 py-1 font-mono text-slate-100"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={backtestRunning}
                onClick={() =>
                  onRunBacktest({
                    symbol,
                    timeframe,
                    feeBpsPerSide: btFeesBps,
                    slippageBpsPerSide: btSlipBps,
                    fundingBpsPer8h: btFundingBps,
                    initialCapitalUsd: riskConfig.accountBalanceUsd || 10000,
                    riskPerTradePct: riskConfig.riskPercent || 1,
                  })
                }
                className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {backtestRunning ? 'REPLAYING CLOSED BARS...' : `RUN WALK-FORWARD BACKTEST (${symbol} ${timeframe})`}
              </button>
            </div>

            {backtestReport ? (
              <div className="space-y-3">
                <div className="bg-[#070a10] border border-sky-500/30 rounded p-2.5 text-[11px] text-sky-200">
                  <b>{backtestReport.source}</b> • {backtestReport.barsTested} bars replayed (zero lookahead bias, SL-first intrabar tie-break) —{' '}
                  {backtestReport.statusMessage}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-[11px]">
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Sample Trades</div>
                    <div className="font-mono font-bold text-slate-100">{backtestReport.overall.sampleSize}</div>
                  </div>
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Win Rate / Wilson LB</div>
                    <div className="font-mono font-bold text-sky-300">
                      {backtestReport.overall.winRatePct ?? '—'}% / {backtestReport.overall.wilsonLowerBoundPct ?? '—'}%
                    </div>
                  </div>
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Profit Factor / Avg R</div>
                    <div className="font-mono font-bold text-emerald-300">
                      {backtestReport.overall.profitFactor ?? '—'} / {backtestReport.overall.avgR ?? '—'}R
                    </div>
                  </div>
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Max Drawdown</div>
                    <div className="font-mono font-bold text-rose-300">
                      -{backtestReport.overall.maxDrawdownPct}%
                    </div>
                  </div>
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">In-Sample (60%)</div>
                    <div className="font-mono text-slate-200">
                      n={backtestReport.inSample.sampleSize}, {backtestReport.inSample.winRatePct ?? '—'}%
                    </div>
                  </div>
                  <div className="bg-[#070a10] p-2.5 rounded border border-[#1b2436]">
                    <div className="text-slate-500 text-[10px]">Out-of-Sample (40%)</div>
                    <div className="font-mono text-slate-200">
                      n={backtestReport.outOfSample.sampleSize}, {backtestReport.outOfSample.winRatePct ?? '—'}%
                    </div>
                  </div>
                </div>

                {backtestReport.trades.length > 0 && (
                  <div className="overflow-x-auto max-h-56 overflow-y-auto bg-[#070a10] border border-[#1b2436] rounded">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-[#1b2436] text-slate-500">
                          <th className="p-2">#</th>
                          <th className="p-2">Split</th>
                          <th className="p-2">Dir</th>
                          <th className="p-2">Entry → Exit</th>
                          <th className="p-2">Outcome</th>
                          <th className="p-2">Net R</th>
                          <th className="p-2">Net PnL</th>
                        </tr>
                      </thead>
                      <tbody>
                        {backtestReport.trades.map((t) => (
                          <tr key={t.id} className="border-b border-[#1b2436]/50">
                            <td className="p-2 font-mono text-slate-400">{t.id}</td>
                            <td className="p-2 text-[10px] text-slate-400">{t.split}</td>
                            <td
                              className={`p-2 font-bold ${
                                t.direction === 'LONG' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.direction}
                            </td>
                            <td className="p-2 font-mono text-slate-300">
                              {formatAssetPrice(t.entryPrice, symbol)} → {formatAssetPrice(t.exitPrice, symbol)}
                            </td>
                            <td className="p-2 font-mono text-slate-300">{t.outcome}</td>
                            <td
                              className={`p-2 font-mono font-bold ${
                                t.netR >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.netR >= 0 ? '+' : ''}
                              {t.netR}R
                            </td>
                            <td
                              className={`p-2 font-mono ${
                                t.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center text-slate-400 py-8 border border-dashed border-[#1b2436] rounded">
                Click <b>RUN WALK-FORWARD BACKTEST</b> to simulate bar-by-bar historical replay across real loaded candles with zero lookahead leakage.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
