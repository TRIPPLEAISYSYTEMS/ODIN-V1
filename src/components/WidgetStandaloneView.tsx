import React, { useMemo } from 'react';
import { useTrading } from '../context/TradingContext';
import {
  buildWidgetSnapshot,
  filterSnapshotByFeatures,
  resolveWidgetPreferences,
} from '../lib/widgets/widgetSnapshot';
import { PlusCircle, Maximize2, SlidersHorizontal } from 'lucide-react';

interface WidgetStandaloneViewProps {
  onExitWidgetMode: () => void;
  onQuickLog: () => void;
  onCustomizeWidgets: () => void;
}

function readAlertsCountSafe() {
  try {
    const raw = localStorage.getItem('odin_price_alerts_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const WidgetStandaloneView: React.FC<WidgetStandaloneViewProps> = ({
  onExitWidgetMode,
  onQuickLog,
  onCustomizeWidgets,
}) => {
  const { activeAccount, accountEquity, trades, settings } = useTrading();
  const prefs = useMemo(() => resolveWidgetPreferences(settings), [settings]);
  const featureSet = new Set(prefs.enabledFeatures);

  const snapshot = useMemo(
    () =>
      buildWidgetSnapshot({
        activeAccount,
        accountEquity,
        trades,
        settings,
        alerts: readAlertsCountSafe(),
      }),
    [activeAccount, accountEquity, trades, settings]
  );

  const filtered = useMemo(
    () => filterSnapshotByFeatures(snapshot, prefs.enabledFeatures),
    [snapshot, prefs.enabledFeatures]
  );

  return (
    <div
      data-testid="odin-standalone-widget"
      className="min-h-[100dvh] bg-[var(--odin-bg,#03050a)] text-slate-100 p-4 flex items-center justify-center"
    >
      <div className="w-full max-w-md glass-tile rounded-3xl border border-amber-400/35 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="min-w-0">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
              ODIN Live Desk Widget
            </div>
            <div className="text-xs text-slate-300 truncate">{snapshot.accountName}</div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onCustomizeWidgets}
              aria-label="Customize widget features"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer"
              title="Customize Widget"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onExitWidgetMode}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span>Full Terminal</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          {featureSet.has('account_equity') && (
            <div className="p-3 rounded-2xl bg-black/45 border border-white/10 col-span-2 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-mono text-slate-400">Equity</div>
                <div className="text-lg font-mono font-bold text-white tabular-nums">
                  {String(filtered.equityFormatted || '$0.00')}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-mono text-slate-400">Daily PnL</div>
                <div
                  className={`font-mono font-bold tabular-nums ${
                    snapshot.dailyPnlUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {String(filtered.dailyPnlFormatted || '+$0.00')} ({snapshot.dailyPnlPct}%)
                </div>
              </div>
            </div>
          )}

          {featureSet.has('prop_cushion') && (
            <div className="p-3 rounded-2xl bg-black/45 border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Prop Cushion</div>
              <div className="font-mono font-bold text-amber-300 tabular-nums mt-0.5">
                {String(filtered.propCushionFormatted || 'No Prop Limit')}
              </div>
            </div>
          )}

          {featureSet.has('kill_zone') && (
            <div className="p-3 rounded-2xl bg-black/45 border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Session</div>
              <div className="font-bold text-white mt-0.5 truncate">{snapshot.activeKillZone}</div>
              <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                {snapshot.killZoneWindow}
              </div>
            </div>
          )}

          {featureSet.has('open_trades') && (
            <div className="p-3 rounded-2xl bg-black/45 border border-white/10 col-span-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>Open Trades</span>
                <span className="tabular-nums text-white">{snapshot.openTradesCount} Active</span>
              </div>
              {snapshot.openTrades.length === 0 ? (
                <div className="text-[11px] text-slate-400">No open setups running.</div>
              ) : (
                <div className="space-y-1 font-mono text-[11px]">
                  {snapshot.openTrades.map((t) => (
                    <div key={t.id} className="flex items-center justify-between">
                      <span className="text-white font-semibold">
                        {t.pair} {t.direction}
                      </span>
                      <span className="text-slate-300 tabular-nums">
                        @ {t.entryPrice} · {t.projectedRR}R
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {featureSet.has('price_alerts') && (
            <div className="p-3 rounded-2xl bg-black/45 border border-white/10 col-span-2 flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400">Price Alerts</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {String(filtered.alertsSummary || '0 Armed')}
              </span>
            </div>
          )}
        </div>

        {featureSet.has('quick_log') && (
          <button
            type="button"
            onClick={onQuickLog}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" aria-hidden="true" />
            <span>+ Log Setup</span>
          </button>
        )}
      </div>
    </div>
  );
};
