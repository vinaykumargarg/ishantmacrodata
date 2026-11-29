import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Activity,
  AlertTriangle,
  ShieldAlert,
  Target,
  Layers,
  Copy,
  Check,
  RefreshCw,
  Sliders,
  Compass,
  Zap,
  Info,
  Calendar,
  BarChart2,
  Clock
} from 'lucide-react';
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  CrosshairMode,
  IChartApi,
  ISeriesApi,
  createSeriesMarkers
} from 'lightweight-charts';
import { fetchTrendReport } from '../services/trend2/trendDataService';
import {
  TREND_ASSETS,
  TrendAssetSymbol,
  TrendReportBundle,
  TrendTimeframe
} from '../services/trend2/types';
import { sharedQuoteStore } from '../services/sharedQuoteStore';

interface Props {
  onNavigate?: (tab: string) => void;
  initialAsset?: TrendAssetSymbol;
}

const ASSET_KEYS: TrendAssetSymbol[] = ['BTC', 'ETH', 'XAUUSD', 'XAGUSD', 'USOIL'];
const TIMEFRAMES: TrendTimeframe[] = ['1D', '4H', '1H', '15M', '5M'];

export const TrendAnalysisView: React.FC<Props> = ({ onNavigate: _onNavigate, initialAsset = 'BTC' }) => {
  const [selectedAsset, setSelectedAsset] = useState<TrendAssetSymbol>(initialAsset);
  const [selectedTf, setSelectedTf] = useState<TrendTimeframe>('15M');
  const [report, setReport] = useState<TrendReportBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [langMode, setLangMode] = useState<'hinglish' | 'english'>('hinglish');
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [autoRefreshCountdown, setAutoRefreshCountdown] = useState<number>(10);

  // Chart Overlay Toggles
  const [showEmas, setShowEmas] = useState<boolean>(true);
  const [showOrderBlocks, setShowOrderBlocks] = useState<boolean>(true);
  const [showSwings, setShowSwings] = useState<boolean>(true);
  const [showTradePlan, setShowTradePlan] = useState<boolean>(true);
  const [showVwap, setShowVwap] = useState<boolean>(true);

  // Lightweight Charts Refs
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema100SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  // Price lines refs to remove on re-render
  const priceLinesRef = useRef<any[]>([]);
  const activeReqRef = useRef<number>(0);

  // Load Trend Report
  const loadReport = useCallback(async (asset: TrendAssetSymbol, force: boolean = false) => {
    const reqId = ++activeReqRef.current;
    try {
      setLoading(true);
      const data = await fetchTrendReport(asset, force);
      if (reqId === activeReqRef.current) {
        setReport(data);
      }
    } catch (err) {
      console.error('[TrendAnalysisView] Failed to load trend report:', err);
    } finally {
      if (reqId === activeReqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Initial & Asset Change load
  useEffect(() => {
    loadReport(selectedAsset, true);
  }, [selectedAsset, loadReport]);

  // Subscribe to live price ticks from sharedQuoteStore
  useEffect(() => {
    const unsub = sharedQuoteStore.subscribe((quote) => {
      const deeeprSym = TREND_ASSETS[selectedAsset].deeeprSymbol;
      if (quote.symbol.toUpperCase() === deeeprSym.toUpperCase()) {
        if (typeof quote.price === 'number' && Number.isFinite(quote.price) && quote.price > 0) {
          const nextChg =
            typeof quote.change24h === 'number' && Number.isFinite(quote.change24h)
              ? Number(quote.change24h.toFixed(2))
              : undefined;
          setReport((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              livePrice: quote.price,
              change24hPct: nextChg !== undefined ? nextChg : prev.change24hPct
            };
          });
        }
      }
    });
    return () => unsub();
  }, [selectedAsset]);

  // Auto Refresh Countdown Timer
  useEffect(() => {
    const timer = setInterval(() => {
      setAutoRefreshCountdown((prev) => {
        if (prev <= 1) {
          loadReport(selectedAsset, false);
          return 10;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedAsset, loadReport]);

  // Initialize Lightweight-Charts
  useEffect(() => {
    if (!chartContainerRef.current) return;

    if (chartInstanceRef.current) {
      chartInstanceRef.current.remove();
      chartInstanceRef.current = null;
    }

    const container = chartContainerRef.current;
    const chart = createChart(container, {
      width: container.clientWidth || 800,
      height: 480,
      layout: {
        background: { type: ColorType.Solid, color: '#070b14' },
        textColor: '#94a3b8',
        fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        fontSize: 12
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)', style: LineStyle.Dotted },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)', style: LineStyle.Dotted }
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#38bdf8', width: 1, style: LineStyle.Dashed },
        horzLine: { color: '#38bdf8', width: 1, style: LineStyle.Dashed }
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        scaleMargins: { top: 0.08, bottom: 0.22 }
      }
    });

    chartInstanceRef.current = chart;

    // Candlestick Series
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderUpColor: '#10b981',
      borderDownColor: '#ef4444',
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444'
    });
    candleSeriesRef.current = candleSeries;

    // Volume Series
    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: '#26a69a',
      priceFormat: { type: 'volume' },
      priceScaleId: ''
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 }
    });
    volumeSeriesRef.current = volumeSeries;

    // EMA Series Lines
    const ema20 = chart.addSeries(LineSeries, {
      color: '#eab308',
      lineWidth: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });
    ema20SeriesRef.current = ema20;

    const ema50 = chart.addSeries(LineSeries, {
      color: '#06b6d4',
      lineWidth: 2,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });
    ema50SeriesRef.current = ema50;

    const ema100 = chart.addSeries(LineSeries, {
      color: '#a855f7',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });
    ema100SeriesRef.current = ema100;

    const ema200 = chart.addSeries(LineSeries, {
      color: '#3b82f6',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });
    ema200SeriesRef.current = ema200;

    // VWAP Line
    const vwapLine = chart.addSeries(LineSeries, {
      color: '#ec4899',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      crosshairMarkerVisible: false
    });
    vwapSeriesRef.current = vwapLine;

    const handleResize = () => {
      if (chartContainerRef.current && chartInstanceRef.current) {
        chartInstanceRef.current.applyOptions({
          width: chartContainerRef.current.clientWidth
        });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
    };
  }, []);

  // Update Chart Data & Overlays when Report or Toggles change
  useEffect(() => {
    if (!report || !candleSeriesRef.current || !volumeSeriesRef.current) return;

    const candles = report.chartCandles;
    if (!candles || candles.length === 0) return;

    candleSeriesRef.current.setData(candles as any);

    const volData = candles.map((c) => ({
      time: c.time as any,
      value: c.volume || 100,
      color: c.close >= c.open ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'
    }));
    volumeSeriesRef.current.setData(volData);

    // EMAs
    if (showEmas) {
      ema20SeriesRef.current?.setData(report.chartOverlays.ema20 as any);
      ema50SeriesRef.current?.setData(report.chartOverlays.ema50 as any);
      ema100SeriesRef.current?.setData(report.chartOverlays.ema100 as any);
      ema200SeriesRef.current?.setData(report.chartOverlays.ema200 as any);
    } else {
      ema20SeriesRef.current?.setData([]);
      ema50SeriesRef.current?.setData([]);
      ema100SeriesRef.current?.setData([]);
      ema200SeriesRef.current?.setData([]);
    }

    // VWAP
    if (showVwap && report.indicatorsByTf[selectedTf]) {
      const vwapVal = report.indicatorsByTf[selectedTf].vwap;
      const vwapData = candles.map((c) => ({ time: c.time as any, value: vwapVal }));
      vwapSeriesRef.current?.setData(vwapData);
    } else {
      vwapSeriesRef.current?.setData([]);
    }

    // Markers for Swings and BOS/CHoCH
    if (showSwings && report.chartOverlays.markers.length > 0) {
      createSeriesMarkers(candleSeriesRef.current, report.chartOverlays.markers as any);
    } else {
      createSeriesMarkers(candleSeriesRef.current, []);
    }

    // Clear previous Price Lines
    for (const pl of priceLinesRef.current) {
      try {
        candleSeriesRef.current.removePriceLine(pl);
      } catch (_e) {
        // ignore
      }
    }
    priceLinesRef.current = [];

    // Add Trade Plan Price Lines
    if (showTradePlan && report.activeTrade && report.activeTrade.direction !== 'WAIT') {
      const tr = report.activeTrade;

      // Stop Loss
      const slLine = candleSeriesRef.current.createPriceLine({
        price: tr.stopLoss,
        color: '#ef4444',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'SL'
      });
      priceLinesRef.current.push(slLine);

      // Entry
      const entryLine = candleSeriesRef.current.createPriceLine({
        price: tr.entryZone.high,
        color: '#38bdf8',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: 'ENTRY'
      });
      priceLinesRef.current.push(entryLine);

      // TP1
      const tp1Line = candleSeriesRef.current.createPriceLine({
        price: tr.tp1,
        color: '#10b981',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'TP1 (1.5R)'
      });
      priceLinesRef.current.push(tp1Line);

      // TP2
      const tp2Line = candleSeriesRef.current.createPriceLine({
        price: tr.tp2,
        color: '#22c55e',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'TP2 (2.5R)'
      });
      priceLinesRef.current.push(tp2Line);
    }

    // Add Order Blocks as lines if enabled
    if (showOrderBlocks && report.chartOverlays.orderBlocks.length > 0) {
      for (const ob of report.chartOverlays.orderBlocks) {
        const obLine = candleSeriesRef.current.createPriceLine({
          price: ob.high,
          color: ob.type === 'BULLISH_DEMAND' ? '#10b981' : '#f43f5e',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: false,
          title: ob.label
        });
        priceLinesRef.current.push(obLine);
      }
    }

    chartInstanceRef.current?.timeScale().fitContent();
  }, [report, showEmas, showOrderBlocks, showSwings, showTradePlan, showVwap, selectedTf]);

  const handleCopySummary = () => {
    if (!report) return;
    const safeLive = typeof report.livePrice === 'number' && Number.isFinite(report.livePrice) ? report.livePrice : 0;
    const safeChg = typeof report.change24hPct === 'number' && Number.isFinite(report.change24hPct) ? report.change24hPct : 0;
    const text = `AI TREND INTELLIGENCE 2.0 REPORT | ${report.asset} (${report.config.name})
LIVE PRICE: $${safeLive.toLocaleString()} (${safeChg >= 0 ? '+' : ''}${safeChg.toFixed(2)}%)
DOMINANT VERDICT: ${report.dominantVerdict} | REGIME: ${report.dominantRegime} | MOVE: ${report.currentMoveClassification}
TREND STRENGTH SCORE: ${report.trendStrength.totalScore}/100 (${report.trendStrength.band})
REVERSAL RISK: ${report.reversalRisk.level} (Score: ${report.reversalRisk.score})
TRADE SETUP: ${report.activeTrade.direction} from $${report.activeTrade.entryZone.low} - $${report.activeTrade.entryZone.high} | SL $${report.activeTrade.stopLoss} | TP1 $${report.activeTrade.tp1} | TP2 $${report.activeTrade.tp2} (R:R ${report.activeTrade.rr2})
INVALIDATION: $${report.criticalLevels.invalidation}
DESK SUMMARY:
${langMode === 'hinglish' ? report.explanation.hinglishSummary : report.explanation.englishSummary}`;
    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const activeInd = report?.indicatorsByTf[selectedTf];
  const ind4h = report?.indicatorsByTf['4H'];

  return (
    <div style={{ backgroundColor: '#050811', color: '#e2e8f0', minHeight: '100vh', padding: '16px 20px', fontFamily: '"IBM Plex Sans", system-ui, sans-serif' }}>

      {/* ── TOP HEADER / ASSET SELECTOR & FEED STATUS ── */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(10, 15, 30, 0.98))',
        border: '1px solid rgba(56, 189, 248, 0.25)',
        borderRadius: '14px',
        padding: '16px 20px',
        marginBottom: '16px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        boxShadow: '0 8px 30px rgba(0,0,0,0.5)'
      }}>
        {/* Brand & Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, #0284c7, #2563eb)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            boxShadow: '0 0 20px rgba(2, 132, 199, 0.5)'
          }}>
            <Activity size={26} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '19px', fontWeight: '800', color: '#f8fafc', letterSpacing: '0.6px' }}>
                AI TREND INTELLIGENCE ENGINE 2.0
              </span>
              <span style={{
                background: 'rgba(56, 189, 248, 0.15)',
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                padding: '3px 8px',
                borderRadius: '6px',
                fontSize: '11px',
                fontWeight: '700'
              }}>
                INSTITUTIONAL GRADE
              </span>
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '2px' }}>
              Multi-Asset SMC Trend Analysis • 4H Directional Bias Arbiter • 15M Precision Entry Engine
            </div>
          </div>
        </div>

        {/* Live Feed Status & Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* Connection Status Pill */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'rgba(15, 23, 42, 0.8)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            padding: '6px 12px',
            borderRadius: '8px',
            fontSize: '12px'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: report?.feedStatus === 'LIVE' ? '#22c55e' : report?.feedStatus === 'DELAYED' ? '#f59e0b' : '#ef4444',
              boxShadow: report?.feedStatus === 'LIVE' ? '0 0 8px #22c55e' : 'none'
            }} />
            <span style={{ fontWeight: '700', color: report?.feedStatus === 'LIVE' ? '#22c55e' : report?.feedStatus === 'DELAYED' ? '#f59e0b' : '#ef4444' }}>
              {report?.feedStatus || 'SYNCING'}
            </span>
            <span style={{ color: '#64748b' }}>•</span>
            <span style={{ color: '#cbd5e1', fontSize: '11px' }}>{report?.feedSource || 'Data Feed'}</span>
          </div>

          {/* Language Toggle */}
          <div style={{ display: 'flex', background: '#0f172a', borderRadius: '8px', padding: '2px', border: '1px solid rgba(255,255,255,0.08)' }}>
            <button
              onClick={() => setLangMode('hinglish')}
              style={{
                background: langMode === 'hinglish' ? '#0284c7' : 'transparent',
                color: langMode === 'hinglish' ? '#fff' : '#94a3b8',
                border: 'none',
                borderRadius: '6px',
                padding: '5px 10px',
                fontSize: '11px',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              Hinglish
            </button>
            <button
              onClick={() => setLangMode('english')}
              style={{
                background: langMode === 'english' ? '#0284c7' : 'transparent',
                color: langMode === 'english' ? '#fff' : '#94a3b8',
                border: 'none',
                borderRadius: '6px',
                padding: '5px 10px',
                fontSize: '11px',
                fontWeight: '700',
                cursor: 'pointer'
              }}
            >
              English
            </button>
          </div>

          {/* Copy Summary Button */}
          <button
            onClick={handleCopySummary}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              color: '#38bdf8',
              borderRadius: '8px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {copiedSummary ? <Check size={14} /> : <Copy size={14} />}
            {copiedSummary ? 'Copied' : 'Desk Copy'}
          </button>

          {/* Manual Refresh */}
          <button
            onClick={() => loadReport(selectedAsset, true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#1e293b',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#f8fafc',
              borderRadius: '8px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            {autoRefreshCountdown}s
          </button>
        </div>
      </div>

      {/* ── 5 ASSET SELECTOR PILLS WITH LIVE QUOTES ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        gap: '12px',
        marginBottom: '16px'
      }}>
        {ASSET_KEYS.map((key) => {
          const cfg = TREND_ASSETS[key];
          const isSelected = selectedAsset === key;
          const liveQ = sharedQuoteStore.getQuote(cfg.deeeprSymbol);
          const rawP = (isSelected && report) ? report.livePrice : (liveQ?.price && liveQ.price > 0 ? liveQ.price : (key === 'BTC' ? 64368 : key === 'ETH' ? 1817.5 : key === 'XAUUSD' ? 3863 : key === 'XAGUSD' ? 47.8 : 71.5));
          const rawChg = (isSelected && report) ? report.change24hPct : (liveQ?.change24h ?? 0);
          const p = typeof rawP === 'number' && Number.isFinite(rawP) ? rawP : 0;
          const chg = typeof rawChg === 'number' && Number.isFinite(rawChg) ? rawChg : 0;
          const isPos = chg >= 0;

          return (
            <div
              key={key}
              onClick={() => setSelectedAsset(key)}
              style={{
                background: isSelected
                  ? 'linear-gradient(135deg, rgba(2, 132, 199, 0.25), rgba(15, 23, 42, 0.95))'
                  : '#0b111e',
                border: isSelected
                  ? '2px solid #38bdf8'
                  : '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '12px',
                padding: '12px 14px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: isSelected ? '0 0 18px rgba(56, 189, 248, 0.25)' : 'none'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '14px', fontWeight: '800', color: isSelected ? '#38bdf8' : '#f8fafc' }}>
                  {cfg.name}
                </span>
                <span style={{
                  fontSize: '10px',
                  fontWeight: '700',
                  color: isPos ? '#22c55e' : '#ef4444',
                  background: isPos ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                  padding: '2px 6px',
                  borderRadius: '4px'
                }}>
                  {isPos ? '+' : ''}{chg.toFixed(2)}%
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '6px' }}>
                <span style={{ fontSize: '18px', fontWeight: '900', fontFamily: 'monospace', color: '#ffffff' }}>
                  ${p.toLocaleString(undefined, { minimumFractionDigits: cfg.decimals, maximumFractionDigits: cfg.decimals })}
                </span>
                <span style={{ fontSize: '11px', color: '#64748b' }}>
                  {cfg.quotePair}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── MAIN WORKSPACE: CENTER CHART & RIGHT INTELLIGENCE PANEL ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.85fr) minmax(360px, 1.15fr)',
        gap: '16px',
        marginBottom: '16px'
      }}>

        {/* ── CENTER WORKSPACE: INTERACTIVE CHART ── */}
        <div style={{
          background: '#090d18',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '14px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column'
        }}>
          {/* Chart Header Bar: Timeframes & Overlays */}
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            marginBottom: '12px'
          }}>
            {/* Timeframe Buttons */}
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: '#94a3b8', marginRight: '4px', fontWeight: '600' }}>
                TIMEFRAME:
              </span>
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setSelectedTf(tf)}
                  style={{
                    background: selectedTf === tf ? '#0284c7' : 'rgba(255, 255, 255, 0.05)',
                    color: selectedTf === tf ? '#fff' : '#cbd5e1',
                    border: selectedTf === tf ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.06)',
                    borderRadius: '6px',
                    padding: '5px 10px',
                    fontSize: '11px',
                    fontWeight: '800',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  {tf}
                  {tf === '4H' && <span style={{ fontSize: '9px', background: 'rgba(0,0,0,0.3)', padding: '1px 3px', borderRadius: '3px', color: '#fef08a' }}>BIAS</span>}
                  {tf === '15M' && <span style={{ fontSize: '9px', background: 'rgba(0,0,0,0.3)', padding: '1px 3px', borderRadius: '3px', color: '#a7f3d0' }}>ENTRY</span>}
                </button>
              ))}
            </div>

            {/* Chart Overlay Toggles */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                onClick={() => setShowEmas(!showEmas)}
                style={{
                  background: showEmas ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  color: showEmas ? '#38bdf8' : '#64748b',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                EMAs 20/50/100/200
              </button>
              <button
                onClick={() => setShowOrderBlocks(!showOrderBlocks)}
                style={{
                  background: showOrderBlocks ? 'rgba(34, 197, 94, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  color: showOrderBlocks ? '#22c55e' : '#64748b',
                  border: '1px solid rgba(34, 197, 94, 0.3)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                SMC Order Blocks
              </button>
              <button
                onClick={() => setShowSwings(!showSwings)}
                style={{
                  background: showSwings ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  color: showSwings ? '#f59e0b' : '#64748b',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                BOS / CHoCH
              </button>
              <button
                onClick={() => setShowTradePlan(!showTradePlan)}
                style={{
                  background: showTradePlan ? 'rgba(168, 85, 247, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  color: showTradePlan ? '#a855f7' : '#64748b',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                SL / TP Zones
              </button>
              <button
                onClick={() => setShowVwap(!showVwap)}
                style={{
                  background: showVwap ? 'rgba(236, 72, 153, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                  color: showVwap ? '#ec4899' : '#64748b',
                  border: '1px solid rgba(236, 72, 153, 0.3)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                VWAP
              </button>
            </div>
          </div>

          {/* Interactive Chart Container */}
          <div
            ref={chartContainerRef}
            style={{
              width: '100%',
              height: '480px',
              position: 'relative',
              borderRadius: '10px',
              overflow: 'hidden',
              backgroundColor: '#070b14'
            }}
          />

          {/* Chart Quick Stats Strip */}
          {activeInd && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
              gap: '10px',
              marginTop: '12px',
              padding: '10px 14px',
              background: '#070b14',
              borderRadius: '10px',
              fontSize: '11px',
              border: '1px solid rgba(255, 255, 255, 0.05)'
            }}>
              <div>
                <span style={{ color: '#64748b' }}>EMA 20 / 50:</span>{' '}
                <span style={{ fontWeight: '700', color: activeInd.ema20 > activeInd.ema50 ? '#22c55e' : '#ef4444' }}>
                  ${activeInd.ema20} / ${activeInd.ema50}
                </span>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>ADX (14):</span>{' '}
                <span style={{ fontWeight: '700', color: activeInd.adx.isTrending ? '#38bdf8' : '#94a3b8' }}>
                  {activeInd.adx.adx} ({activeInd.adx.strength})
                </span>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>RSI (14):</span>{' '}
                <span style={{ fontWeight: '700', color: activeInd.rsi14 >= 70 ? '#f59e0b' : activeInd.rsi14 <= 30 ? '#38bdf8' : '#cbd5e1' }}>
                  {activeInd.rsi14} ({activeInd.rsiState})
                </span>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>ATR (14):</span>{' '}
                <span style={{ fontWeight: '700', color: '#cbd5e1' }}>
                  ${activeInd.atr14}
                </span>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>Volume Ratio:</span>{' '}
                <span style={{ fontWeight: '700', color: activeInd.volume.ratio >= 1.2 ? '#22c55e' : '#cbd5e1' }}>
                  {activeInd.volume.ratio}x SMA20
                </span>
              </div>
              <div>
                <span style={{ color: '#64748b' }}>POC (Value Area):</span>{' '}
                <span style={{ fontWeight: '700', color: '#f59e0b' }}>
                  ${activeInd.volumeProfile.poc}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT INTELLIGENCE PANEL ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

          {/* Card 1: Dominant AI Trend Verdict */}
          <div style={{
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(9, 13, 24, 0.95))',
            border: '1px solid rgba(56, 189, 248, 0.25)',
            borderRadius: '12px',
            padding: '16px',
            boxShadow: '0 4px 20px rgba(0,0,0,0.3)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '11px', fontWeight: '700', color: '#94a3b8', letterSpacing: '0.5px' }}>
                DOMINANT AI VERDICT (ONE ARBITER)
              </span>
              <span style={{ fontSize: '11px', color: '#64748b' }}>
                4H Arbiter
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
              <div style={{
                fontSize: '22px',
                fontWeight: '900',
                padding: '6px 16px',
                borderRadius: '8px',
                letterSpacing: '0.8px',
                background: report?.dominantVerdict === 'BULLISH'
                  ? 'rgba(34, 197, 94, 0.2)'
                  : report?.dominantVerdict === 'BEARISH'
                  ? 'rgba(239, 68, 68, 0.2)'
                  : 'rgba(245, 158, 11, 0.2)',
                color: report?.dominantVerdict === 'BULLISH'
                  ? '#22c55e'
                  : report?.dominantVerdict === 'BEARISH'
                  ? '#ef4444'
                  : '#f59e0b',
                border: report?.dominantVerdict === 'BULLISH'
                  ? '1px solid #22c55e'
                  : report?.dominantVerdict === 'BEARISH'
                  ? '1px solid #ef4444'
                  : '1px solid #f59e0b'
              }}>
                {report?.dominantVerdict || 'EVALUATING'}
              </div>
              <div>
                <div style={{ fontSize: '13px', fontWeight: '800', color: '#f8fafc' }}>
                  {report?.dominantRegime?.replace('_', ' ') || 'REGIME'}
                </div>
                <div style={{ fontSize: '11px', color: '#38bdf8', fontWeight: '600' }}>
                  Move: {report?.currentMoveClassification?.replace('_', ' ') || 'ANALYZING'}
                </div>
              </div>
            </div>

            <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.5', background: 'rgba(0,0,0,0.25)', padding: '10px 12px', borderRadius: '8px' }}>
              {langMode === 'hinglish' ? report?.explanation.hinglishSummary : report?.explanation.englishSummary}
            </div>
          </div>

          {/* Card 2: Trend Strength Score (0-100 Gauge) */}
          <div style={{
            background: '#0d1322',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '12px',
            padding: '16px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: '700', color: '#94a3b8' }}>
                TREND STRENGTH SCORE (0–100)
              </span>
              <span style={{
                fontSize: '12px',
                fontWeight: '800',
                color: (report?.trendStrength.totalScore || 0) >= 70 ? '#22c55e' : (report?.trendStrength.totalScore || 0) >= 45 ? '#38bdf8' : '#f59e0b'
              }}>
                {report?.trendStrength.band || 'Moderate'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }}>
              <span style={{ fontSize: '32px', fontWeight: '900', color: '#f8fafc', fontFamily: 'monospace' }}>
                {report?.trendStrength.totalScore ?? 0}
              </span>
              <span style={{ fontSize: '14px', color: '#64748b' }}>/ 100</span>
            </div>

            {/* Progress Bar */}
            <div style={{ width: '100%', height: '8px', background: '#1e293b', borderRadius: '4px', overflow: 'hidden', marginBottom: '12px' }}>
              <div style={{
                width: `${report?.trendStrength.totalScore || 0}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #38bdf8, #22c55e)',
                transition: 'width 0.4s ease'
              }} />
            </div>

            {/* 6-Factor Transparent Breakdown */}
            {report?.trendStrength.components && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>Structure:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.marketStructure}/20</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>EMAs Stack:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.emaAlignment}/20</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>ADX Trend:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.adxStrength}/15</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>Momentum:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.momentum}/15</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>Volume:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.volumeParticipation}/15</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                  <span>MTF Sync:</span>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>{report.trendStrength.components.mtfAgreement}/15</span>
                </div>
              </div>
            )}
            <div style={{ fontSize: '10px', color: '#64748b', marginTop: '8px', fontStyle: 'italic' }}>
              Note: This score evaluates trend strength and structure alignment, not a guaranteed win rate.
            </div>
          </div>

          {/* Card 3: Active Trend Trade Setup */}
          {report?.activeTrade && (
            <div style={{
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.4), rgba(15, 23, 42, 0.9))',
              border: report.activeTrade.direction === 'LONG'
                ? '1px solid rgba(34, 197, 94, 0.35)'
                : report.activeTrade.direction === 'SHORT'
                ? '1px solid rgba(239, 68, 68, 0.35)'
                : '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '12px',
              padding: '16px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '12px', fontWeight: '800', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Target size={16} color="#38bdf8" />
                  TREND TRADE SETUP
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: '800',
                  padding: '3px 8px',
                  borderRadius: '6px',
                  background: report.activeTrade.direction === 'LONG' ? 'rgba(34,197,94,0.2)' : report.activeTrade.direction === 'SHORT' ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.2)',
                  color: report.activeTrade.direction === 'LONG' ? '#22c55e' : report.activeTrade.direction === 'SHORT' ? '#ef4444' : '#f59e0b'
                }}>
                  {report.activeTrade.direction} ({report.activeTrade.status})
                </span>
              </div>

              {report.activeTrade.direction !== 'WAIT' ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px', fontSize: '12px' }}>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: '8px', borderRadius: '6px' }}>
                      <span style={{ color: '#64748b', display: 'block', fontSize: '10px' }}>PLANNED ENTRY ZONE</span>
                      <span style={{ fontWeight: '800', color: '#38bdf8', fontFamily: 'monospace' }}>
                        ${report.activeTrade.entryZone.low} - ${report.activeTrade.entryZone.high}
                      </span>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.3)', padding: '8px', borderRadius: '6px' }}>
                      <span style={{ color: '#64748b', display: 'block', fontSize: '10px' }}>STOP LOSS (STRUCTURAL)</span>
                      <span style={{ fontWeight: '800', color: '#ef4444', fontFamily: 'monospace' }}>
                        ${report.activeTrade.stopLoss}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '10px', fontSize: '11px' }}>
                    <div style={{ background: 'rgba(0,0,0,0.2)', padding: '6px', borderRadius: '6px' }}>
                      <span style={{ color: '#64748b', fontSize: '9px', display: 'block' }}>TP1 (1.5R)</span>
                      <span style={{ fontWeight: '700', color: '#10b981', fontFamily: 'monospace' }}>${report.activeTrade.tp1}</span>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.2)', padding: '6px', borderRadius: '6px' }}>
                      <span style={{ color: '#64748b', fontSize: '9px', display: 'block' }}>TP2 (2.5R)</span>
                      <span style={{ fontWeight: '700', color: '#22c55e', fontFamily: 'monospace' }}>${report.activeTrade.tp2}</span>
                    </div>
                    <div style={{ background: 'rgba(0,0,0,0.2)', padding: '6px', borderRadius: '6px' }}>
                      <span style={{ color: '#64748b', fontSize: '9px', display: 'block' }}>TP3 (3.8R)</span>
                      <span style={{ fontWeight: '700', color: '#4ade80', fontFamily: 'monospace' }}>${report.activeTrade.tp3}</span>
                    </div>
                  </div>

                  <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                    <span style={{ fontWeight: '700', color: '#cbd5e1' }}>Trigger Needed:</span> {report.activeTrade.entryTriggerRequired}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '12px', color: '#94a3b8', padding: '8px 0' }}>
                  {report.activeTrade.reason}
                </div>
              )}
            </div>
          )}

          {/* Card 4: Reversal Risk & Critical Structural Levels */}
          <div style={{
            background: '#0d1322',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '12px',
            padding: '16px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '12px', fontWeight: '800', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShieldAlert size={16} color={report?.reversalRisk.level === 'HIGH' ? '#ef4444' : report?.reversalRisk.level === 'MEDIUM' ? '#f59e0b' : '#22c55e'} />
                REVERSAL RISK & CRITICAL LEVELS
              </span>
              <span style={{
                fontSize: '11px',
                fontWeight: '800',
                color: report?.reversalRisk.level === 'HIGH' ? '#ef4444' : report?.reversalRisk.level === 'MEDIUM' ? '#f59e0b' : '#22c55e'
              }}>
                {report?.reversalRisk.level || 'LOW'} RISK ({report?.reversalRisk.score || 0}/100)
              </span>
            </div>

            {/* Critical Levels Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px', marginBottom: '10px' }}>
              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                <span style={{ color: '#64748b', display: 'block' }}>Pivot Level</span>
                <span style={{ fontWeight: '700', color: '#f8fafc', fontFamily: 'monospace' }}>${report?.criticalLevels.pivot}</span>
              </div>
              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                <span style={{ color: '#64748b', display: 'block' }}>Point of Control</span>
                <span style={{ fontWeight: '700', color: '#f59e0b', fontFamily: 'monospace' }}>${report?.criticalLevels.poc}</span>
              </div>
              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                <span style={{ color: '#64748b', display: 'block' }}>Nearest Resistance</span>
                <span style={{ fontWeight: '700', color: '#ef4444', fontFamily: 'monospace' }}>${report?.criticalLevels.nearestResistance}</span>
              </div>
              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                <span style={{ color: '#64748b', display: 'block' }}>Nearest Support</span>
                <span style={{ fontWeight: '700', color: '#22c55e', fontFamily: 'monospace' }}>${report?.criticalLevels.nearestSupport}</span>
              </div>
            </div>

            {/* Invalidation banner */}
            <div style={{
              background: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '6px',
              padding: '8px 10px',
              fontSize: '11px',
              color: '#fca5a5'
            }}>
              <span style={{ fontWeight: '700', color: '#ef4444' }}>Trend Invalidation:</span> {report?.explanation.invalidationCondition}
            </div>
          </div>

        </div>
      </div>

      {/* ── BOTTOM ANALYTICS PANEL: MULTI-TIMEFRAME TREND MATRIX ── */}
      <div style={{
        background: '#090d18',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '14px',
        padding: '16px 20px',
        marginBottom: '16px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '800', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Layers size={18} color="#38bdf8" />
              MULTI-TIMEFRAME TREND MATRIX (1D • 4H • 1H • 15M • 5M)
            </h3>
            <span style={{ fontSize: '11px', color: '#94a3b8' }}>
              Click any row to switch active chart timeframe • 4H establishes primary directional bias
            </span>
          </div>
          <span style={{ fontSize: '11px', color: '#64748b' }}>
            Closed Candle Confirmations Active
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)', color: '#94a3b8', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px' }}>Timeframe</th>
                <th style={{ padding: '10px 12px' }}>Direction</th>
                <th style={{ padding: '10px 12px' }}>Regime</th>
                <th style={{ padding: '10px 12px' }}>Strength</th>
                <th style={{ padding: '10px 12px' }}>Market Structure</th>
                <th style={{ padding: '10px 12px' }}>Momentum</th>
                <th style={{ padding: '10px 12px' }}>Volume</th>
                <th style={{ padding: '10px 12px' }}>EMA 20 / 50</th>
                <th style={{ padding: '10px 12px' }}>Invalidation</th>
              </tr>
            </thead>
            <tbody>
              {report && TIMEFRAMES.map((tf) => {
                const r = report.matrix[tf];
                if (!r) return null;
                const isSelected = selectedTf === tf;
                const isBull = r.direction === 'BULLISH';
                const isBear = r.direction === 'BEARISH';

                return (
                  <tr
                    key={tf}
                    onClick={() => setSelectedTf(tf)}
                    style={{
                      borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                      background: isSelected ? 'rgba(56, 189, 248, 0.12)' : 'transparent',
                      cursor: 'pointer',
                      transition: 'background 0.1s ease'
                    }}
                  >
                    <td style={{ padding: '12px', fontWeight: '800', color: isSelected ? '#38bdf8' : '#f8fafc' }}>
                      {tf} {tf === '4H' && <span style={{ fontSize: '10px', color: '#fef08a' }}>(Primary)</span>}
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span style={{
                        padding: '3px 8px',
                        borderRadius: '4px',
                        fontWeight: '800',
                        fontSize: '11px',
                        background: isBull ? 'rgba(34, 197, 94, 0.15)' : isBear ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                        color: isBull ? '#22c55e' : isBear ? '#ef4444' : '#f59e0b'
                      }}>
                        {r.direction}
                      </span>
                    </td>
                    <td style={{ padding: '12px', fontWeight: '600', color: '#cbd5e1' }}>
                      {r.regime.replace('_', ' ')}
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span style={{ fontWeight: '800', color: '#f8fafc', fontFamily: 'monospace' }}>{r.strengthScore}</span>
                      <span style={{ fontSize: '11px', color: '#64748b', marginLeft: '4px' }}>({r.strengthBand})</span>
                    </td>
                    <td style={{ padding: '12px', color: '#cbd5e1' }}>
                      {r.structure}
                    </td>
                    <td style={{ padding: '12px', color: '#94a3b8' }}>
                      {r.momentum}
                    </td>
                    <td style={{ padding: '12px', color: '#94a3b8' }}>
                      {r.volumeConfirmation}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'monospace', color: r.ema20 >= r.ema50 ? '#22c55e' : '#ef4444' }}>
                      ${r.ema20} / ${r.ema50}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'monospace', color: '#ef4444' }}>
                      ${r.invalidationLevel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── 6-POINT AUDIT EXPLANATION & TREND AUDIT LOG ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 1fr)',
        gap: '16px',
        marginBottom: '20px'
      }}>
        {/* Left: 6-Point Institutional Audit Explanation */}
        <div style={{
          background: '#090d18',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '14px',
          padding: '16px 20px'
        }}>
          <h4 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: '800', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Compass size={18} color="#38bdf8" />
            INSTITUTIONAL AI DESK AUDIT (6-POINT EVIDENCE)
          </h4>

          {report?.explanation && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}>
              <div>
                <span style={{ fontWeight: '800', color: '#38bdf8' }}>1. Why This Trend Exists:</span>{' '}
                <span style={{ color: '#cbd5e1' }}>{report.explanation.whyItExists}</span>
              </div>
              <div>
                <span style={{ fontWeight: '800', color: '#38bdf8' }}>2. Confirming Timeframes:</span>{' '}
                <span style={{ color: '#cbd5e1' }}>{report.explanation.confirmingTimeframes.join(', ')}</span>
              </div>
              <div>
                <span style={{ fontWeight: '800', color: '#38bdf8' }}>3. Supporting Technical Factors:</span>
                <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#94a3b8' }}>
                  {report.explanation.supportingFactors.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
              <div>
                <span style={{ fontWeight: '800', color: '#38bdf8' }}>4. Contradictions & Risks:</span>
                <ul style={{ margin: '4px 0 0 16px', padding: 0, color: '#fca5a5' }}>
                  {report.explanation.contradictionsAndRisks.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
              <div>
                <span style={{ fontWeight: '800', color: '#38bdf8' }}>5. Upcoming Levels to Watch:</span>{' '}
                <span style={{ color: '#cbd5e1' }}>{report.explanation.upcomingLevelsToWatch.join(' • ')}</span>
              </div>
              <div>
                <span style={{ fontWeight: '800', color: '#ef4444' }}>6. Invalidation Condition:</span>{' '}
                <span style={{ color: '#fca5a5' }}>{report.explanation.invalidationCondition}</span>
              </div>
            </div>
          )}
        </div>

        {/* Right: Trend Change History Log */}
        <div style={{
          background: '#090d18',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '14px',
          padding: '16px 20px'
        }}>
          <h4 style={{ margin: '0 0 12px 0', fontSize: '15px', fontWeight: '800', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={18} color="#38bdf8" />
            TREND TRANSITION & AUDIT LOG
          </h4>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {report?.trendHistoryLog && report.trendHistoryLog.map((log, idx) => (
              <div
                key={idx}
                style={{
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px'
                }}
              >
                <span style={{
                  fontSize: '10px',
                  fontFamily: 'monospace',
                  background: 'rgba(56, 189, 248, 0.15)',
                  color: '#38bdf8',
                  padding: '2px 6px',
                  borderRadius: '4px'
                }}>
                  {log.timestamp}
                </span>
                <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
                  <span style={{ fontWeight: '700', color: '#f8fafc' }}>[{log.timeframe}]</span> {log.event}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

    </div>
  );
};

export default TrendAnalysisView;
