import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FileText,
  History,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import type { Trade } from '../../types/trade';
import type { CostAssumptionProfile, CostAssumptionTier, ExecutionFill } from '../../types/execution';
import {
  classifyLegacyTradeRecord,
  inferPipSize,
  reconcileTradePnL,
  resolveCostProfile,
} from '../../lib/executionEngine';

interface ExecutionBreakdownModalProps {
  trade: Trade | null;
  costAssumptionTier: CostAssumptionTier;
  onChangeTier: (tier: CostAssumptionTier) => void;
  costProfiles: CostAssumptionProfile[];
  onUpdateCostProfile: (profile: CostAssumptionProfile) => void;
  onClose: () => void;
}

const TIER_OPTIONS: Array<{ value: CostAssumptionTier; label: string }> = [
  { value: 'OFF', label: 'OFF (Actual)' },
  { value: 'LOW', label: 'LOW' },
  { value: 'BASE', label: 'BASE' },
  { value: 'HIGH', label: 'HIGH' },
];

function formatMoney(value: number | null, currency: string): string {
  if (value === null || !Number.isFinite(value)) return 'UNKNOWN';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${currency} ${Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCost(value: number | null, currency: string): string {
  if (value === null || !Number.isFinite(value)) return 'UNKNOWN';
  return `${currency} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function provenanceBadgeClasses(provenance: string): string {
  switch (provenance) {
    case 'BROKER_CONFIRMED':
      return 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200';
    case 'QUOTE_REPLAY':
    case 'SIMULATED':
      return 'bg-sky-500/20 border-sky-400/40 text-sky-200';
    case 'UNVERIFIED':
      return 'bg-amber-500/20 border-amber-400/40 text-amber-200';
    default:
      return 'bg-slate-700/60 border-white/15 text-slate-200';
  }
}

function stateBadgeClasses(state: string): string {
  switch (state) {
    case 'CLOSED':
    case 'FILLED':
      return 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300';
    case 'AMBIGUOUS':
    case 'REJECTED':
      return 'bg-rose-500/20 border-rose-400/40 text-rose-200';
    case 'PARTIALLY_FILLED':
    case 'OPEN':
      return 'bg-sky-500/15 border-sky-400/35 text-sky-200';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'bg-slate-700/60 border-white/15 text-slate-300';
    default:
      return 'bg-amber-500/15 border-amber-400/35 text-amber-200';
  }
}

const FillList: React.FC<{ title: string; fills: ExecutionFill[] }> = ({ title, fills }) => (
  <div className="space-y-1.5">
    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">{title}</div>
    {fills.length === 0 ? (
      <div className="px-3 py-2 rounded-lg bg-black/30 border border-white/5 text-xs font-mono text-amber-300/90">
        UNKNOWN (No recorded {title.toLowerCase()})
      </div>
    ) : (
      <div className="space-y-1.5">
        {fills.map((f) => (
          <div
            key={f.id}
            className="px-3 py-2 rounded-lg bg-black/35 border border-white/10 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
          >
            <div className="space-y-0.5">
              <div className="text-slate-100">
                <span className={f.side === 'BUY' ? 'text-emerald-300 font-bold' : 'text-sky-300 font-bold'}>
                  {f.side}
                </span>{' '}
                {f.quantity} {f.unit} @ {f.price}
              </div>
              <div className="text-slate-400 text-[10px]">
                Exec ID: {f.brokerExecutionId || 'UNKNOWN'} · Provenance: {f.provenance}
                {typeof f.quoteBid === 'number' && typeof f.quoteAsk === 'number'
                  ? ` · Quote: ${f.quoteBid} / ${f.quoteAsk}`
                  : ''}
              </div>
            </div>
            <div className="text-right text-slate-300 text-[10px] tabular-nums">{f.executedAt}</div>
          </div>
        ))}
      </div>
    )}
  </div>
);

export const ExecutionBreakdownModal: React.FC<ExecutionBreakdownModalProps> = ({
  trade,
  costAssumptionTier,
  onChangeTier,
  costProfiles,
  onUpdateCostProfile,
  onClose,
}) => {
  const [showProfileEditor, setShowProfileEditor] = useState(false);

  useEffect(() => {
    if (!trade) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trade, onClose]);

  const classification = useMemo(() => (trade ? classifyLegacyTradeRecord(trade) : null), [trade]);
  const breakdown = useMemo(
    () =>
      trade
        ? reconcileTradePnL(trade, {
            costAssumptionTier,
            costProfiles,
          })
        : null,
    [trade, costAssumptionTier, costProfiles]
  );

  const matchedProfile = useMemo(() => {
    if (!trade) return undefined;
    return resolveCostProfile(
      costProfiles,
      trade.execution?.brokerPlatform,
      trade.execution?.instrument || trade.pair
    );
  }, [trade, costProfiles]);

  if (!trade || !classification || !breakdown) return null;

  const exec = trade.execution;
  const isBrokerVerified =
    breakdown.provenance === 'BROKER_CONFIRMED' && breakdown.actualFees.status === 'KNOWN';

  const handleProfileNumberChange = (
    field: 'commissionPerUnit' | 'spreadPips' | 'slippagePips' | 'swapPerNightPerUnit',
    level: 'low' | 'base' | 'high',
    rawValue: string
  ) => {
    if (!matchedProfile) return;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;

    const instrument = exec?.instrument || trade.pair;
    const broker = exec?.brokerPlatform || '*';
    const isExactMatch =
      matchedProfile.instrument.toUpperCase() === instrument.toUpperCase() &&
      matchedProfile.broker.toUpperCase() === broker.toUpperCase();

    const updated: CostAssumptionProfile = {
      ...matchedProfile,
      id: isExactMatch ? matchedProfile.id : `custom-${broker}-${instrument}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
      label: isExactMatch ? matchedProfile.label : `${instrument} (${broker === '*' ? 'Any Broker' : broker}) Custom`,
      broker: isExactMatch ? matchedProfile.broker : broker,
      instrument: isExactMatch ? matchedProfile.instrument : instrument,
      pipSize: matchedProfile.pipSize ?? inferPipSize(instrument),
      [field]: {
        ...matchedProfile[field],
        [level]: parsed,
      },
      updatedAt: new Date().toISOString(),
    };
    onUpdateCostProfile(updated);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Execution and cost audit for ${trade.pair}`}
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-950/95 border border-white/15 shadow-2xl p-4 sm:p-6 space-y-5 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-white font-mono">
                {trade.direction} {trade.pair}
              </h2>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${provenanceBadgeClasses(breakdown.provenance)}`}>
                {breakdown.provenance.replace(/_/g, ' ')}
              </span>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${stateBadgeClasses(breakdown.orderState)}`}>
                {breakdown.orderState.replace(/_/g, ' ')}
              </span>
              <span className="px-2 py-0.5 rounded border border-white/15 bg-white/5 text-[10px] font-mono text-slate-200">
                Origin: {breakdown.originLabel}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              Trade ID: {trade.id} · Order ID: {exec?.orderId || 'UNKNOWN'} · Broker Exec ID:{' '}
              {exec?.brokerExecutionId || 'UNKNOWN'} · Env: {exec?.environment || (trade.isBacktest ? 'BACKTEST' : 'UNKNOWN')}
            </div>
          </div>

          <button
            type="button"
            aria-label="Close execution audit modal"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Honest Verification Banner */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 ${
            isBrokerVerified
              ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
              : 'bg-amber-500/10 border-amber-400/35 text-amber-100'
          }`}
        >
          {isBrokerVerified ? (
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <div className="font-semibold">
              {isBrokerVerified
                ? 'Broker-confirmed execution fills and commission records attached.'
                : 'Performance is NOT broker-verified until confirmed execution fills and fee records are attached.'}
            </div>
            <div className="text-[11px] text-slate-300">
              Planned/legacy journal fields (Entry {trade.entryPrice}, Status {trade.status}, PnL{' '}
              {typeof trade.pnlUSD === 'number' ? `$${trade.pnlUSD}` : 'UNKNOWN'}) are preserved for reference and never used to infer actual fills or fees.
            </div>
          </div>
        </div>

        {/* P&L & Cost Reconciliation */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-slate-300">
              <FileText className="w-3.5 h-3.5 text-amber-400" />
              <span>Cost &amp; P&amp;L Reconciliation</span>
              {costAssumptionTier !== 'OFF' && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px]">
                  ESTIMATED ({costAssumptionTier})
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex rounded-lg bg-black/50 p-0.5 border border-white/10" role="group" aria-label="Estimated cost scenario">
                {TIER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeTier(opt.value)}
                    className={`px-2 py-1 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                      costAssumptionTier === opt.value
                        ? opt.value === 'OFF'
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'bg-amber-500/25 text-amber-200'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {matchedProfile && (
                <button
                  type="button"
                  onClick={() => setShowProfileEditor((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[10px] font-mono text-slate-200 cursor-pointer"
                >
                  <Sliders className="w-3 h-3 text-amber-400" />
                  <span>Assumptions</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
            <div className="p-3 rounded-xl bg-black/40 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Gross P&amp;L (Matched Fills)</div>
              <div className="text-sm font-bold text-white mt-1 tabular-nums">
                {formatMoney(breakdown.grossPnL.value, breakdown.grossPnL.currency)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Qty: {breakdown.matchedClosedQuantity ?? 'UNKNOWN'} / {exec?.requestedQuantity ?? 'UNKNOWN'}{' '}
                {exec?.quantityUnit || ''}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-black/40 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Actual Broker Fees</div>
              <div className={`text-sm font-bold mt-1 tabular-nums ${breakdown.actualFees.status === 'KNOWN' ? 'text-slate-100' : 'text-amber-300'}`}>
                {formatCost(breakdown.actualFees.value, breakdown.actualFees.currency)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Source: {breakdown.actualFees.source}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-black/40 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Estimated Costs</div>
              <div className={`text-sm font-bold mt-1 tabular-nums ${breakdown.estimatedCosts.status === 'ESTIMATED' ? 'text-amber-200' : 'text-slate-400'}`}>
                {breakdown.estimatedCosts.status === 'ESTIMATED'
                  ? formatCost(breakdown.estimatedCosts.value, breakdown.estimatedCosts.currency)
                  : costAssumptionTier === 'OFF'
                    ? 'OFF'
                    : 'N/A (No fill qty)'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {breakdown.estimatedCosts.status === 'ESTIMATED'
                  ? `ESTIMATED · ${breakdown.estimatedCosts.tier}`
                  : 'Never overwrites actuals'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-black/40 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Net P&amp;L</div>
              <div
                className={`text-sm font-bold mt-1 tabular-nums ${
                  breakdown.netPnL.value === null
                    ? 'text-amber-300'
                    : breakdown.netPnL.value >= 0
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                }`}
              >
                {formatMoney(breakdown.netPnL.value, breakdown.netPnL.currency)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">{breakdown.netPnL.label}</div>
            </div>
          </div>

          {/* Detailed Cost Attribution Table */}
          <div className="rounded-xl bg-black/30 border border-white/10 p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Commission:</span>
              <span className="text-slate-200">
                {formatCost(breakdown.actualFees.breakdown.commission, breakdown.actualFees.currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Other Fees:</span>
              <span className="text-slate-200">
                {formatCost(breakdown.actualFees.breakdown.otherFees, breakdown.actualFees.currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Swaps / Financing:</span>
              <span className="text-slate-200">
                {formatCost(breakdown.actualFees.breakdown.financingSwap, breakdown.actualFees.currency)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Recorded Spread:</span>
              <span className="text-slate-200 text-right">
                {formatCost(breakdown.recordedSpreadCost.value, breakdown.recordedSpreadCost.currency)}
                {breakdown.recordedSpreadCost.includedInFillPrice && (
                  <span className="block text-[10px] text-sky-300">Included in fill price (not double-counted)</span>
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Recorded Slippage:</span>
              <span className="text-slate-200 text-right">
                {formatCost(breakdown.recordedSlippageCost.value, breakdown.recordedSlippageCost.currency)}
                {breakdown.recordedSlippageCost.includedInFillPrice && (
                  <span className="block text-[10px] text-sky-300">Included in fill price (not double-counted)</span>
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">FX Conversion:</span>
              <span className="text-slate-200 text-right">
                {breakdown.conversion
                  ? `${breakdown.conversion.fromCurrency}/${breakdown.conversion.toCurrency} ${breakdown.conversion.rate} @ ${breakdown.conversion.timestamp}`
                  : breakdown.quoteCurrency === breakdown.accountCurrency
                    ? `1.00 (${breakdown.accountCurrency})`
                    : 'UNKNOWN'}
              </span>
            </div>
          </div>

          {breakdown.estimatedCosts.status === 'ESTIMATED' && breakdown.estimatedCosts.breakdown && (
            <div className="rounded-xl bg-amber-500/5 border border-amber-400/25 p-3 font-mono text-[11px] text-amber-100 flex flex-wrap gap-x-5 gap-y-1">
              <span className="font-bold">ESTIMATED Breakdown ({breakdown.estimatedCosts.tier}):</span>
              <span>Comm {formatCost(breakdown.estimatedCosts.breakdown.commission, breakdown.estimatedCosts.currency)}</span>
              <span>Spread {formatCost(breakdown.estimatedCosts.breakdown.spread, breakdown.estimatedCosts.currency)}</span>
              <span>Slippage {formatCost(breakdown.estimatedCosts.breakdown.slippage, breakdown.estimatedCosts.currency)}</span>
              <span>Swap {formatCost(breakdown.estimatedCosts.breakdown.financingSwap, breakdown.estimatedCosts.currency)}</span>
            </div>
          )}

          {showProfileEditor && matchedProfile && (
            <div className="rounded-xl bg-slate-900/90 border border-white/15 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-200 font-semibold">
                  Estimated-Cost Profile: {matchedProfile.label}
                </span>
                <span className="text-amber-300 text-[10px]">ESTIMATED scenarios only</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] font-mono">
                {(
                  [
                    ['commissionPerUnit', 'Commission / Unit (round-turn)'],
                    ['spreadPips', 'Spread (pips)'],
                    ['slippagePips', 'Slippage (pips)'],
                    ['swapPerNightPerUnit', 'Swap / Night / Unit'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field} className="space-y-1">
                    <div className="text-slate-400">{label}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['low', 'base', 'high'] as const).map((lvl) => (
                        <label key={lvl} className="flex flex-col gap-0.5 text-[10px] text-slate-400 uppercase">
                          <span>{lvl}</span>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={matchedProfile[field][lvl]}
                            onChange={(e) => handleProfileNumberChange(field, lvl, e.target.value)}
                            className="bg-black/50 border border-white/15 rounded px-2 py-1 text-slate-100 text-[11px] focus:outline-none focus:border-amber-400/60"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Separated Timestamps */}
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-slate-300">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Separated UTC Timestamps</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="px-3 py-2 rounded-lg bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400">signal_created_at</div>
              <div className="text-slate-100 tabular-nums">{classification.signalCreatedAt || 'UNKNOWN'}</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400">order_submitted_at</div>
              <div className="text-slate-100 tabular-nums">{exec?.timestamps.orderSubmittedAt || 'UNKNOWN'}</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400">broker_acknowledged_at</div>
              <div className="text-slate-100 tabular-nums">{exec?.timestamps.brokerAcknowledgedAt || 'UNKNOWN'}</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400">order_cancelled_at / order_expired_at</div>
              <div className="text-slate-100 tabular-nums">
                {exec?.timestamps.orderCancelledAt || exec?.timestamps.orderExpiredAt || '—'}
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/35 border border-amber-400/25 sm:col-span-2">
              <div className="text-[10px] text-amber-300">
                record_updated_at (Metadata only — NOT an execution or close time)
              </div>
              <div className="text-slate-200 tabular-nums">{classification.recordUpdatedAt || 'UNKNOWN'}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <FillList title="Entry Fills" fills={exec?.entryFills || []} />
            <FillList title="Exit Fills" fills={exec?.exitFills || []} />
          </div>
        </section>

        {/* Warnings & Missing Execution Fields */}
        {(breakdown.warnings.length > 0 || breakdown.missingFields.length > 0) && (
          <section className="rounded-xl bg-black/35 border border-amber-400/25 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Warnings &amp; Missing Execution Data</span>
            </div>
            {breakdown.missingFields.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {breakdown.missingFields.map((field) => (
                  <span
                    key={field}
                    className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 font-mono text-[10px] text-amber-200"
                  >
                    {field}: UNKNOWN
                  </span>
                ))}
              </div>
            )}
            {breakdown.warnings.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                {breakdown.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Append-Only Raw Broker Events & Audit Trail */}
        <section className="space-y-2.5">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-slate-300">
            <History className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Append-Only Raw Events ({trade.rawBrokerEvents?.length || 0}) &amp; Audit Trail (
              {trade.auditTrail?.length || 0})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
            <div className="rounded-xl bg-black/30 border border-white/10 p-3 space-y-1.5 max-h-40 overflow-y-auto">
              <div className="text-[10px] text-slate-400 uppercase">Raw Broker Events</div>
              {!trade.rawBrokerEvents || trade.rawBrokerEvents.length === 0 ? (
                <div className="text-slate-500">None recorded.</div>
              ) : (
                trade.rawBrokerEvents.map((ev) => (
                  <div key={ev.eventId} className="border-t border-white/5 pt-1 text-[10px]">
                    <div className="text-slate-200">
                      {ev.eventType} · {ev.source}
                    </div>
                    <div className="text-slate-400 tabular-nums">
                      {ev.eventTimestamp || ev.ingestedAt} · key: {ev.dedupeKey}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-xl bg-black/30 border border-white/10 p-3 space-y-1.5 max-h-40 overflow-y-auto">
              <div className="text-[10px] text-slate-400 uppercase">Correction Audit Entries</div>
              {!trade.auditTrail || trade.auditTrail.length === 0 ? (
                <div className="text-slate-500">No audit entries recorded.</div>
              ) : (
                trade.auditTrail.map((entry) => (
                  <div key={entry.auditId} className="border-t border-white/5 pt-1 text-[10px]">
                    <div className="text-slate-200">
                      {entry.action} · {entry.actor}
                    </div>
                    <div className="text-slate-400">{entry.reason}</div>
                    <div className="text-slate-500 tabular-nums">{entry.createdAt}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
