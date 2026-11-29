import React, { useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Compass, ShieldAlert, X } from 'lucide-react';
import {
  AlertRule,
  DEEEPR_ASSET_SPECS,
  DeeeprAssetSymbol,
  formatAssetPrice,
  MasterDecisionPacket,
  PositionSizingOutput,
} from '../../services/deeepr2/types';

interface BestSetupsProps {
  open: boolean;
  scanning: boolean;
  results: MasterDecisionPacket[];
  onClose: () => void;
  onSelectAsset: (symbol: DeeeprAssetSymbol) => void;
}

export const BestSetupsModal: React.FC<BestSetupsProps> = ({
  open,
  scanning,
  results,
  onClose,
  onSelectAsset,
}) => {
  if (!open) return null;

  const sorted = [...results].sort((a, b) => {
    const aAct = a.verdict !== 'WAIT' ? 1 : 0;
    const bAct = b.verdict !== 'WAIT' ? 1 : 0;
    if (aAct !== bAct) return bAct - aAct;
    return b.setupQualityScore - a.setupQualityScore;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0b0f17] border border-[#1b2436] rounded-xl w-full max-w-3xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1b2436] bg-[#0e1420]">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
            <Compass className="w-4 h-4 text-sky-400" />
            DEEEPR AI 2.0 Institutional Multi-Asset Scanner
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[70vh] overflow-y-auto space-y-2.5 text-xs">
          {scanning ? (
            <div className="py-10 text-center text-slate-300">
              Scanning live 1D → 4H → 1H → 15M feeds across BTC, ETH, SOL, BNB, XRP, GOLD, SILVER, OIL...
            </div>
          ) : (
            sorted.map((item) => {
              const spec = DEEEPR_ASSET_SPECS[item.symbol];
              const disp = item.armedState ?? item.verdict;
              const badgeCls =
                disp === 'LONG'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : disp === 'SHORT'
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    : disp === 'ARMED-LONG'
                      ? 'bg-teal-500/20 text-teal-200 border-teal-400/40'
                      : disp === 'ARMED-SHORT'
                        ? 'bg-orange-500/20 text-orange-200 border-orange-400/40'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
              return (
                <div
                  key={item.symbol}
                  className="bg-[#070a10] border border-[#1b2436] hover:border-sky-500/40 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 transition"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-100 text-sm">{spec.shortLabel}</span>
                      <span className="text-slate-400 font-mono">
                        ${formatAssetPrice(item.assetPrice, item.symbol)}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${badgeCls}`}>
                        {disp} ({item.setupQualityScore}/100)
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {item.regime.label} • TP2 R:R {item.plan.rrTp2 ?? '—'}R •{' '}
                      {item.verdict === 'WAIT'
                        ? item.plan.missingConditions[0] || 'Awaiting zone / trigger'
                        : item.plan.keyDrivers[0] || 'Confirmed structure'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectAsset(item.symbol);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold"
                  >
                    LOAD CHART
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface TradeConfirmProps {
  open: boolean;
  decision: MasterDecisionPacket | null;
  sizing: PositionSizingOutput | null;
  leverage: number;
  onClose: () => void;
  onConfirmPaper: (direction: 'LONG' | 'SHORT', entryPrice: number) => void;
}

export const TradeConfirmModal: React.FC<TradeConfirmProps> = ({
  open,
  decision,
  sizing,
  leverage,
  onClose,
  onConfirmPaper,
}) => {
  if (!open || !decision) return null;
  const spec = DEEEPR_ASSET_SPECS[decision.symbol];
  const execDir: 'LONG' | 'SHORT' =
    decision.verdict === 'SHORT' || decision.shortQualityScore > decision.longQualityScore
      ? 'SHORT'
      : 'LONG';
  const entryPrice =
    decision.assetPrice ?? decision.plan.entryZone.optimal ?? decision.plan.entryZone.worstEdge;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0b0f17] border border-[#1b2436] rounded-xl w-full max-w-md overflow-hidden shadow-2xl text-xs">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1b2436] bg-[#0e1420]">
          <div className="flex items-center gap-2 font-bold text-slate-100 text-sm">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            Explicit Paper Order Confirmation
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {decision.verdict === 'WAIT' && (
            <div className="bg-amber-500/15 border border-amber-500/40 rounded p-2.5 text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                Engine master verdict is currently <b>WAIT</b>. Executing now bypasses unconfirmed trigger gates on the simulated paper ledger.
              </div>
            </div>
          )}

          <div className="bg-[#070a10] border border-[#1b2436] rounded p-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Instrument</span>
              <span className="text-slate-100 font-bold">{spec.displayName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Direction / Leverage</span>
              <span className={execDir === 'LONG' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {execDir} ({leverage}x)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Fill Reference</span>
              <span className="text-slate-200">${formatAssetPrice(entryPrice, decision.symbol)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Size / Margin</span>
              <span className="text-slate-200">
                {sizing?.positionUnits ?? '—'} {spec.shortLabel} (${sizing?.requiredMarginUsd ?? '—'})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-rose-400">Stop Loss (Max Risk)</span>
              <span className="text-rose-300">
                ${formatAssetPrice(decision.plan.stopLoss, decision.symbol)} (-${sizing?.slLossUsd ?? '—'})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-emerald-400">TP1 / TP2 / TP3</span>
              <span className="text-emerald-300">
                {formatAssetPrice(decision.plan.tp1, decision.symbol)} /{' '}
                {formatAssetPrice(decision.plan.tp2, decision.symbol)} /{' '}
                {formatAssetPrice(decision.plan.tp3, decision.symbol)}
              </span>
            </div>
          </div>

          <div className="text-[11px] text-slate-400">
            Simulated paper execution only — no live broker API keys connected. Stops and targets remain tracked explicitly.
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 rounded bg-slate-800 border border-slate-600 text-slate-300 font-semibold"
            >
              CANCEL
            </button>
            <button
              type="button"
              disabled={entryPrice === null || !sizing?.valid}
              onClick={() => {
                if (entryPrice !== null) {
                  onConfirmPaper(execDir, entryPrice);
                  onClose();
                }
              }}
              className="flex-1 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> CONFIRM PAPER ORDER
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SetAlertProps {
  open: boolean;
  symbol: DeeeprAssetSymbol;
  currentPrice: number | null;
  onClose: () => void;
  onCreateAlert: (
    rule: Omit<AlertRule, 'id' | 'active' | 'triggeredAtMs' | 'createdAtMs'>
  ) => void;
}

export const SetAlertModal: React.FC<SetAlertProps> = ({
  open,
  symbol,
  currentPrice,
  onClose,
  onCreateAlert,
}) => {
  const [condType, setCondType] = useState<AlertRule['conditionType']>('PRICE_ABOVE');
  const [targetStr, setTargetStr] = useState(currentPrice ? String(currentPrice) : '');
  const [note, setNote] = useState('');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#0b0f17] border border-[#1b2436] rounded-xl w-full max-w-sm overflow-hidden shadow-2xl text-xs">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1b2436] bg-[#0e1420]">
          <div className="flex items-center gap-2 font-bold text-slate-100">
            <Bell className="w-4 h-4 text-amber-400" />
            Set Institutional Alert ({symbol})
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <label className="block">
            <span className="text-slate-400 text-[11px] block mb-1">Trigger Condition</span>
            <select
              value={condType}
              onChange={(e) => setCondType(e.target.value as AlertRule['conditionType'])}
              className="w-full bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-2 text-slate-100"
            >
              <option value="PRICE_ABOVE">Price Crosses Above</option>
              <option value="PRICE_BELOW">Price Crosses Below</option>
              <option value="SIGNAL_CONFIRMED">Next Confirmed LONG/SHORT Signal</option>
              <option value="INVALIDATION_BREACHED">Invalidation Level Breached</option>
            </select>
          </label>

          {condType !== 'SIGNAL_CONFIRMED' && (
            <label className="block">
              <span className="text-slate-400 text-[11px] block mb-1">Target Price</span>
              <input
                type="number"
                step="any"
                value={targetStr}
                onChange={(e) => setTargetStr(e.target.value)}
                placeholder={currentPrice ? String(currentPrice) : 'Enter price'}
                className="w-full bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-2 font-mono text-slate-100"
              />
            </label>
          )}

          <label className="block">
            <span className="text-slate-400 text-[11px] block mb-1">Note</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. 4H OB Retest"
              className="w-full bg-[#070a10] border border-[#1b2436] rounded px-2.5 py-2 text-slate-100"
            />
          </label>

          <button
            type="button"
            onClick={() => {
              onCreateAlert({
                symbol,
                conditionType: condType,
                targetPrice: condType === 'SIGNAL_CONFIRMED' ? null : Number(targetStr) || currentPrice,
                note: note || `${symbol} Alert`,
              });
              onClose();
            }}
            className="w-full py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold"
          >
            ARM ALERT
          </button>
        </div>
      </div>
    </div>
  );
};
