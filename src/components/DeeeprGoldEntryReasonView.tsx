import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  Clock,
  Copy,
  DollarSign,
  ExternalLink,
  Globe2,
  Info,
  Lock,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sliders,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { DeeeprTimeframe, LiveNewsDigestSummary, MultiTimeframeBundle } from '../services/deeepr2/types';
import {
  analyzeMultiTimeframeSmc,
  analyzeOrderFlow,
  buildLiveGoldReasonOutput,
  evaluateFourLaneDecision,
  fetchLiveCftcGoldCot,
  fetchLiveNewsDigest,
  fetchMultiTimeframeBundle,
  GoldEngineParams,
  GoldTradingMode,
  LiveCftcGoldCot,
  MasterGoldEntryOutput,
  runDeeeprGoldEntryEngine,
  runWalkForwardBacktest,
  subscribeLiveMarketStream,
} from '../services/deeeprGoldEntryReasonEngine';

interface DeeeprGoldEntryReasonViewProps {
  onNavigate?: (tab: string) => void;
}

const LAYER_ICONS: Record<string, string> = {
  L1_Macro_Fed: '🏛️',
  L2_Dxy_Yields: '💵',
  L3_News_Events: '📰',
  L4_COT_Positioning: '📊',
  L5_Institutions_Banks: '🏦',
  L6_Central_Banks: '🌍',
  L7_Retail_Crowd: '👥',
  L8_Technical_Location: '🎯',
};

export const DeeeprGoldEntryReasonView: React.FC<DeeeprGoldEntryReasonViewProps> = ({
  onNavigate,
}) => {
  // Primary Mode & Live Controls
  const [dataMode, setDataMode] = useState<'LIVE' | 'WHAT_IF'>('LIVE');
  const [tradingMode, setTradingMode] = useState<GoldTradingMode>('DAILY_70_80');
  const [accountBalance, setAccountBalance] = useState<number>(10000);
  const [riskPct, setRiskPct] = useState<number>(1.0);
  const [manualBlackout, setManualBlackout] = useState<boolean>(false);

  // Live Feed State
  const [bundle, setBundle] = useState<MultiTimeframeBundle | null>(null);
  const [liveSpotOverride, setLiveSpotOverride] = useState<number | null>(null);
  const [liveChgOverride, setLiveChgOverride] = useState<number | null>(null);
  const [cftcCot, setCftcCot] = useState<LiveCftcGoldCot | null>(null);
  const [newsDigest, setNewsDigest] = useState<LiveNewsDigestSummary | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [lastSyncMs, setLastSyncMs] = useState<number | null>(null);

  // What-If Simulation State (only used when user explicitly switches to WHAT_IF mode)
  const [simPrice, setSimPrice] = useState<number>(3668.5);
  const [simRangeLow, setSimRangeLow] = useState<number>(3620.0);
  const [simRangeHigh, setSimRangeHigh] = useState<number>(3710.0);
  const [simDxy, setSimDxy] = useState<number>(103.85);
  const [simDxyTrend, setSimDxyTrend] = useState<'BULLISH' | 'BEARISH' | 'NEUTRAL'>('BEARISH');
  const [simHtfTrend, setSimHtfTrend] = useState<'BULLISH' | 'BEARISH' | 'RANGE'>('BULLISH');
  const [simYield, setSimYield] = useState<number>(4.15);

  // UI Tab & Copy State
  const [activeTab, setActiveTab] = useState<'PLAN' | 'WHY_LAYERS' | 'LADDER' | 'DXY' | 'EVENTS' | 'REPORT'>('PLAN');
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedHinglish, setCopiedHinglish] = useState(false);

  const execTimeframe: DeeeprTimeframe = tradingMode === 'SWING_50_100' ? '1H' : '15M';
  const fetchLockRef = useRef<boolean>(false);

  const loadLiveGoldTelemetry = useCallback(
    async (forceRefresh: boolean = false) => {
      if (fetchLockRef.current) return;
      fetchLockRef.current = true;

      try {
        if (forceRefresh) {
          setLoading(true);
          setFeedError(null);
        }
        const [mtfRes, cotRes, newsRes] = await Promise.allSettled([
          fetchMultiTimeframeBundle('XAUUSD', execTimeframe, forceRefresh),
          fetchLiveCftcGoldCot(forceRefresh),
          fetchLiveNewsDigest('XAUUSD'),
        ]);

        if (mtfRes.status === 'fulfilled') {
          setBundle(mtfRes.value);
          setLiveSpotOverride(mtfRes.value.quote.price);
          setLiveChgOverride(mtfRes.value.quote.change24hPct);
          if (typeof mtfRes.value.quote.price === 'number') {
            setSimPrice(Number(mtfRes.value.quote.price.toFixed(2)));
          }
          setFeedError(null);
          setLastSyncMs(Date.now());
        } else {
          setFeedError(
            mtfRes.reason instanceof Error ? mtfRes.reason.message : 'XAUUSD feed connection failed'
          );
        }

        if (cotRes.status === 'fulfilled') {
          setCftcCot(cotRes.value);
        }
        if (newsRes.status === 'fulfilled') {
          setNewsDigest(newsRes.value);
        }
      } finally {
        setLoading(false);
        fetchLockRef.current = false;
      }
    },
    [execTimeframe]
  );

  // Initial + mode-switch live fetch & 60s bar heartbeat
  useEffect(() => {
    const kick = setTimeout(() => {
      void loadLiveGoldTelemetry(false);
    }, 0);
    const timer = setInterval(() => {
      void loadLiveGoldTelemetry(true);
    }, 60_000);
    return () => {
      clearTimeout(kick);
      clearInterval(timer);
    };
  }, [loadLiveGoldTelemetry]);

  // Real-time Gold Spot / PAXG calibrated WebSocket + polling ticks
  useEffect(() => {
    const unsub = subscribeLiveMarketStream('XAUUSD', execTimeframe, (upd) => {
      setWsConnected(upd.connected);
      if (typeof upd.price === 'number' && Number.isFinite(upd.price) && upd.price > 0) {
        setLiveSpotOverride(upd.price);
      }
      if (typeof upd.change24hPct === 'number' && Number.isFinite(upd.change24hPct)) {
        setLiveChgOverride(upd.change24hPct);
      }
    });
    return () => unsub();
  }, [execTimeframe]);

  // Evaluate Live Gold Entry Output (or What-If when explicitly toggled)
  const engineOutput: MasterGoldEntryOutput | null = useMemo(() => {
    if (dataMode === 'WHAT_IF') {
      const candles15m = [
        { open: simPrice - 6, high: simPrice + 3, low: simPrice - 9, close: simPrice - 1, volume: 1200 },
        { open: simPrice - 1, high: simPrice + 5, low: simPrice - 4, close: simPrice + 2, volume: 1500 },
        { open: simPrice + 2, high: simPrice + 7, low: simPrice - 1, close: simPrice, volume: 1850 },
      ];
      const params: GoldEngineParams = {
        currentPrice: simPrice,
        candles15m,
        atr1h: Math.max(14, Number((simPrice * 0.0045).toFixed(2))),
        atr15m: Math.max(6, Number((simPrice * 0.002).toFixed(2))),
        rangeLow: simRangeLow,
        rangeHigh: simRangeHigh,
        nearestSupport: Number((simRangeLow + (simRangeHigh - simRangeLow) * 0.18).toFixed(2)),
        nearestResistance: Number((simRangeHigh - (simRangeHigh - simRangeLow) * 0.15).toFixed(2)),
        dxyPrice: simDxy,
        dxyTrend: simDxyTrend,
        us10yRealYield: simYield,
        cotPercentile: cftcCot?.percentile3y ?? undefined,
        retailLongPct: cftcCot?.nonReportableLongPct ?? undefined,
        accountBalanceUsd: accountBalance,
        riskPct,
        hasTier1EventWithin30m: manualBlackout,
        htfTrend: simHtfTrend,
        tradingMode,
      };
      return runDeeeprGoldEntryEngine(params);
    }

    if (!bundle) return null;

    const effectiveQuote =
      liveSpotOverride !== null && liveSpotOverride > 0
        ? {
            ...bundle.quote,
            price: liveSpotOverride,
            change24hPct: liveChgOverride ?? bundle.quote.change24hPct,
          }
        : bundle.quote;

    const liveBundle: MultiTimeframeBundle = {
      ...bundle,
      quote: effectiveQuote,
    };

    const smc = analyzeMultiTimeframeSmc(liveBundle);
    const flow = analyzeOrderFlow(liveBundle, smc);
    const masterDecision = evaluateFourLaneDecision(liveBundle, smc, flow, newsDigest);

    const execBars = liveBundle.candlesByTf[execTimeframe]?.closedCandles ?? [];
    const wfReport =
      execBars.length >= 90
        ? runWalkForwardBacktest(liveBundle, {
            symbol: 'XAUUSD',
            timeframe: execTimeframe,
            feeBpsPerSide: 2,
            slippageBpsPerSide: 1,
            fundingBpsPer8h: 0,
            initialCapitalUsd: accountBalance,
            riskPerTradePct: riskPct,
          })
        : null;

    const fallbackCot: LiveCftcGoldCot = cftcCot ?? {
      status: 'UNAVAILABLE',
      source: 'CFTC COMEX Gold (#088691)',
      reportDate: null,
      reportWeekLabel: null,
      managedMoneyLong: null,
      managedMoneyShort: null,
      managedMoneyNet: null,
      managedMoneyWowDelta: null,
      percentile3y: null,
      weeksSampled: 0,
      swapDealersNet: null,
      openInterest: null,
      nonReportableLongPct: null,
      fetchedAtMs: liveBundle.fetchedAtMs,
    };

    return buildLiveGoldReasonOutput({
      bundle: liveBundle,
      smc,
      flow,
      masterDecision,
      cftcCot: fallbackCot,
      newsDigest,
      tradingMode,
      accountBalanceUsd: accountBalance,
      riskPct,
      hasManualBlackout: manualBlackout,
      walkForwardReport: wfReport,
    });
  }, [
    dataMode,
    bundle,
    liveSpotOverride,
    liveChgOverride,
    cftcCot,
    newsDigest,
    tradingMode,
    execTimeframe,
    accountBalance,
    riskPct,
    manualBlackout,
    simPrice,
    simRangeLow,
    simRangeHigh,
    simDxy,
    simDxyTrend,
    simHtfTrend,
    simYield,
  ]);

  const seedSimulatorFromLive = () => {
    if (!engineOutput) return;
    setSimPrice(engineOutput.currentPrice);
    setSimRangeLow(engineOutput.location.rangeLow);
    setSimRangeHigh(engineOutput.location.rangeHigh);
    if (engineOutput.dxyCheck.dxyPrice !== null) setSimDxy(engineOutput.dxyCheck.dxyPrice);
    setSimDxyTrend(engineOutput.dxyCheck.dxyTrend);
    setSimHtfTrend(engineOutput.location.htfBias);
    if (engineOutput.macroContext.usTreasuryYieldPct !== null) {
      setSimYield(engineOutput.macroContext.usTreasuryYieldPct);
    }
    setDataMode('WHAT_IF');
  };

  const copyJsonToClipboard = () => {
    if (!engineOutput) return;
    navigator.clipboard.writeText(JSON.stringify(engineOutput, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2500);
  };

  const copyHinglishToClipboard = () => {
    if (!engineOutput) return;
    const text = Object.entries(engineOutput.hinglishReportSections)
      .map(([key, val]) => `[${key.toUpperCase()}]\n${val}`)
      .join('\n\n');
    navigator.clipboard.writeText(text);
    setCopiedHinglish(true);
    setTimeout(() => setCopiedHinglish(false), 2500);
  };

  if (loading && !engineOutput) {
    return (
      <div
        className="min-h-screen text-slate-100 p-6 flex flex-col items-center justify-center gap-4"
        style={{ background: 'linear-gradient(135deg, #090d18 0%, #0d1a3a 50%, #14102d 100%)' }}
      >
        <RefreshCw className="w-10 h-10 text-amber-400 animate-spin" />
        <div className="text-lg font-bold text-amber-300">
          Connecting Live XAU/USD Spot, Multi-TF Candles, DXY & Official CFTC Gold COT...
        </div>
        <div className="text-xs text-slate-400">
          Gold-API + Basis-Calibrated MTF Candles + Frankfurter DXY + CFTC Public Reporting + Live News RSS
        </div>
      </div>
    );
  }

  if (!engineOutput) {
    return (
      <div className="min-h-screen bg-[#090d18] text-slate-100 p-8 flex flex-col items-center justify-center gap-4">
        <AlertTriangle className="w-10 h-10 text-rose-400" />
        <div className="text-base font-bold text-rose-300">
          Live XAUUSD telemetry load nahi ho saki: {feedError ?? 'Network timeout'}
        </div>
        <button
          onClick={() => void loadLiveGoldTelemetry(true)}
          className="px-4 py-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold text-xs cursor-pointer"
        >
          Retry Live Connection
        </button>
      </div>
    );
  }

  const plan = engineOutput.plan;
  const why = engineOutput.why;
  const dxy = engineOutput.dxyCheck;
  const positions = engineOutput.positionsMap;
  const events = engineOutput.events;
  const adr = engineOutput.adrMetrics;
  const macro = engineOutput.macroContext;

  const isLongState = engineOutput.masterVerdict === 'LONG' || engineOutput.masterVerdict === 'ARMED_LONG';
  const isShortState = engineOutput.masterVerdict === 'SHORT' || engineOutput.masterVerdict === 'ARMED_SHORT';
  const isArmedState =
    engineOutput.masterVerdict === 'ARMED_LONG' || engineOutput.masterVerdict === 'ARMED_SHORT';

  return (
    <div
      className="min-h-screen text-slate-100 p-3 sm:p-5 lg:p-6 space-y-5 font-sans"
      style={{ background: 'linear-gradient(135deg, #090d18 0%, #0d1a3a 50%, #14102d 100%)' }}
    >
      {/* 1. INSTITUTIONAL TERMINAL HEADER & LIVE PRICE TICKER */}
      <div
        className="rounded-2xl p-5 relative overflow-hidden backdrop-blur-xl"
        style={{
          background: 'linear-gradient(135deg, #0d1527 0%, #111f4d 50%, #1a153a 100%)',
          border: '2px solid #eeba30',
          boxShadow: '0 0 25px rgba(238, 186, 48, 0.28)',
        }}
      >
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600" />

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded text-xs font-bold tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/40">
                XAUUSD LIVE ENTRY & REASON ENGINE v2
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 border ${
                  engineOutput.isLiveData
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                }`}
              >
                <Radio className={`w-3 h-3 ${wsConnected && engineOutput.isLiveData ? 'animate-pulse' : ''}`} />
                {engineOutput.isLiveData
                  ? `${engineOutput.feedHealth}${wsConnected ? ' • WS STREAM' : ' • LIVE POLL'}`
                  : 'WHAT-IF SIMULATOR'}
              </span>
              <span className="text-xs text-slate-300 font-mono">{engineOutput.asOfIST}</span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                {engineOutput.session}
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30">
                Basis: {engineOutput.confidenceBasis}
              </span>
            </div>

            <div className="flex items-baseline gap-4 flex-wrap pt-1">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
                <span>🥇</span>
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500">
                  XAU/USD
                </span>
              </h1>
              <div className="text-3xl sm:text-4xl font-black font-mono text-white tracking-tight">
                ${engineOutput.currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              {engineOutput.change24hPct !== null && (
                <span
                  className={`text-sm font-mono font-bold px-2.5 py-0.5 rounded-lg border ${
                    engineOutput.change24hPct >= 0
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {engineOutput.change24hPct >= 0 ? '+' : ''}
                  {engineOutput.change24hPct.toFixed(2)}% 24h
                </span>
              )}
              {macro.mcxInrPer10g !== null && (
                <span className="text-xs font-mono text-amber-200 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-lg">
                  MCX Base Eq: ₹{macro.mcxInrPer10g.toLocaleString('en-IN')}/10g (USD/INR {macro.usdInrRate})
                </span>
              )}
            </div>

            <div className="text-[11px] text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Sources: {engineOutput.dataSourceSummary}</span>
              {engineOutput.priceNote && <span className="text-cyan-300">• {engineOutput.priceNote}</span>}
              {lastSyncMs && (
                <span className="text-slate-400">
                  • Synced {new Date(lastSyncMs).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}
                </span>
              )}
            </div>
          </div>

          {/* Master Arbiter State Box */}
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="flex items-center gap-3 p-3.5 rounded-xl backdrop-blur-md"
              style={{
                background: 'linear-gradient(135deg, #070e1e 0%, #0d1b38 100%)',
                border: isLongState ? '2px solid #10b981' : isShortState ? '2px solid #f43f5e' : '2px solid #eeba30',
                boxShadow: isLongState
                  ? '0 0 18px rgba(16, 185, 129, 0.3)'
                  : isShortState
                    ? '0 0 18px rgba(244, 63, 94, 0.3)'
                    : '0 0 18px rgba(238, 186, 48, 0.3)',
              }}
            >
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Master Arbiter ({execTimeframe})
                </div>
                <div className="text-lg font-black tracking-wide font-mono flex items-center gap-1.5">
                  {engineOutput.masterVerdict === 'LONG' ? (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <TrendingUp className="w-5 h-5" /> LONG ACTIVE
                    </span>
                  ) : engineOutput.masterVerdict === 'SHORT' ? (
                    <span className="text-rose-400 flex items-center gap-1">
                      <TrendingDown className="w-5 h-5" /> SHORT ACTIVE
                    </span>
                  ) : engineOutput.masterVerdict === 'ARMED_LONG' ? (
                    <span className="text-cyan-300 flex items-center gap-1">
                      <Zap className="w-5 h-5" /> ARMED-LONG
                    </span>
                  ) : engineOutput.masterVerdict === 'ARMED_SHORT' ? (
                    <span className="text-orange-300 flex items-center gap-1">
                      <Zap className="w-5 h-5" /> ARMED-SHORT
                    </span>
                  ) : (
                    <span className="text-amber-400 flex items-center gap-1">
                      <Clock className="w-5 h-5" /> WAIT
                    </span>
                  )}
                </div>
              </div>
              <div className="h-9 w-px bg-slate-700/60" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Setup Quality</div>
                <div className="text-lg font-black font-mono text-cyan-400">
                  {why.activeScore} <span className="text-xs text-slate-400">/ 100</span>
                </div>
              </div>
              <div className="h-9 w-px bg-slate-700/60" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Grade / Align</div>
                <div className="text-xs font-bold text-amber-300 font-mono">
                  {engineOutput.location.zoneGrade} • {why.alignment}
                </div>
              </div>
            </div>

            {onNavigate && (
              <button
                onClick={() => onNavigate('deeepr-copilot')}
                className="px-3.5 py-2.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <BarChart3 className="w-4 h-4" />
                <span>Open Full Chart</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Telemetry Summary Strip (ADR, DXY, COT, Yields) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-4 text-xs">
          <div className="bg-[#050b16]/90 border border-amber-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">14D Daily ADR</div>
            <div className="font-mono font-bold text-amber-300 text-sm">
              {adr.adr14Pts !== null ? `${adr.adr14Pts} pts` : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              Today: {adr.todayRangePts !== null ? `${adr.todayRangePts} pts` : '—'} | Room: {adr.remainingRoomPts !== null ? `${adr.remainingRoomPts} pts` : '—'}
            </div>
          </div>

          <div className="bg-[#050b16]/90 border border-sky-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">ICE DXY (Live Basket)</div>
            <div className="font-mono font-bold text-white text-sm">
              {dxy.dxyPrice !== null ? dxy.dxyPrice.toFixed(2) : '—'}{' '}
              <span className={(dxy.dxyChange24hPct ?? 0) <= 0 ? 'text-emerald-400 text-[11px]' : 'text-rose-400 text-[11px]'}>
                {dxy.dxyChange24hPct !== null ? `${dxy.dxyChange24hPct >= 0 ? '+' : ''}${dxy.dxyChange24hPct.toFixed(2)}%` : ''}
              </span>
            </div>
            <div className="text-[10px] text-slate-400">Trend: {dxy.dxyTrend} ({dxy.alignmentWithGold})</div>
          </div>

          <div className="bg-[#050b16]/90 border border-emerald-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">CFTC Gold COT ({positions.cot.dataDate})</div>
            <div className="font-mono font-bold text-emerald-300 text-sm">
              {positions.cot.managedMoneyNetContracts !== null
                ? positions.cot.managedMoneyNetContracts.toLocaleString()
                : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              3Y Pct: {positions.cot.managedMoneyPercentile3y !== null ? `${positions.cot.managedMoneyPercentile3y}th` : '—'} | Retail: {positions.crowd.retailLongPct !== null ? `${positions.crowd.retailLongPct}% L` : '—'}
            </div>
          </div>

          <div className="bg-[#050b16]/90 border border-purple-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">US Yield & Gold/Silv</div>
            <div className="font-mono font-bold text-purple-200 text-sm">
              {macro.usTreasuryYieldPct !== null ? `${macro.usTreasuryYieldPct.toFixed(2)}%` : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              Au/Ag Ratio: {macro.goldSilverRatio !== null ? `${macro.goldSilverRatio}x` : '—'}
            </div>
          </div>

          <div className="bg-[#050b16]/90 border border-cyan-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">Range Position (p)</div>
            <div className="font-mono font-bold text-cyan-300 text-sm">
              {(engineOutput.location.rangePositionP * 100).toFixed(0)}%{' '}
              <span className="text-[11px] font-normal text-slate-300">
                ({engineOutput.location.rangePositionP <= 0.43 ? 'Discount' : engineOutput.location.rangePositionP >= 0.57 ? 'Premium' : 'Mid-Chop'})
              </span>
            </div>
            <div className="text-[10px] text-slate-400">
              [{engineOutput.location.rangeLow} – {engineOutput.location.rangeHigh}]
            </div>
          </div>

          <div className="bg-[#050b16]/90 border border-indigo-500/30 rounded-xl p-2.5">
            <div className="text-[10px] text-slate-400 uppercase">HTF Bias / Global</div>
            <div className="font-mono font-bold text-indigo-200 text-sm">{engineOutput.location.htfBias}</div>
            <div className="text-[10px] text-slate-400">Regime: {macro.globalRegime}</div>
          </div>
        </div>

        {/* Warning Banners */}
        {engineOutput.warnings.length > 0 && (
          <div className="mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <div className="font-medium">{engineOutput.warnings.join(' • ')}</div>
          </div>
        )}
      </div>

      {/* 2. TARGET MODE SELECTOR & LIVE / WHAT-IF CONTROLS */}
      <div
        className="rounded-2xl p-4 backdrop-blur-xl"
        style={{
          background: 'linear-gradient(135deg, #071526 0%, #0b223d 50%, #102a4d 100%)',
          border: '2px solid #38bdf8',
          boxShadow: '0 0 20px rgba(56, 189, 248, 0.2)',
        }}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Trading Mode & Data Mode Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setTradingMode('DAILY_70_80')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                tradingMode === 'DAILY_70_80'
                  ? 'bg-amber-500 text-slate-950 border-amber-300 shadow'
                  : 'bg-[#050b16] text-amber-200 border-amber-500/40 hover:bg-amber-500/15'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Daily 70–80 Pt Mode (15M / ADR)</span>
            </button>

            <button
              onClick={() => setTradingMode('SWING_50_100')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                tradingMode === 'SWING_50_100'
                  ? 'bg-emerald-400 text-slate-950 border-emerald-200 shadow'
                  : 'bg-[#050b16] text-emerald-200 border-emerald-500/40 hover:bg-emerald-500/15'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>50–100+ Pt Swing Mode (1H / 4H)</span>
            </button>

            <div className="h-5 w-px bg-sky-800 hidden sm:block" />

            <button
              onClick={() => setDataMode('LIVE')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-1.5 ${
                dataMode === 'LIVE'
                  ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400'
                  : 'bg-[#050b16] text-slate-300 border-slate-700'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Live Auto Data</span>
            </button>

            <button
              onClick={seedSimulatorFromLive}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-1.5 ${
                dataMode === 'WHAT_IF'
                  ? 'bg-purple-500/25 text-purple-200 border-purple-400'
                  : 'bg-[#050b16] text-slate-300 border-slate-700 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>What-If Simulator</span>
            </button>
          </div>

          {/* Account Size, Risk, Blackout & Refresh */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="flex items-center gap-1.5 bg-[#050b16] border border-sky-800/80 rounded-lg px-2.5 py-1">
              <span className="text-slate-400 text-[11px]">Balance $</span>
              <input
                type="number"
                step="1000"
                value={accountBalance}
                onChange={(e) => setAccountBalance(Math.max(100, Number(e.target.value)))}
                className="w-20 bg-transparent font-mono text-white focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-[#050b16] border border-sky-800/80 rounded-lg px-2.5 py-1">
              <span className="text-slate-400 text-[11px]">Risk %</span>
              <input
                type="number"
                step="0.25"
                min="0.25"
                max="2.0"
                value={riskPct}
                onChange={(e) => setRiskPct(Math.max(0.25, Math.min(2, Number(e.target.value))))}
                className="w-14 bg-transparent font-mono text-white focus:outline-none"
              />
            </div>

            <button
              onClick={() => setManualBlackout((b) => !b)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                manualBlackout
                  ? 'bg-rose-500/25 text-rose-200 border-rose-400'
                  : 'bg-[#050b16] text-slate-300 border-slate-700'
              }`}
            >
              {manualBlackout ? '🔴 Blackout ON' : '🟢 Event Blackout OFF'}
            </button>

            <button
              onClick={() => void loadLiveGoldTelemetry(true)}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/40 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Live</span>
            </button>
          </div>
        </div>

        {/* Optional What-If Controls Drawer */}
        {dataMode === 'WHAT_IF' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-3 pt-3 border-t border-sky-800/60 text-xs">
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim XAUUSD ($)</label>
              <input
                type="number"
                step="1"
                value={simPrice}
                onChange={(e) => setSimPrice(Number(e.target.value))}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2.5 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim Range Low</label>
              <input
                type="number"
                step="5"
                value={simRangeLow}
                onChange={(e) => setSimRangeLow(Number(e.target.value))}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2.5 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim Range High</label>
              <input
                type="number"
                step="5"
                value={simRangeHigh}
                onChange={(e) => setSimRangeHigh(Number(e.target.value))}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2.5 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim DXY</label>
              <input
                type="number"
                step="0.1"
                value={simDxy}
                onChange={(e) => setSimDxy(Number(e.target.value))}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2.5 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim DXY Trend</label>
              <select
                value={simDxyTrend}
                onChange={(e) => setSimDxyTrend(e.target.value as 'BULLISH' | 'BEARISH' | 'NEUTRAL')}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2 py-1 font-mono text-white"
              >
                <option value="BEARISH">BEARISH</option>
                <option value="NEUTRAL">NEUTRAL</option>
                <option value="BULLISH">BULLISH</option>
              </select>
            </div>
            <div>
              <label className="text-slate-300 text-[11px] font-semibold block mb-1">Sim HTF Bias</label>
              <select
                value={simHtfTrend}
                onChange={(e) => setSimHtfTrend(e.target.value as 'BULLISH' | 'BEARISH' | 'RANGE')}
                className="w-full bg-[#050b16] border border-purple-500/50 rounded-lg px-2 py-1 font-mono text-white"
              >
                <option value="BULLISH">BULLISH</option>
                <option value="BEARISH">BEARISH</option>
                <option value="RANGE">RANGE</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 3. NAVIGATION TABS */}
      <div className="flex border-b border-slate-700/80 gap-2 overflow-x-auto pb-1.5">
        {(
          [
            ['PLAN', '🎯', 'Active Plan, ADR & MTF ("Kahan Entry, SL, TP")'],
            ['WHY_LAYERS', '🧠', '8-Layer Why Engine & Backtest Proof'],
            ['LADDER', '🪜', 'Dynamic Price Ladder & Live CFTC COT'],
            ['DXY', '💵', 'DXY Basket Cross-Check & Global FX'],
            ['EVENTS', '📰', 'Live Gold News Wire & Blackout Windows'],
            ['REPORT', '📜', 'Full 11-Section Hinglish Report'],
          ] as const
        ).map(([id, icon, label]) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
              activeTab === id
                ? 'bg-[#111f4d] text-amber-300 border-2 border-[#eeba30] shadow-[0_0_15px_rgba(238,186,48,0.3)]'
                : 'bg-[#091124] text-slate-300 hover:text-white hover:bg-slate-800/60 border border-slate-700/60'
            }`}
          >
            <span>{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: ACTIVE PLAN, ADR, MTF STRUCTURE */}
      {activeTab === 'PLAN' && (
        <div className="space-y-6">
          {isArmedState && plan && (
            <div className="p-4 rounded-xl bg-cyan-500/15 border-2 border-cyan-400/60 text-cyan-100 text-xs flex items-start gap-3">
              <Zap className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold text-sm text-cyan-200">
                  {engineOutput.masterVerdict} — PRICE ZONE PAR AA GAYA HAI (TRIGGER PENDING)
                </div>
                <div className="mt-1 text-slate-200">
                  Neeche diya gaya execution roadmap <strong>Standby Armed Plan</strong> hai. Entry tabhi activate maani jayegi jab{' '}
                  <span className="font-mono font-bold text-amber-300">{engineOutput.setup.trigger.tf}</span> par{' '}
                  <span className="font-semibold">{engineOutput.setup.trigger.condition}</span> close ho.
                </div>
              </div>
            </div>
          )}

          {plan ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-5">
                {/* Entry Tranches */}
                <div
                  className="rounded-2xl p-5 shadow-xl backdrop-blur-xl"
                  style={{
                    background: 'linear-gradient(135deg, #0d1527 0%, #111f4d 50%, #1a153a 100%)',
                    border: '2px solid #eeba30',
                  }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-amber-500/30 gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-bold text-amber-300">
                        🎯 1. ENTRY ZONES & 2-TRANCHE EXECUTION ({engineOutput.adrMetrics.captureTargetWindow})
                      </h3>
                      <p className="text-xs text-slate-300 mt-0.5">
                        Real multi-timeframe Demand/Supply & Liquidity Sweep levels par calculated.
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 self-start">
                      {engineOutput.setup.family} • {plan.isStandbyArmedOnly ? 'ARMED STANDBY' : 'ACTIVE CONFIRMED'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {plan.entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-4 rounded-xl bg-[#070e1e] border border-amber-500/40"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-amber-300 font-mono">
                            TRANCHE {entry.id} ({entry.weightPct}%)
                          </span>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                            Structural Zone
                          </span>
                        </div>
                        <div className="text-2xl font-black font-mono text-white mb-2">
                          ${entry.priceLow} – ${entry.priceHigh}
                        </div>
                        <div className="text-xs text-slate-200 bg-[#050b16] p-2.5 rounded-lg border border-slate-700/60">
                          <span className="text-amber-400 font-bold">Kyun: </span>
                          {entry.reason}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 p-3 rounded-xl bg-[#050b16] border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="text-slate-400">Worst Edge: </span>
                      <span className="font-mono font-bold text-amber-300">${plan.entryWorstEdge}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">Avg Entry: </span>
                      <span className="font-mono font-bold text-white">${plan.avgEntry}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">Trigger: </span>
                      <span className="text-emerald-300 font-bold">{engineOutput.setup.trigger.condition}</span>
                    </div>
                  </div>
                </div>

                {/* Structural Stop Loss */}
                <div
                  className="rounded-2xl p-5 shadow-xl"
                  style={{
                    background: 'linear-gradient(135deg, #220b14 0%, #2e0e1b 50%, #3d1425 100%)',
                    border: '2px solid #f43f5e',
                  }}
                >
                  <div className="flex items-center justify-between pb-3 border-b border-rose-900/40 mb-3">
                    <h3 className="text-base font-bold flex items-center gap-2 text-rose-300">
                      <ShieldAlert className="w-5 h-5 text-rose-400" />
                      <span>🛑 2. STRUCTURAL STOP-LOSS ({plan.stop.distancePts} pts / {plan.stop.distanceAtr} ATR)</span>
                    </h3>
                    <span className="text-xs font-mono text-rose-200 bg-rose-500/20 px-2.5 py-1 rounded-full">
                      ${plan.stop.price}
                    </span>
                  </div>
                  <div className="text-xs text-slate-200 bg-[#0d0509] p-3 rounded-lg border border-rose-900/60">
                    <span className="text-rose-400 font-bold">Basis ({plan.stop.basis}): </span>
                    {plan.stop.reason}
                  </div>
                </div>

                {/* TP Roadmap */}
                <div
                  className="rounded-2xl p-5 shadow-xl"
                  style={{
                    background: 'linear-gradient(135deg, #061e1b 0%, #092c28 50%, #0d3832 100%)',
                    border: '2px solid #10b981',
                  }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-emerald-800/60 gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-bold text-emerald-300">
                        🏁 3. TAKE-PROFIT TARGETS ({tradingMode === 'DAILY_70_80' ? 'Daily 50–80 Pt Horizon' : '50–100+ Pt Swing Horizon'})
                      </h3>
                      <p className="text-[11px] text-slate-300 mt-0.5">
                        Worst-edge R:R calculated live. Targets reflect chart structure & ADR — no fixed daily profit guarantee.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-300 bg-emerald-500/20 px-2.5 py-1 rounded-full">
                      TP2 RR: 1:{plan.rrTp2}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {plan.tps.map((tp) => (
                      <div key={tp.id} className="p-4 rounded-xl bg-[#051613] border border-emerald-500/35 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-bold text-emerald-300 font-mono">
                              {tp.id} (Book {tp.closePct}%)
                            </span>
                            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                              1:{tp.rr} RR
                            </span>
                          </div>
                          <div className="text-2xl font-black font-mono text-white">${tp.price}</div>
                          <div className="text-[11px] text-emerald-300 font-mono mb-2">+{tp.distancePts} pts</div>
                        </div>
                        <div className="text-[11px] text-slate-200 bg-[#020d0b] p-2.5 rounded-lg border border-emerald-900/60">
                          {tp.reason}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Position Size + Invalidation */}
              <div className="space-y-5">
                <div className="rounded-2xl p-5 bg-[#071526] border-2 border-[#38bdf8]">
                  <h3 className="text-sm font-bold flex items-center gap-2 text-cyan-300 pb-3 border-b border-sky-800/60 mb-3">
                    <DollarSign className="w-4 h-4" />
                    <span>📐 4. LIVE POSITION SIZING</span>
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Account Equity</span>
                      <span className="font-mono font-bold text-white">${plan.position.accountBalanceUsd.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Risk Amount ({plan.position.riskPct}%)</span>
                      <span className="font-mono font-bold text-amber-300">${plan.position.riskAmountUsd}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">SL Distance</span>
                      <span className="font-mono font-bold text-rose-400">{plan.stop.distancePts} pts</span>
                    </div>
                    <div className="bg-[#050b16] p-3.5 rounded-xl border border-sky-800/80 text-center mt-2">
                      <div className="text-[10px] text-slate-400 uppercase">Order Volume (100 oz/lot)</div>
                      <div className="text-2xl font-black font-mono text-emerald-400">{plan.position.lotSize} Lots</div>
                      <div className="text-[10px] text-slate-400">
                        Notional @ ${engineOutput.currentPrice}: ${plan.position.contractValueUsd.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl p-5 bg-[#220b14] border-2 border-[#f43f5e]">
                  <h3 className="text-sm font-bold flex items-center gap-2 text-rose-300 pb-3 border-b border-rose-900/40 mb-3">
                    <Lock className="w-4 h-4" />
                    <span>🔒 5. INVALIDATION & TIME STOP</span>
                  </h3>
                  <ul className="space-y-2 text-xs">
                    {plan.invalidation.map((inv, idx) => (
                      <li key={idx} className="bg-[#0d0509] p-2.5 rounded-lg border border-rose-900/50 text-slate-200 flex gap-2">
                        <span className="text-rose-400 font-bold">✕</span>
                        <span>{inv}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-200">
                    ⏱️ {plan.timeStop}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl p-6 text-center space-y-4 bg-[#0d1527] border-2 border-[#eeba30]">
              <Clock className="w-12 h-12 text-amber-400 mx-auto" />
              <h2 className="text-xl font-extrabold text-amber-300">
                ⏳ CURRENT VERDICT: WAIT (MID-RANGE CHOP / NO CONFIRMED LOCATION)
              </h2>
              <p className="text-sm text-slate-200 max-w-2xl mx-auto">
                {engineOutput.hinglishReportSections.entryKahanAurKyun}
              </p>
              <div className="p-4 bg-[#050b16] border border-amber-500/40 rounded-xl max-w-2xl mx-auto text-xs text-slate-300 text-left space-y-2">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <Info className="w-4 h-4" /> 🎯 Dynamic Armed Zones (Wait Until Touched + Candle Close):
                </div>
                <div>
                  • Long Armed Level:{' '}
                  <span className="font-mono text-emerald-300 font-bold">
                    {engineOutput.armedLevels.longLevel !== null ? `$${engineOutput.armedLevels.longLevel}` : '—'}
                  </span>{' '}
                  — {engineOutput.armedLevels.longCondition}
                </div>
                <div>
                  • Short Armed Level:{' '}
                  <span className="font-mono text-rose-300 font-bold">
                    {engineOutput.armedLevels.shortLevel !== null ? `$${engineOutput.armedLevels.shortLevel}` : '—'}
                  </span>{' '}
                  — {engineOutput.armedLevels.shortCondition}
                </div>
                <div>
                  • Daily ADR14 Expansion:{' '}
                  <span className="font-mono text-amber-300 font-bold">
                    {adr.adr14Pts !== null ? `${adr.adr14Pts} pts/day` : '—'}
                  </span>{' '}
                  (Today Used: {adr.todayRangePts ?? '—'} pts | Remaining Room: {adr.remainingRoomPts ?? '—'} pts)
                </div>
              </div>
            </div>
          )}

          {/* Live Multi-Timeframe Matrix */}
          {engineOutput.mtfStructure.length > 0 && (
            <div className="rounded-2xl p-5 bg-[#0a1326] border border-sky-700/50">
              <h3 className="text-sm font-bold text-cyan-300 mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4" />
                <span>Multi-Timeframe Live XAUUSD Matrix (1D / 4H / 1H / 15M)</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
                {engineOutput.mtfStructure.map((row) => (
                  <div key={row.tf} className="bg-[#050b16] border border-slate-700/70 rounded-xl p-3 space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-black text-amber-300">{row.tf}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          row.trend.includes('BULL')
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : row.trend.includes('BEAR')
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-slate-700/60 text-slate-300'
                        }`}
                      >
                        {row.biasDetail}
                      </span>
                    </div>
                    <div className="text-slate-400">ATR14: <span className="text-white">{row.atr14 ?? '—'} pts</span></div>
                    <div className="text-slate-400">RSI14: <span className="text-cyan-300">{row.rsi14 ?? '—'}</span></div>
                    <div className="text-slate-400">EMA20 / 50: <span className="text-slate-200">{row.ema20 ?? '—'} / {row.ema50 ?? '—'}</span></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: 8-LAYER WHY ENGINE & WALK-FORWARD PROOF */}
      {activeTab === 'WHY_LAYERS' && (
        <div className="space-y-5">
          {engineOutput.walkForwardProof && (
            <div className="rounded-2xl p-4 bg-[#071526] border border-cyan-500/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
              <div>
                <div className="text-cyan-300 font-bold">📈 Live Walk-Forward XAUUSD Replay ({execTimeframe}, {engineOutput.walkForwardProof.barsTested} Closed Bars)</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{engineOutput.walkForwardProof.statusMessage}</div>
              </div>
              <div className="flex flex-wrap gap-4">
                <span>Trades: <strong className="text-white">{engineOutput.walkForwardProof.sampleSize}</strong></span>
                <span>Win Rate: <strong className="text-emerald-300">{engineOutput.walkForwardProof.winRatePct ?? '—'}%</strong></span>
                <span>Avg R: <strong className="text-amber-300">{engineOutput.walkForwardProof.avgR ?? '—'}R</strong></span>
                <span>Profit Factor: <strong className="text-cyan-300">{engineOutput.walkForwardProof.profitFactor ?? '—'}</strong></span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Object.entries(why.layers).map(([key, layer]) => (
              <div
                key={key}
                className="rounded-2xl p-5 flex flex-col justify-between bg-[#0d1527] border border-sky-500/35"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-sm text-amber-300 flex items-center gap-2">
                      <span>{LAYER_ICONS[key] ?? '🔍'}</span>
                      <span>{layer.name}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/40">
                      {layer.factLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs mb-2 font-mono">
                    <span className="text-slate-300">Score: <strong className="text-amber-300">{layer.score}</strong></span>
                    <span className="text-slate-300">Weight: <strong className="text-white">{layer.weight}%</strong></span>
                    <span className={layer.lean === 'BULLISH' ? 'text-emerald-400 font-bold' : layer.lean === 'BEARISH' ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                      {layer.lean}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 bg-[#050b16] p-3 rounded-xl border border-sky-900/50 mb-3">
                    {layer.reasonSentenceHinglish}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400 border-t border-sky-900/40 pt-2 font-mono">
                  <span>{layer.source}</span>
                  <span>{layer.asOf} • {layer.lag}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: DYNAMIC PRICE LADDER & OFFICIAL CFTC GOLD COT */}
      {activeTab === 'LADDER' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl p-5 bg-[#0d1527] border-2 border-[#eeba30]">
            <h3 className="text-base font-bold text-amber-300 pb-3 border-b border-amber-500/30 mb-3">
              🪜 LIVE STRUCTURAL PRICE LADDER
            </h3>
            <div className="space-y-2.5 font-mono text-xs">
              {engineOutput.priceLadder.map((lvl, idx) => (
                <div
                  key={idx}
                  className={`p-2.5 rounded-xl border flex justify-between items-center gap-2 ${
                    lvl.kind === 'CURRENT'
                      ? 'bg-amber-500/20 border-2 border-amber-400 text-amber-100 font-bold'
                      : lvl.kind === 'SUPPLY' || lvl.kind === 'SL'
                        ? 'bg-rose-950/30 border-rose-800/50 text-rose-200'
                        : lvl.kind === 'DEMAND' || lvl.kind === 'TP'
                          ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-200'
                          : 'bg-[#050b16] border-slate-700 text-slate-200'
                  }`}
                >
                  <div>
                    <div>${lvl.price.toFixed(2)}</div>
                    <div className="text-[10px] opacity-80">{lvl.distancePts >= 0 ? `+${lvl.distancePts}` : lvl.distancePts} pts</div>
                  </div>
                  <span className="text-[10px] text-right">{lvl.label} ({lvl.tf})</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-5">
            {/* Live CFTC Gold COT */}
            <div className="rounded-2xl p-5 bg-[#061e1b] border-2 border-[#10b981]">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-800/50 mb-3">
                <h3 className="text-sm font-bold text-emerald-300">
                  📊 OFFICIAL CFTC DISAGGREGATED GOLD COT (#088691 COMEX)
                </h3>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">
                  {positions.cot.label} • {positions.cot.dataDate}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className="bg-[#051613] p-3 rounded-xl border border-emerald-900/50">
                  <div className="text-[10px] text-slate-400">Managed Money Net</div>
                  <div className="text-base font-bold text-white">
                    {positions.cot.managedMoneyNetContracts !== null ? positions.cot.managedMoneyNetContracts.toLocaleString() : '—'}
                  </div>
                </div>
                <div className="bg-[#051613] p-3 rounded-xl border border-emerald-900/50">
                  <div className="text-[10px] text-slate-400">WoW Net Delta</div>
                  <div className={`text-base font-bold ${(positions.cot.managedMoneyWowDelta ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {positions.cot.managedMoneyWowDelta !== null ? `${positions.cot.managedMoneyWowDelta >= 0 ? '+' : ''}${positions.cot.managedMoneyWowDelta.toLocaleString()}` : '—'}
                  </div>
                </div>
                <div className="bg-[#051613] p-3 rounded-xl border border-emerald-900/50">
                  <div className="text-[10px] text-slate-400">3Y Historical Pct</div>
                  <div className="text-base font-bold text-amber-300">
                    {positions.cot.managedMoneyPercentile3y !== null ? `${positions.cot.managedMoneyPercentile3y}th` : '—'}
                  </div>
                </div>
                <div className="bg-[#051613] p-3 rounded-xl border border-emerald-900/50">
                  <div className="text-[10px] text-slate-400">Total COMEX OI</div>
                  <div className="text-base font-bold text-cyan-300">
                    {positions.cot.openInterestTotal !== null ? positions.cot.openInterestTotal.toLocaleString() : '—'}
                  </div>
                </div>
              </div>
              <div className="mt-3 text-[11px] text-slate-300">
                Swap Dealers Net:{' '}
                <strong className="font-mono text-white">
                  {positions.cot.swapDealersNetContracts !== null ? positions.cot.swapDealersNetContracts.toLocaleString() : '—'}
                </strong>{' '}
                • Non-Reportable Retail Split:{' '}
                <strong className="font-mono text-amber-300">
                  {positions.crowd.retailLongPct !== null ? `${positions.crowd.retailLongPct}% Long / ${100 - positions.crowd.retailLongPct}% Short` : '—'}
                </strong>
              </div>
            </div>

            {/* Honest Unavailable Institutional Vaults / Options Disclosures */}
            <div className="rounded-2xl p-5 bg-[#0d1527] border border-slate-700 space-y-3 text-xs">
              <div className="font-bold text-amber-300 flex items-center gap-2">
                <Info className="w-4 h-4" />
                <span>External Reports Requiring Manual Verification (Zero Fabricated Estimates Shown)</span>
              </div>
              <div className="p-3 rounded-xl bg-[#050b16] border border-slate-800 text-slate-300">
                <strong className="text-white">SPDR GLD ETF Tonnes:</strong> — ({positions.etf.note})
              </div>
              <div className="p-3 rounded-xl bg-[#050b16] border border-slate-800 text-slate-300">
                <strong className="text-white">COMEX Options OI Strikes:</strong> — ({positions.options.note})
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DXY & GLOBAL WORLD BASKET */}
      {activeTab === 'DXY' && (
        <div className="rounded-2xl p-5 bg-[#071526] border-2 border-[#38bdf8] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-800/60">
            <div>
              <h3 className="text-base font-bold text-cyan-300 flex items-center gap-2">
                <Globe2 className="w-5 h-5" />
                <span>DXY BASKET CROSS-CHECK & GLOBAL WORLD CURRENCY MATRIX</span>
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Source: {dxy.dxySource} • Inverse correlation benchmark for XAU/USD
              </p>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              {dxy.alignmentWithGold} ({dxy.dxyTrend})
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs font-mono">
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">DXY Basket</div>
              <div className="text-base font-bold text-white">{dxy.dxyPrice?.toFixed(2) ?? '—'}</div>
            </div>
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">DXY 5D Change</div>
              <div className="text-base font-bold text-cyan-300">
                {dxy.dxy5dChangePct !== null ? `${dxy.dxy5dChangePct >= 0 ? '+' : ''}${dxy.dxy5dChangePct.toFixed(2)}%` : '—'}
              </div>
            </div>
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">EUR / USD</div>
              <div className="text-base font-bold text-white">{macro.eurUsd ?? '—'}</div>
            </div>
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">USD / JPY</div>
              <div className="text-base font-bold text-white">{macro.usdJpy ?? '—'}</div>
            </div>
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">USD / INR</div>
              <div className="text-base font-bold text-amber-300">{macro.usdInrRate ?? '—'}</div>
            </div>
            <div className="bg-[#050b16] p-3 rounded-xl border border-slate-700">
              <div className="text-slate-400 text-[10px]">S&P 500</div>
              <div className="text-base font-bold text-emerald-300">
                {macro.sp500Price ? `${macro.sp500Price.toFixed(0)} (${macro.sp500ChangePct ?? 0}%)` : '—'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-[#061e1b] border border-emerald-500/35 space-y-2">
              <div className="font-bold text-emerald-300">
                🟢 DXY Downside Case (Supports Gold Long) — Room: {dxy.downsideRoomAtr ?? '—'} ATR
              </div>
              <p className="text-slate-200">{dxy.dxyCanGoDownHinglish}</p>
            </div>
            <div className="p-4 rounded-xl bg-[#220b14] border border-rose-500/35 space-y-2">
              <div className="font-bold text-rose-300">
                🔴 DXY Upside Case (Invalidates Gold Long) — Room: {dxy.upsideRoomAtr ?? '—'} ATR
              </div>
              <p className="text-slate-200">{dxy.dxyCanGoUpHinglish}</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: LIVE GOLD NEWS WIRE & BLACKOUT WINDOWS */}
      {activeTab === 'EVENTS' && (
        <div className="space-y-5">
          <div className="rounded-2xl p-5 bg-[#180d2b] border-2 border-[#a855f7] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-purple-800/50">
              <div>
                <h3 className="text-base font-bold text-purple-200">
                  📰 LIVE GOLD & MACRO NEWS WIRE ({engineOutput.liveNews.status})
                </h3>
                <p className="text-xs text-slate-300">Source: {engineOutput.liveNews.source}</p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  events.blackoutActive ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}
              >
                {events.blackoutActive ? `BLACKOUT ACTIVE: ${events.blackoutLabel}` : 'Execution Window CLEAR'}
              </span>
            </div>

            {engineOutput.liveNews.headlines.length > 0 ? (
              <div className="space-y-2.5 text-xs">
                {engineOutput.liveNews.headlines.map((item, idx) => (
                  <a
                    key={idx}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block p-3 rounded-xl bg-[#0f081c] border border-purple-900/50 hover:border-purple-400 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <span>{item.title}</span>
                        <ExternalLink className="w-3 h-3 text-purple-300 shrink-0" />
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          item.sentimentHint === 'BULLISH'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.sentimentHint === 'BEARISH'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        {item.sentimentHint}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono mt-1">
                      {item.source} • {new Date(item.publishedAtMs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </div>
                  </a>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-400 p-4 bg-[#0f081c] rounded-xl">
                Live RSS news headlines abhi load ho rahi hain ya unavailable hain.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: FULL 11-SECTION HINGLISH REPORT */}
      {activeTab === 'REPORT' && (
        <div className="rounded-2xl p-5 bg-[#0d1527] border-2 border-[#eeba30] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-amber-500/30">
            <h3 className="text-base font-bold text-amber-300">
              📜 DEEEPR LIVE GOLD ENTRY REPORT (11 SECTIONS)
            </h3>
            <div className="flex gap-2">
              <button
                onClick={copyHinglishToClipboard}
                className="px-3 py-1.5 text-xs rounded-xl bg-amber-500/20 text-amber-200 border border-amber-500/40 font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedHinglish ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedHinglish ? 'Copied!' : 'Copy Hinglish'}</span>
              </button>
              <button
                onClick={copyJsonToClipboard}
                className="px-3 py-1.5 text-xs rounded-xl bg-cyan-500/20 text-cyan-200 border border-cyan-500/40 font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedJson ? 'Copied JSON!' : 'Copy JSON'}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 text-xs leading-relaxed">
            {Object.entries(engineOutput.hinglishReportSections).map(([key, text], idx) => (
              <div key={key} className="bg-[#050b16] p-3.5 rounded-xl border border-amber-500/25">
                <div className="text-amber-300 font-bold mb-1 uppercase">
                  {idx + 1}. {key}
                </div>
                <div className="text-slate-200">{text}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer Disclaimer */}
      <div className="text-center text-[11px] text-slate-400 border-t border-slate-800/60 pt-3">
        {engineOutput.disclaimer}
      </div>
    </div>
  );
};
