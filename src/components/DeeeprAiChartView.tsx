import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Compass,
  Play,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  evaluateFourLaneDecision,
  fetchLiveNewsDigest,
} from '../services/deeepr2/fourLaneDecisionEngine';
import {
  fetchMultiTimeframeBundle,
  getTimeframeSeconds,
  subscribeLiveMarketStream,
} from '../services/deeepr2/marketDataService';
import { analyzeOrderFlow } from '../services/deeepr2/orderFlowEngine';
import {
  calculatePositionSizing,
  evaluateDailyRiskGuard,
} from '../services/deeepr2/positionRiskCalculator';
import {
  addAlertRule,
  closePaperTradeOrder,
  deleteAlertRule,
  evaluateAlertTriggers,
  getAlertRules,
  getImmutableLedger,
  getLedgerStatsForSymbol,
  getPaperTradeOrders,
  manuallyCloseActiveSignal,
  placePaperTradeOrder,
  reconcileDecisionWithLifecycle,
} from '../services/deeepr2/signalLifecycleStore';
import { analyzeMultiTimeframeSmc } from '../services/deeepr2/smcStructureEngine';
import { runWalkForwardBacktest } from '../services/deeepr2/backtestEngine';
import {
  AlertRule,
  BacktestReport,
  BacktestRequest,
  DEEEPR_ASSET_ORDER,
  DEEEPR_ASSET_SPECS,
  DEEEPR_TIMEFRAMES,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  FeedHealthStatus,
  formatAssetPrice,
  LiveQuoteSnapshot,
  MasterDecisionPacket,
  MultiTimeframeBundle,
  OhlcCandle,
  PaperTradeOrder,
  RawDerivativesSnapshot,
  RawOrderBookSnapshot,
  TrackedSignalRecord,
} from '../services/deeepr2/types';
import {
  Deeepr2BottomPanels,
  RiskConfigFormState,
} from './deeepr2/Deeepr2BottomPanels';
import { Deeepr2ChartWorkspace } from './deeepr2/Deeepr2ChartWorkspace';
import {
  BestSetupsModal,
  SetAlertModal,
  TradeConfirmModal,
} from './deeepr2/Deeepr2Modals';
import { Deeepr2RightPanel } from './deeepr2/Deeepr2RightPanel';

export const DeeeprAiChartView: React.FC = () => {
  const [symbol, setSymbol] = useState<DeeeprAssetSymbol>('BTCUSDT');
  const [timeframe, setTimeframe] = useState<DeeeprTimeframe>('1H');

  const [bundle, setBundle] = useState<MultiTimeframeBundle | null>(null);
  const [candles, setCandles] = useState<OhlcCandle[]>([]);
  const [quote, setQuote] = useState<LiveQuoteSnapshot | null>(null);
  const [decision, setDecision] = useState<MasterDecisionPacket | null>(null);
  const [activeRecord, setActiveRecord] = useState<TrackedSignalRecord | null>(null);
  const [ledger, setLedger] = useState<TrackedSignalRecord[]>(() => getImmutableLedger());
  const [alerts, setAlerts] = useState<AlertRule[]>(() => getAlertRules());
  const [paperOrders, setPaperOrders] = useState<PaperTradeOrder[]>(() => getPaperTradeOrders());
  const [triggeredBanner, setTriggeredBanner] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [clearChartMode, setClearChartMode] = useState(false);

  const [riskConfig, setRiskConfig] = useState<RiskConfigFormState>({
    accountBalanceUsd: 10000,
    riskPercent: 1,
    maxAcceptableLossUsd: 150,
    leverage: DEEEPR_ASSET_SPECS['BTCUSDT'].defaultLeverage,
    dailyLossLimitUsd: 350,
    maxTradesPerDay: 4,
  });

  const [bestSetupsOpen, setBestSetupsOpen] = useState(false);
  const [bestSetupsScanning, setBestSetupsScanning] = useState(false);
  const [bestSetupsResults, setBestSetupsResults] = useState<MasterDecisionPacket[]>([]);

  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [alertModalOpen, setAlertModalOpen] = useState(false);

  const [backtestReport, setBacktestReport] = useState<BacktestReport | null>(null);
  const [backtestRunning, setBacktestRunning] = useState(false);

  const prevBookRef = useRef<RawOrderBookSnapshot | null>(null);
  const forceOrdersRef = useRef<RawDerivativesSnapshot['forceOrders']>([]);
  const activeSessionRef = useRef(0);

  const runAnalysis = useCallback(
    async (
      targetSym: DeeeprAssetSymbol,
      targetTf: DeeeprTimeframe,
      forceRefresh: boolean = false
    ) => {
      const reqId = ++activeSessionRef.current;
      setLoading(true);

      try {
        const [mtfBundle, newsDigest] = await Promise.all([
          fetchMultiTimeframeBundle(
            targetSym,
            targetTf,
            forceRefresh,
            prevBookRef.current,
            forceOrdersRef.current
          ),
          fetchLiveNewsDigest(targetSym, forceRefresh),
        ]);

        if (reqId !== activeSessionRef.current) return;

        prevBookRef.current = mtfBundle.orderBook;
        const tfBucket = mtfBundle.candlesByTf[targetTf];
        const barList = tfBucket?.candles ?? [];

        const smc = analyzeMultiTimeframeSmc(mtfBundle);
        const flow = analyzeOrderFlow(mtfBundle, smc);
        const histStats = getLedgerStatsForSymbol(targetSym);
        const rawDecision = evaluateFourLaneDecision(
          mtfBundle,
          smc,
          flow,
          newsDigest,
          { sampleSize: histStats.sampleSize, wins: histStats.wins }
        );

        const latestClosed =
          tfBucket?.closedCandles[tfBucket.closedCandles.length - 1] ?? null;
        const reconciled = reconcileDecisionWithLifecycle(rawDecision, latestClosed);

        const alertCheck = evaluateAlertTriggers(
          targetSym,
          mtfBundle.quote.price,
          reconciled.effectiveDecision
        );

        setBundle(mtfBundle);
        setCandles(barList);
        setQuote(mtfBundle.quote);
        setDecision(reconciled.effectiveDecision);
        setActiveRecord(reconciled.activeRecord);
        setLedger(reconciled.ledger);
        setAlerts(alertCheck.alerts);

        if (alertCheck.newlyTriggered.length > 0) {
          setTriggeredBanner(
            `ALERT TRIGGERED (${targetSym}): ${alertCheck.newlyTriggered[0].note} @ $${formatAssetPrice(
              mtfBundle.quote.price,
              targetSym
            )}`
          );
        }
      } finally {
        if (reqId === activeSessionRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  const selectAsset = useCallback((nextSym: DeeeprAssetSymbol) => {
    setSymbol(nextSym);
    setBacktestReport(null);
    setRiskConfig((prev) => ({
      ...prev,
      leverage: DEEEPR_ASSET_SPECS[nextSym].defaultLeverage,
    }));
  }, []);

  // Trigger clean analysis on symbol / timeframe changes
  useEffect(() => {
    forceOrdersRef.current = [];
    prevBookRef.current = null;
    const timer = setTimeout(() => {
      void runAnalysis(symbol, timeframe, false);
    }, 0);
    return () => clearTimeout(timer);
  }, [symbol, timeframe, runAnalysis]);

  // Real-time WebSocket stream (price, bid/ask, current candle bar, forceOrders).
  // Re-evaluates structural decision ONLY when a bar boundary closes (non-repainting!).
  useEffect(() => {
    const tfSec = getTimeframeSeconds(timeframe);
    let lastObservedBarTime = 0;

    const unsubscribe = subscribeLiveMarketStream(symbol, timeframe, (upd) => {
      setWsConnected(upd.connected);

      if (upd.forceOrder) {
        forceOrdersRef.current = [upd.forceOrder, ...forceOrdersRef.current].slice(0, 30);
      }

      if (upd.price !== undefined) {
        setQuote((prev) =>
          prev
            ? {
              ...prev,
              price: upd.price ?? prev.price,
              bid: upd.bid ?? prev.bid,
              ask: upd.ask ?? prev.ask,
              change24hPct: upd.change24hPct ?? prev.change24hPct,
              high24h: upd.high24h ?? prev.high24h,
              low24h: upd.low24h ?? prev.low24h,
              volume24hUsd: upd.volume24hUsd ?? prev.volume24hUsd,
              meta: {
                ...prev.meta,
                status: upd.connected ? 'LIVE' : prev.meta.status,
                lastUpdatedMs: Date.now(),
              },
            }
            : prev
        );
      }

      if (upd.candleTick) {
        const tick = upd.candleTick;
        const tickBarTime = Math.floor(tick.time / tfSec) * tfSec;
        setCandles((prev) => {
          if (prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          if (last.time === tickBarTime) {
            const updated: OhlcCandle = {
              ...last,
              high: Math.max(last.high, tick.price),
              low: Math.min(last.low, tick.price),
              close: tick.price,
              volume: Math.max(last.volume, tick.volumeDelta),
            };
            return [...prev.slice(0, -1), updated];
          }
          if (tickBarTime > last.time) {
            const closedPrev: OhlcCandle = { ...last, closed: true };
            const nextBar: OhlcCandle = {
              time: tickBarTime,
              open: tick.price,
              high: tick.price,
              low: tick.price,
              close: tick.price,
              volume: tick.volumeDelta,
              closed: false,
            };
            if (lastObservedBarTime !== closedPrev.time) {
              lastObservedBarTime = closedPrev.time;
              // Re-run analysis safely on confirmed candle close
              setTimeout(() => runAnalysis(symbol, timeframe, true), 500);
            }
            return [...prev.slice(0, -1), closedPrev, nextBar];
          }
          return prev;
        });
      }
    });

    return () => {
      unsubscribe();
      setWsConnected(false);
    };
  }, [symbol, timeframe, runAnalysis]);

  // Periodic closed-bar heartbeat so WAIT/ARMED transitions automatically on slow connections or 1H/4H bar boundaries
  useEffect(() => {
    const timer = setInterval(() => {
      if (!loading) {
        void runAnalysis(symbol, timeframe, false);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [symbol, timeframe, loading, runAnalysis]);

  const dailyGuard = useMemo(
    () =>
      evaluateDailyRiskGuard(
        riskConfig.accountBalanceUsd,
        riskConfig.dailyLossLimitUsd,
        riskConfig.maxTradesPerDay,
        ledger
      ),
    [
      riskConfig.accountBalanceUsd,
      riskConfig.dailyLossLimitUsd,
      riskConfig.maxTradesPerDay,
      ledger,
    ]
  );

  const sizing = useMemo(() => {
    if (!decision || decision.plan.stopLoss === null) return null;
    const entryRef =
      decision.verdict === 'WAIT'
        ? decision.plan.entryZone.optimal ??
          decision.plan.entryZone.worstEdge ??
          decision.assetPrice
        : decision.plan.entryZone.worstEdge ??
          decision.assetPrice ??
          decision.plan.entryZone.optimal;
    if (entryRef === null) return null;
    return calculatePositionSizing(
      {
        symbol,
        accountBalanceUsd: riskConfig.accountBalanceUsd,
        riskPercent: riskConfig.riskPercent,
        maxAcceptableLossUsd: riskConfig.maxAcceptableLossUsd,
        leverage: riskConfig.leverage,
        dailyLossLimitUsd: riskConfig.dailyLossLimitUsd,
        maxTradesPerDay: riskConfig.maxTradesPerDay,
        entryPrice: entryRef,
        stopLoss: decision.plan.stopLoss,
        tp1: decision.plan.tp1,
        tp2: decision.plan.tp2,
        tp3: decision.plan.tp3,
      },
      dailyGuard
    );
  }, [decision, symbol, riskConfig, dailyGuard]);

  const handleBestSetupsScan = async () => {
    setBestSetupsOpen(true);
    setBestSetupsScanning(true);
    try {
      const results = await Promise.all(
        DEEEPR_ASSET_ORDER.map(async (sym) => {
          const [b, n] = await Promise.all([
            fetchMultiTimeframeBundle(sym, timeframe, false),
            fetchLiveNewsDigest(sym, false),
          ]);
          const smc = analyzeMultiTimeframeSmc(b);
          const flow = analyzeOrderFlow(b, smc);
          const stats = getLedgerStatsForSymbol(sym);
          return evaluateFourLaneDecision(b, smc, flow, n, {
            sampleSize: stats.sampleSize,
            wins: stats.wins,
          });
        })
      );
      setBestSetupsResults(results);
    } finally {
      setBestSetupsScanning(false);
    }
  };

  const handleRunBacktest = (req: BacktestRequest) => {
    if (!bundle) return;
    setBacktestRunning(true);
    setTimeout(() => {
      const report = runWalkForwardBacktest(bundle, req);
      setBacktestReport(report);
      setBacktestRunning(false);
    }, 30);
  };

  const handleConfirmPaperOrder = (direction: 'LONG' | 'SHORT', entryPrice: number) => {
    if (!decision || !sizing || !sizing.valid || decision.plan.stopLoss === null) return;
    const updated = placePaperTradeOrder({
      symbol,
      direction,
      entryPrice,
      units: sizing.positionUnits,
      notionalUsd: sizing.positionNotionalUsd,
      leverage: riskConfig.leverage,
      stopLoss: decision.plan.stopLoss,
      tp1: decision.plan.tp1 ?? entryPrice,
      tp2: decision.plan.tp2 ?? entryPrice,
      tp3: decision.plan.tp3 ?? entryPrice,
      signalId: activeRecord?.id ?? decision.id,
    });
    setPaperOrders(updated);
  };

  const overallHealth: FeedHealthStatus =
    wsConnected && bundle?.dataHealthOverall === 'LIVE'
      ? 'LIVE'
      : bundle?.dataHealthOverall ?? (loading ? 'DELAYED' : 'DISCONNECTED');

  const healthColor =
    overallHealth === 'LIVE'
      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
      : overallHealth === 'DELAYED' || overallHealth === 'ESTIMATED'
        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
        : 'bg-rose-500/15 border-rose-500/40 text-rose-300';

  const macro = bundle?.macro;

  return (
    <div className="min-h-screen bg-[#05080f] text-slate-100 p-3 sm:p-4 space-y-3">
      {/* Top Terminal Bar: Branding + Feed Health + Primary Actions */}
      <div className="bg-[#0b0f17] border border-[#1b2436] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                DEEEPR AI <span className="text-sky-400">2.0</span>
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-300 font-semibold">
                INSTITUTIONAL PRECISION ENGINE
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              Location-First Multi-Timeframe SMC • Live Order Flow • 4-Lane Arbiter • Zero-Repaint Lifecycle
            </div>
          </div>

          <div className={`px-2.5 py-1 rounded border text-[11px] font-mono flex items-center gap-1.5 ${healthColor}`}>
            {overallHealth === 'DISCONNECTED' || overallHealth === 'UNAVAILABLE' ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Wifi className="w-3.5 h-3.5" />
            )}
            <span>{overallHealth}</span>
            {bundle?.fetchedAtMs && (
              <span className="opacity-75 text-[10px]">
                • {new Date(bundle.fetchedAtMs).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>

        {/* Intermarket Real-Data Strip (Single Verified Source) */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <div className="bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-1">
            <span className="text-slate-500">DXY:</span>{' '}
            <b className="text-slate-200">
              {macro?.dxyPrice !== null && macro?.dxyPrice !== undefined
                ? `${macro.dxyPrice.toFixed(2)} (${(macro.dxyChangePct ?? 0) >= 0 ? '+' : ''}${macro.dxyChangePct ?? 0}%)`
                : 'UNAVAILABLE'}
            </b>
          </div>
          <div className="bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-1">
            <span className="text-slate-500">BTC.D:</span>{' '}
            <b className="text-slate-200">
              {macro?.btcDominancePct !== null && macro?.btcDominancePct !== undefined
                ? `${macro.btcDominancePct}%`
                : 'UNAVAILABLE'}
            </b>
          </div>
          <div className="bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-1">
            <span className="text-slate-500">USDT.D:</span>{' '}
            <b className="text-slate-200">
              {macro?.usdtDominancePct !== null && macro?.usdtDominancePct !== undefined
                ? `${macro.usdtDominancePct}%`
                : 'UNAVAILABLE'}
            </b>
          </div>
        </div>
      </div>

      {/* Asset & Timeframe Selector + Control Buttons */}
      <div className="bg-[#0b0f17] border border-[#1b2436] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {DEEEPR_ASSET_ORDER.map((sym) => {
            const s = DEEEPR_ASSET_SPECS[sym];
            const isSel = symbol === sym;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => selectAsset(sym)}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold transition border ${isSel
                    ? 'bg-sky-600 text-white border-sky-400 shadow-sm'
                    : 'bg-[#070a10] text-slate-300 border-[#1b2436] hover:border-slate-500'
                  }`}
              >
                {s.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#070a10] border border-[#1b2436] rounded p-0.5">
            {DEEEPR_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition ${timeframe === tf
                    ? 'bg-sky-500/25 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                  }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => runAnalysis(symbol, timeframe, false)}
            disabled={loading}
            className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> ANALYZE MARKET
          </button>

          <button
            type="button"
            onClick={() => runAnalysis(symbol, timeframe, true)}
            disabled={loading}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> RE-ANALYZE
          </button>

          <button
            type="button"
            onClick={handleBestSetupsScan}
            className="px-3 py-1.5 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <Compass className="w-3.5 h-3.5" /> BEST SETUPS
          </button>
        </div>
      </div>

      {triggeredBanner && (
        <div className="bg-amber-500/15 border border-amber-500/40 text-amber-200 rounded-lg px-3.5 py-2 flex items-center justify-between text-xs">
          <span className="flex items-center gap-2 font-medium">
            <BellRing className="w-4 h-4 text-amber-400" />
            {triggeredBanner}
          </span>
          <button
            type="button"
            onClick={() => setTriggeredBanner(null)}
            className="text-amber-300 hover:text-white underline text-[11px]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace: Central Chart (~75%) + Right AI Position Panel */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch">
        <div className="flex-1 min-w-0">
          <Deeepr2ChartWorkspace
            symbol={symbol}
            timeframe={timeframe}
            candles={candles}
            decision={decision}
            clearChartMode={clearChartMode}
            onToggleClearChart={() => setClearChartMode((c) => !c)}
          />
        </div>

        <Deeepr2RightPanel
          quote={quote}
          decision={decision}
          activeRecord={activeRecord}
          sizing={sizing}
          loading={loading}
          onTradeNow={() => setTradeModalOpen(true)}
          onSetAlert={() => setAlertModalOpen(true)}
        />
      </div>

      {/* Bottom Institutional Desk Tabs */}
      <Deeepr2BottomPanels
        symbol={symbol}
        timeframe={timeframe}
        livePrice={quote?.price ?? decision?.assetPrice ?? null}
        decision={decision}
        activeRecord={activeRecord}
        ledger={ledger}
        alerts={alerts}
        paperOrders={paperOrders}
        riskConfig={riskConfig}
        onChangeRiskConfig={setRiskConfig}
        sizing={sizing}
        guard={dailyGuard}
        backtestReport={backtestReport}
        backtestRunning={backtestRunning}
        onRunBacktest={handleRunBacktest}
        onManualCloseSignal={() => {
          const px = quote?.price ?? decision?.assetPrice ?? activeRecord?.plannedEntry ?? 0;
          const updated = manuallyCloseActiveSignal(
            symbol,
            timeframe,
            px,
            'Manual close / invalidation by operator'
          );
          setLedger(updated);
          setActiveRecord(null);
        }}
        onDeleteAlert={(id) => setAlerts(deleteAlertRule(id))}
        onClosePaperOrder={(id) => {
          const ord = paperOrders.find((o) => o.id === id);
          const exitPx =
            ord?.symbol === symbol && quote?.price
              ? quote.price
              : ord?.entryPrice ?? 0;
          setPaperOrders(closePaperTradeOrder(id, exitPx));
        }}
      />

      {/* Modals */}
      <BestSetupsModal
        open={bestSetupsOpen}
        scanning={bestSetupsScanning}
        results={bestSetupsResults}
        onClose={() => setBestSetupsOpen(false)}
        onSelectAsset={(sym) => selectAsset(sym)}
      />

      <TradeConfirmModal
        open={tradeModalOpen}
        decision={decision}
        sizing={sizing}
        leverage={riskConfig.leverage}
        onClose={() => setTradeModalOpen(false)}
        onConfirmPaper={handleConfirmPaperOrder}
      />

      <SetAlertModal
        open={alertModalOpen}
        symbol={symbol}
        currentPrice={quote?.price ?? decision?.assetPrice ?? null}
        onClose={() => setAlertModalOpen(false)}
        onCreateAlert={(rule) => setAlerts(addAlertRule(rule))}
      />
    </div>
  );
};

export default DeeeprAiChartView;

