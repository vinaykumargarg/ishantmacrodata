import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  LineStyle,
  Time,
} from 'lightweight-charts';
import {
  AlignJustify,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  DeeeprTimeframe,
  formatAssetPrice,
  InstitutionalZone,
  MasterDecisionPacket,
  OhlcCandle,
} from '../../services/deeepr2/types';

interface Props {
  symbol: DeeeprAssetSymbol;
  timeframe: DeeeprTimeframe;
  candles: OhlcCandle[];
  decision: MasterDecisionPacket | null;
  clearChartMode: boolean;
  onToggleClearChart: () => void;
}

interface OverlayBox {
  id: string;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  fill: string;
  stroke: string;
  label: string;
  labelColor: string;
}

interface OverlayLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  dashed: boolean;
  label: string;
  labelX: number;
  labelY: number;
}

export const Deeepr2ChartWorkspace: React.FC<Props> = ({
  symbol,
  timeframe,
  candles,
  decision,
  clearChartMode,
  onToggleClearChart,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const priceLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']>>>([]);

  const [showTrendlines, setShowTrendlines] = useState(true);
  const [showSrLevels, setShowSrLevels] = useState(true);
  const [showSmcBoxes, setShowSmcBoxes] = useState(true);
  const [showTradeZoneBox, setShowTradeZoneBox] = useState(true);
  const [overlayBoxes, setOverlayBoxes] = useState<OverlayBox[]>([]);
  const [overlayLines, setOverlayLines] = useState<OverlayLine[]>([]);
  const [crosshairBar, setCrosshairBar] = useState<OhlcCandle | null>(null);
  const [chartDims, setChartDims] = useState({ w: 800, h: 520 });

  const spec = DEEEPR_ASSET_SPECS[symbol];

  const recomputeOverlays = useCallback(() => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series || clearChartMode || candles.length < 5) {
      setOverlayBoxes([]);
      setOverlayLines([]);
      return;
    }

    const timeScale = chart.timeScale();
    const chartWidth = chartDims.w;
    const boxes: OverlayBox[] = [];
    const lines: OverlayLine[] = [];

    const firstTime = candles[0].time as Time;
    const lastTime = candles[candles.length - 1].time as Time;
    const lastBarX = timeScale.timeToCoordinate(lastTime) ?? chartWidth - 70;
    const rightEdgeX = Math.max(lastBarX + 60, chartWidth - 68);

    // 1. Shaded SMC Zones (top 5 active non-contested zones on current TF & 1H/4H)
    if (showSmcBoxes && decision) {
      const execZones: InstitutionalZone[] =
        decision.smcReport.byTimeframe[timeframe]?.zones.slice(0, 4) ?? [];
      for (const z of execZones) {
        const yTop = series.priceToCoordinate(z.upper);
        const yBot = series.priceToCoordinate(z.lower);
        if (yTop === null || yBot === null) continue;
        const startT = Math.max(z.createdAt, Number(firstTime)) as Time;
        const startX = timeScale.timeToCoordinate(startT) ?? Math.max(40, lastBarX - 180);
        const x1 = Math.max(0, Math.min(startX, rightEdgeX - 24));
        const top = Math.min(yTop, yBot);
        const bottom = Math.max(yTop, yBot);
        if (bottom - top < 2) continue;

        const isBull = z.bias === 'BULLISH';
        boxes.push({
          id: `smc-${z.id}`,
          x1,
          x2: rightEdgeX,
          y1: top,
          y2: bottom,
          fill: isBull ? 'rgba(16, 185, 129, 0.08)' : 'rgba(244, 63, 94, 0.08)',
          stroke: isBull ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)',
          label: `${z.label} (${z.strength})`,
          labelColor: isBull ? '#34d399' : '#fb7185',
        });
      }
    }

    // 2. Trendlines (Ascending Support & Descending Resistance)
    if (showTrendlines && decision?.smcReport.trendlines) {
      for (const tl of decision.smcReport.trendlines) {
        const x1 = timeScale.timeToCoordinate(tl.startTime as Time);
        const y1 = series.priceToCoordinate(tl.startPrice);
        const x2 = timeScale.timeToCoordinate(tl.endTime as Time) ?? rightEdgeX;
        const y2 = series.priceToCoordinate(tl.endPrice);
        if (x1 === null || y1 === null || y2 === null) continue;

        const isSupport = tl.kind === 'SUPPORT_ASCENDING';
        const strokeColor = isSupport ? '#38bdf8' : '#f43f5e';

        lines.push({
          id: tl.id,
          x1: Math.max(10, x1),
          y1,
          x2: Math.max(x1 + 30, Math.min(x2, rightEdgeX)),
          y2,
          stroke: strokeColor,
          strokeWidth: tl.broken ? 1 : 2,
          dashed: tl.broken,
          label: tl.label,
          labelX: Math.max(30, Math.min(x2 - 120, chartWidth - 140)),
          labelY: y2 - 6,
        });
      }
    }

    // 3. Shaded Trade Risk-Reward Box ONLY for CONFIRMED LONG / SHORT trades!
    // When verdict is WAIT, show subtle Armed Standby Watch box (dashed amber/sky) — NEVER fake active SL/TP boxes!
    const slPrice = decision?.plan.stopLoss ?? null;
    const tp2Price = decision?.plan.tp2 ?? null;
    const isTradeActive = decision?.verdict === 'LONG' || decision?.verdict === 'SHORT';

    if (showTradeZoneBox && decision && isTradeActive && slPrice !== null && tp2Price !== null) {
      const p = decision.plan;
      const entryRef =
        p.entryZone.optimal ?? p.entryZone.worstEdge ?? decision.assetPrice;
      if (entryRef !== null) {
        const startIdx = Math.max(0, candles.length - 14);
        const boxStartX =
          timeScale.timeToCoordinate(candles[startIdx].time as Time) ??
          Math.max(60, lastBarX - 120);
        const boxEndX = Math.max(boxStartX + 90, Math.min(rightEdgeX, lastBarX + 95));

        const yEntry = series.priceToCoordinate(entryRef);
        const ySl = series.priceToCoordinate(slPrice);
        const targetTp = p.tp3 ?? tp2Price;
        const yTp = series.priceToCoordinate(targetTp);

        if (yEntry !== null && ySl !== null) {
          boxes.push({
            id: 'trade-sl-zone',
            x1: boxStartX,
            x2: boxEndX,
            y1: Math.min(yEntry, ySl),
            y2: Math.max(yEntry, ySl),
            fill: 'rgba(239, 68, 68, 0.16)',
            stroke: 'rgba(239, 68, 68, 0.65)',
            label: `ACTIVE SL • ${formatAssetPrice(slPrice, symbol)}`,
            labelColor: '#f87171',
          });
        }
        if (yEntry !== null && yTp !== null) {
          boxes.push({
            id: 'trade-tp-zone',
            x1: boxStartX,
            x2: boxEndX,
            y1: Math.min(yEntry, yTp),
            y2: Math.max(yEntry, yTp),
            fill: 'rgba(16, 185, 129, 0.14)',
            stroke: 'rgba(16, 185, 129, 0.65)',
            label: `ACTIVE TP (${p.rrTp2 ?? '—'}R TP2 / ${p.rrTp3 ?? '—'}R TP3)`,
            labelColor: '#34d399',
          });
        }
      }
    } else if (
      showTradeZoneBox &&
      decision &&
      decision.verdict === 'WAIT' &&
      decision.plan.entryZone.low !== null &&
      decision.plan.entryZone.high !== null
    ) {
      // Draw subtle standby entry watch band while waiting for location + trigger
      const yLow = series.priceToCoordinate(decision.plan.entryZone.low);
      const yHigh = series.priceToCoordinate(decision.plan.entryZone.high);
      if (yLow !== null && yHigh !== null) {
        const startIdx = Math.max(0, candles.length - 12);
        const boxStartX =
          timeScale.timeToCoordinate(candles[startIdx].time as Time) ??
          Math.max(60, lastBarX - 100);
        const boxEndX = Math.max(boxStartX + 90, Math.min(rightEdgeX, lastBarX + 80));
        boxes.push({
          id: 'standby-watch-zone',
          x1: boxStartX,
          x2: boxEndX,
          y1: Math.min(yLow, yHigh),
          y2: Math.max(yLow, yHigh),
          fill: 'rgba(250, 204, 21, 0.08)',
          stroke: 'rgba(250, 204, 21, 0.45)',
          label: `STANDBY WATCH ZONE (${decision.plan.entryZone.zoneLabel})`,
          labelColor: '#facc15',
        });
      }
    }

    setOverlayBoxes(boxes);
    setOverlayLines(lines);
  }, [candles, chartDims.w, clearChartMode, decision, showSmcBoxes, showTradeZoneBox, showTrendlines, symbol, timeframe]);

  const recomputeRef = useRef(recomputeOverlays);
  useEffect(() => {
    recomputeRef.current = recomputeOverlays;
  }, [recomputeOverlays]);

  // Mount Lightweight Chart
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth || 800,
      height: el.clientHeight || 520,
      layout: {
        background: { type: ColorType.Solid, color: '#070a10' },
        textColor: '#94a3b8',
        fontFamily: 'Inter, system-ui, sans-serif',
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)' },
      },
      crosshair: {
        mode: 0,
        vertLine: { color: 'rgba(56, 189, 248, 0.4)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(56, 189, 248, 0.4)', style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        scaleMargins: { top: 0.08, bottom: 0.18 },
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
      },
    });

    const cSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
      priceFormat: {
        type: 'price',
        precision: spec.decimals,
        minMove: spec.tickSize,
      },
    });

    const vSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    vSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.84, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = cSeries;
    volumeSeriesRef.current = vSeries;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w > 100 && h > 150) {
          chart.resize(w, h);
          setChartDims({ w, h });
        }
      }
    });
    ro.observe(el);

    const rangeSub = () => recomputeRef.current();
    chart.timeScale().subscribeVisibleTimeRangeChange(rangeSub);
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setCrosshairBar(null);
        return;
      }
      const dataPoint = param.seriesData.get(cSeries) as
        | { time: number; open: number; high: number; low: number; close: number }
        | undefined;
      if (dataPoint) {
        setCrosshairBar({
          time: Number(dataPoint.time),
          open: dataPoint.open,
          high: dataPoint.high,
          low: dataPoint.low,
          close: dataPoint.close,
          volume: 0,
          closed: true,
        });
      }
      recomputeRef.current();
    });

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleTimeRangeChange(rangeSub);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
    // Intentionally recreate chart cleanly on symbol change so price scale decimals apply accurately
  }, [symbol, spec.decimals, spec.tickSize]);

  // Update candle series & volume data
  useEffect(() => {
    const cSeries = candleSeriesRef.current;
    const vSeries = volumeSeriesRef.current;
    if (!cSeries || !vSeries) return;

    if (candles.length === 0) {
      cSeries.setData([]);
      vSeries.setData([]);
      return;
    }

    cSeries.setData(
      candles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    vSeries.setData(
      candles.map((c) => ({
        time: c.time as Time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.28)',
      }))
    );

    chartRef.current?.timeScale().scrollToRealTime();
    setTimeout(() => recomputeOverlays(), 30);
  }, [candles, recomputeOverlays]);

  // Sync horizontal price lines (Entry, SL, TP1, TP2, TP3, Invalidation, Key S/R)
  useEffect(() => {
    const cSeries = candleSeriesRef.current;
    if (!cSeries) return;

    for (const line of priceLinesRef.current) {
      try {
        cSeries.removePriceLine(line);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];

    if (clearChartMode || !decision) {
      return;
    }

    const p = decision.plan;
    const addLine = (
      price: number | null,
      color: string,
      title: string,
      style: LineStyle = LineStyle.Solid,
      width: 1 | 2 | 3 | 4 = 1
    ) => {
      if (price === null || !Number.isFinite(price)) return;
      const l = cSeries.createPriceLine({
        price,
        color,
        lineWidth: width,
        lineStyle: style,
        axisLabelVisible: true,
        title,
      });
      priceLinesRef.current.push(l);
    };

    if (decision.verdict === 'LONG' || decision.verdict === 'SHORT') {
      if (p.entryZone.optimal !== null) {
        addLine(
          p.entryZone.optimal,
          '#facc15',
          `${decision.verdict} ENTRY`,
          LineStyle.Solid,
          2
        );
      }
      addLine(p.stopLoss, '#ef4444', 'STOP LOSS', LineStyle.Solid, 2);
      addLine(p.tp1, '#34d399', `TP1 (${p.rrTp1 ?? '—'}R)`, LineStyle.Dashed, 1);
      addLine(p.tp2, '#10b981', `TP2 (${p.rrTp2 ?? '—'}R)`, LineStyle.Dashed, 1);
      addLine(p.tp3, '#059669', `TP3 (${p.rrTp3 ?? '—'}R)`, LineStyle.Dotted, 2);
    } else if (p.entryZone.optimal !== null) {
      const watchLabel =
        decision.armedState === 'ARMED-LONG'
          ? 'ARMED LONG LEVEL (Confirm Candle)'
          : decision.armedState === 'ARMED-SHORT'
            ? 'ARMED SHORT LEVEL (Confirm Candle)'
            : 'STANDBY WATCH LEVEL';
      addLine(
        p.entryZone.optimal,
        decision.armedState === 'ARMED-LONG'
          ? '#10b981'
          : decision.armedState === 'ARMED-SHORT'
            ? '#fb7185'
            : '#f59e0b',
        watchLabel,
        LineStyle.Dashed,
        1
      );
    }

    // Key 1D / POC level
    const pdh = decision.smcReport.keySrLevels.find((s) => s.kind === 'PDH');
    const pdl = decision.smcReport.keySrLevels.find((s) => s.kind === 'PDL');
    if (pdh) addLine(pdh.level, 'rgba(148, 163, 184, 0.55)', 'PDH', LineStyle.Dotted, 1);
    if (pdl) addLine(pdl.level, 'rgba(148, 163, 184, 0.55)', 'PDL', LineStyle.Dotted, 1);

    // Key S/R levels from SMC Zones & Clusters
    if (showSrLevels && decision.smcReport.keySrLevels) {
      for (const sr of decision.smcReport.keySrLevels) {
        if (sr.kind === 'SUPPORT') {
          addLine(sr.level, '#38bdf8', `SUPPORT ${formatAssetPrice(sr.level, symbol)}`, LineStyle.Dotted, 1);
        } else if (sr.kind === 'RESISTANCE') {
          addLine(sr.level, '#f43f5e', `RESISTANCE ${formatAssetPrice(sr.level, symbol)}`, LineStyle.Dotted, 1);
        } else if (sr.kind === 'POC') {
          addLine(sr.level, '#facc15', `POC ${formatAssetPrice(sr.level, symbol)}`, LineStyle.Dotted, 1);
        }
      }
    }

    recomputeOverlays();
  }, [decision, clearChartMode, showSrLevels, symbol, recomputeOverlays]);

  const handleZoom = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const center = (range.from + range.to) / 2;
    const halfSpan = ((range.to - range.from) / 2) * factor;
    ts.setVisibleLogicalRange({
      from: center - halfSpan,
      to: center + halfSpan,
    });
    setTimeout(() => recomputeOverlays(), 20);
  };

  const handleFit = () => {
    chartRef.current?.timeScale().fitContent();
    setTimeout(() => recomputeOverlays(), 20);
  };

  const displayBar = crosshairBar ?? candles[candles.length - 1] ?? null;
  const visibleOverlayBoxes =
    clearChartMode || candles.length === 0 || !decision ? [] : overlayBoxes;

  return (
    <div className="relative flex flex-col w-full h-full min-h-[480px] lg:min-h-[580px] bg-[#070a10] border border-[#1b2436] rounded-lg overflow-hidden">
      {/* Top Chart HUD + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#1b2436] bg-[#0b0f17] text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-semibold text-slate-200 tracking-wide">
            {spec.quoteLabel} • {timeframe}
          </span>
          {displayBar ? (
            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
              <span>O <b className="text-slate-200">{formatAssetPrice(displayBar.open, symbol)}</b></span>
              <span>H <b className="text-emerald-400">{formatAssetPrice(displayBar.high, symbol)}</b></span>
              <span>L <b className="text-rose-400">{formatAssetPrice(displayBar.low, symbol)}</b></span>
              <span>
                C{' '}
                <b className={displayBar.close >= displayBar.open ? 'text-emerald-400' : 'text-rose-400'}>
                  {formatAssetPrice(displayBar.close, symbol)}
                </b>
              </span>
            </div>
          ) : (
            <span className="text-amber-400 font-mono text-[11px]">OHLC DATA UNAVAILABLE</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowTrendlines((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
              showTrendlines && !clearChartMode
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
            title="Toggle Ascending Support & Descending Resistance Trendlines"
          >
            <TrendingUp className="w-3.5 h-3.5" /> Trendlines
          </button>
          <button
            type="button"
            onClick={() => setShowSrLevels((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
              showSrLevels && !clearChartMode
                ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
            title="Toggle Key Support & Resistance Lines"
          >
            <AlignJustify className="w-3.5 h-3.5" /> S/R Levels
          </button>
          <button
            type="button"
            onClick={() => setShowSmcBoxes((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
              showSmcBoxes && !clearChartMode
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
            title="Toggle OB / FVG / Supply & Demand Boxes"
          >
            <Layers className="w-3.5 h-3.5" /> SMC
          </button>
          <button
            type="button"
            onClick={() => setShowTradeZoneBox((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
              showTradeZoneBox && !clearChartMode
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
            title="Toggle Shaded SL / TP Trade Zone"
          >
            {showTradeZoneBox ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />} SL/TP Zone
          </button>
          <button
            type="button"
            onClick={onToggleClearChart}
            className={`px-2 py-1 rounded text-[11px] font-medium border transition ${
              clearChartMode
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
          >
            {clearChartMode ? 'RESTORE DRAWINGS' : 'CLEAR CHART'}
          </button>
          <button
            type="button"
            onClick={() => handleZoom(0.75)}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.33)}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFit}
            className="p-1 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:border-slate-500"
            title="Fit Visible History"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Lightweight Chart Container + Synchronized SVG Trade Zone / SMC Overlay */}
      <div className="relative flex-1 w-full min-h-[430px] lg:min-h-[530px]">
        <div ref={containerRef} className="w-full h-full" />

        {candles.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070a10]/90 text-center p-6 pointer-events-none">
            <p className="text-sm font-semibold text-amber-400 mb-1">
              {spec.displayName} ({timeframe}) — OHLC DATA UNAVAILABLE
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              External market feeds are unreachable right now. DEEEPR AI 2.0 refuses to synthesize fake candles. Click RE-ANALYZE to retry live fetch.
            </p>
          </div>
        )}

        {(visibleOverlayBoxes.length > 0 || (showTrendlines && !clearChartMode && overlayLines.length > 0)) && (
          <svg
            className="absolute inset-0 pointer-events-none"
            width={chartDims.w}
            height={chartDims.h}
          >
            {visibleOverlayBoxes.map((b) => {
              const width = Math.max(10, b.x2 - b.x1);
              const height = Math.max(4, b.y2 - b.y1);
              return (
                <g key={b.id}>
                  <rect
                    x={b.x1}
                    y={b.y1}
                    width={width}
                    height={height}
                    fill={b.fill}
                    stroke={b.stroke}
                    strokeWidth={1}
                  />
                  {height >= 14 && (
                    <text
                      x={b.x1 + 6}
                      y={b.y1 + 12}
                      fill={b.labelColor}
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="600"
                    >
                      {b.label}
                    </text>
                  )}
                </g>
              );
            })}

            {showTrendlines && !clearChartMode && overlayLines.map((l) => (
              <g key={l.id}>
                <line
                  x1={l.x1}
                  y1={l.y1}
                  x2={l.x2}
                  y2={l.y2}
                  stroke={l.stroke}
                  strokeWidth={l.strokeWidth}
                  strokeDasharray={l.dashed ? '4 4' : undefined}
                />
                <text
                  x={l.labelX}
                  y={l.labelY}
                  fill={l.stroke}
                  fontSize="10"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  {l.label}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
};
