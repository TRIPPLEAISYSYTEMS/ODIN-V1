import React, { useState, useEffect, useMemo } from 'react';
import { useTrading } from '../context/TradingContext';
import { isScoutTestTrade } from '../lib/scout/scoutAutoLog';
import { EquityCurveChart } from './charts/EquityCurveChart';
import { BreakdownCharts } from './charts/BreakdownCharts';
import { PropFirmEngineView } from './PropFirmEngineView';
import { ActiveTradesTracker } from './ActiveTradesTracker';
import { TradingViewCalendarWidget } from './TradingViewCalendarWidget';
import {
  ShieldAlert,
  BarChart3,
  ExternalLink,
  PlusCircle,
  Clock,
  Wallet,
  BookOpen,
  Coins,
  ChevronDown,
  Wrench,
  Filter,
  Plus,
  Trash2,
  TrendingUp,
} from 'lucide-react';

type DashboardViewMode = 'ALL' | 'PERFORMANCE' | 'JOURNAL' | 'NEWS' | 'PROP_FIRM';

export const DashboardView: React.FC = () => {
  const {
    trades,
    metrics,
    accountEquity,
    setActiveTab,
    openCreateTradeModal,
    openEditTradeModal,
    activeAccount,
    openCashFlowModal,
    openStrategyBuilder,
    openAddPairModal,
    calendarEvents,
    calendarConfigured,
    calendarProviderName,
    addManualNewsEvent,
    removeManualNewsEvent,
    openSettingsSection,
    settings,
  } = useTrading();

  const [viewMode, setViewMode] = useState<DashboardViewMode>('ALL');
  const [showActionsDropdown, setShowActionsDropdown] = useState(false);
  const [showAddEventForm, setShowAddEventForm] = useState(false);
  const [showTvCalendar, setShowTvCalendar] = useState(false);
  const [newEventDate, setNewEventDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newEventTimeUTC, setNewEventTimeUTC] = useState('12:30');
  const [newEventCurrency, setNewEventCurrency] = useState('USD');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventMajor, setNewEventMajor] = useState(false);

  const handleAddCalendarEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEventTitle.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(newEventDate)) return;
    addManualNewsEvent({
      date: newEventDate,
      timeUTC: newEventTimeUTC,
      currency: newEventCurrency.toUpperCase(),
      title: newEventTitle.trim(),
      impact: 'HIGH',
      isMajor: newEventMajor,
    });
    setNewEventTitle('');
    setShowAddEventForm(false);
  };

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.dashboard-actions-dropdown')) {
        setShowActionsDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowActionsDropdown(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const accountTrades = useMemo(
    () =>
      trades.filter(
        (t) => !isScoutTestTrade(t) && (!t.accountId || t.accountId === activeAccount.id)
      ),
    [trades, activeAccount.id]
  );
  const recentTrades = accountTrades.slice(0, 5);
  const totalAccountValue = accountEquity;
  const showPerformanceSection = viewMode === 'ALL' || viewMode === 'PERFORMANCE';
  const showNewsSection = viewMode === 'ALL' || viewMode === 'NEWS';
  const showJournalSection = viewMode === 'ALL' || viewMode === 'JOURNAL';
  const showOperationalRow = showPerformanceSection || showNewsSection || showJournalSection;

  return (
    <div className="space-y-3 sm:space-y-4 max-w-[1400px] mx-auto w-full min-w-0">
      {/* Hard Gate Lockout Banner if Daily Loss Cap Tripped (§2) */}
      {metrics.isDailyLossCapTripped && (
        <div className="glass-tile border-rose-500/40 bg-rose-950/30 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 shadow-[0_0_20px_rgba(244,63,94,0.2)] text-xs">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-rose-400 uppercase tracking-wide block">
                Hard Gate Triggered: {settings.maxDailyLosses} Losses Today
              </span>
              <p className="text-rose-300/80 text-[11px] mt-0.5">
                Session trading suspended to prevent revenge trading.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('risk_rules')}
            className="px-3 py-2 sm:py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl shrink-0 cursor-pointer transition-all"
          >
            Review Rules
          </button>
        </div>
      )}

      {/* Streamlined Dashboard Control Header */}
      <div className="glass-tile rounded-2xl p-2.5 sm:px-4 sm:py-2.5 border border-white/10 flex items-center justify-between gap-2 sm:gap-3 text-xs relative z-[100]">
        {/* Left: View Filter Dropdown Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <Filter className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <label
            htmlFor="dashboard-view-select"
            className="font-bold text-slate-300 uppercase tracking-wider text-[11px] hidden sm:inline shrink-0"
          >
            View:
          </label>
          <select
            id="dashboard-view-select"
            aria-label="Dashboard View Filter"
            value={viewMode}
            onChange={(e) => setViewMode(e.target.value as DashboardViewMode)}
            className="bg-black/60 border border-white/15 rounded-xl px-2.5 sm:px-3 py-2 sm:py-1.5 font-bold text-amber-300 font-mono text-xs cursor-pointer focus:outline-none w-full sm:w-auto min-w-0 truncate"
          >
            <option value="ALL" className="bg-slate-900 text-white">Full Overview (All)</option>
            <option value="PERFORMANCE" className="bg-slate-900 text-white">Performance &amp; Equity</option>
            <option value="JOURNAL" className="bg-slate-900 text-white">Recent Journal</option>
            <option value="NEWS" className="bg-slate-900 text-white">News Blackouts</option>
            {activeAccount.type === 'PROP_FIRM' && (
              <option value="PROP_FIRM" className="bg-slate-900 text-white">Prop Firm Engine</option>
            )}
          </select>
        </div>

        {/* Right: Actions Dropdown Menu */}
        <div className="relative dashboard-actions-dropdown shrink-0">
          <button
            type="button"
            onClick={() => setShowActionsDropdown(!showActionsDropdown)}
            aria-expanded={showActionsDropdown}
            aria-haspopup="menu"
            className="px-2.5 sm:px-3.5 py-2 sm:py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_15px_rgba(245,158,11,0.3)] active:scale-95 whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>Terminal Actions</span>
            <ChevronDown className="w-3 h-3 text-slate-950 shrink-0" />
          </button>

          {showActionsDropdown && (
            <div className="absolute top-full mt-1.5 right-0 z-[99999] w-56 max-w-[calc(100vw-2rem)] bg-[#0b0f17] rounded-2xl p-2 border border-amber-500/40 space-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.9)] backdrop-blur-2xl animate-in fade-in text-xs">
              <button
                type="button"
                onClick={() => {
                  openCreateTradeModal();
                  setShowActionsDropdown(false);
                }}
                disabled={metrics.isDailyLossCapTripped}
                className="w-full text-left px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 flex items-center gap-2 font-medium cursor-pointer disabled:opacity-50"
              >
                <PlusCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Log New Setup</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('charts');
                  setShowActionsDropdown(false);
                }}
                className="w-full text-left px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 flex items-center gap-2 font-medium cursor-pointer"
              >
                <BarChart3 className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Open TradingView Workspace</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  openCashFlowModal();
                  setShowActionsDropdown(false);
                }}
                className="w-full text-left px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 flex items-center gap-2 font-medium cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Deposit / Withdraw Capital</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  openStrategyBuilder();
                  setShowActionsDropdown(false);
                }}
                className="w-full text-left px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 flex items-center gap-2 font-medium cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Build Strategy Playbook</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  openAddPairModal();
                  setShowActionsDropdown(false);
                }}
                className="w-full text-left px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 flex items-center gap-2 font-medium cursor-pointer"
              >
                <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Manage Currency Pairs</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Top Compact KPI Strip (2x3 clean grid on phones, 6-col strip on desktop) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Net Realized P&amp;L</span>
          <div className={`text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5 truncate ${metrics.netPnLUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {metrics.netPnLUSD >= 0 ? `+$${metrics.netPnLUSD.toLocaleString()}` : `-$${Math.abs(metrics.netPnLUSD).toLocaleString()}`}
          </div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex justify-between gap-1 tabular-nums">
            <span>Return:</span>
            <span className={metrics.netR >= 0 ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold'}>
              {metrics.netR >= 0 ? `+${metrics.netR}R` : `${metrics.netR}R`}
            </span>
          </div>
        </div>

        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Win Rate</span>
          <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-white mt-0.5">{metrics.winRate}%</div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex items-center gap-1 tabular-nums truncate">
            <span className="text-emerald-400">{metrics.winCount}W</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-rose-400">{metrics.lossCount}L</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-400">{metrics.beCount}BE</span>
          </div>
        </div>

        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Profit Factor</span>
          <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-white mt-0.5">{metrics.profitFactor}</div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex justify-between gap-1 tabular-nums">
            <span>EV:</span>
            <span className="text-amber-400 font-bold">+{metrics.expectancyR}R</span>
          </div>
        </div>

        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Rule Adherence</span>
          <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-white mt-0.5">{metrics.ruleComplianceRate}%</div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">Confluence Pass</div>
        </div>

        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Today&apos;s Limits</span>
          <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-white mt-0.5">
            {metrics.todayTradesCount}/{settings.maxDailyTrades} Trades
          </div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5 flex justify-between gap-1 tabular-nums">
            <span>Losses:</span>
            <span className={metrics.todayLossCount >= settings.maxDailyLosses ? 'text-rose-400 font-bold' : 'text-slate-300'}>
              {metrics.todayLossCount}/{settings.maxDailyLosses}
            </span>
          </div>
        </div>

        <div className="glass-tile rounded-xl p-2.5 min-w-0">
          <span className="text-[10px] font-semibold text-slate-400 uppercase block truncate">Total Equity</span>
          <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-white mt-0.5 truncate">${totalAccountValue.toLocaleString()}</div>
          <div className="text-[10px] font-mono mt-0.5 truncate text-amber-400 font-bold">
            {activeAccount.name}
          </div>
        </div>
      </div>

      {/* Prop Firm Compliance Module (if active account is Prop Firm) */}
      {activeAccount.type === 'PROP_FIRM' && (viewMode === 'ALL' || viewMode === 'PROP_FIRM') && (
        <PropFirmEngineView />
      )}

      {/* Active Trade Lifecycle Tracker */}
      {showJournalSection && <ActiveTradesTracker />}

      {/* Restored Equity Curve Growth Chart */}
      {showPerformanceSection && (
        <section
          aria-label="Equity Curve Growth"
          className="glass-tile rounded-2xl p-3 sm:p-4 border border-white/10 space-y-2.5 min-w-0"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <TrendingUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <h2 className="font-bold text-white uppercase tracking-wider font-mono truncate">
                Equity &amp; R-Multiple Curve
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className="text-[11px] text-amber-400 hover:underline flex items-center gap-1 cursor-pointer font-bold shrink-0 whitespace-nowrap"
            >
              <span>Full Analytics</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <EquityCurveChart
            trades={accountTrades}
            transactions={activeAccount.transactions}
            initialEquity={activeAccount.initialBalance}
            height={210}
          />
        </section>
      )}

      {/* Core Operational Grid (Stacks cleanly 1-per-row on mobile, 3-up on desktop in ALL mode) */}
      {showOperationalRow && (
        <div
          className={`grid grid-cols-1 ${
            viewMode === 'ALL' ? 'md:grid-cols-2 lg:grid-cols-3' : ''
          } gap-3 sm:gap-3.5`}
        >
          {/* Col 1: Strategy Analytics & Edge */}
          {showPerformanceSection && (
            <div className="glass-tile rounded-2xl p-3.5 sm:p-4 space-y-2.5 border border-white/10 flex flex-col justify-between min-w-0">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                  <span className="font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5 min-w-0 truncate">
                    <BarChart3 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Strategy Analytics &amp; Edge</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('analytics')}
                    className="text-[10px] text-amber-400 hover:underline flex items-center gap-1 cursor-pointer font-bold shrink-0 whitespace-nowrap"
                  >
                    <span>Full Lab</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-1.5 sm:space-y-2">
                  <div className="glass-tile-subtle p-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-400 truncate">Net R Multiple:</span>
                    <span className={`font-bold shrink-0 ${metrics.netR >= 0 ? 'text-amber-400' : 'text-rose-400'}`}>
                      {metrics.netR >= 0 ? `+${metrics.netR}R` : `${metrics.netR}R`}
                    </span>
                  </div>

                  <div className="glass-tile-subtle p-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-400 truncate">Expectancy / Trade:</span>
                    <span className="text-emerald-400 font-bold shrink-0">+{metrics.expectancyR}R</span>
                  </div>

                  <div className="glass-tile-subtle p-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-400 truncate">Max Drawdown:</span>
                    <span className="text-rose-400 font-bold shrink-0">
                      -{metrics.maxDrawdownR}R ({metrics.maxDrawdownPercent}%)
                    </span>
                  </div>

                  <div className="glass-tile-subtle p-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className="text-slate-400 truncate">Rule Compliance:</span>
                    <span className="text-white font-bold shrink-0">{metrics.ruleComplianceRate}%</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Col 2: Macro News Blackout */}
          {showNewsSection && (
            <div className="glass-tile rounded-2xl p-3.5 sm:p-4 space-y-2.5 border border-white/10 flex flex-col justify-between min-w-0">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                  <span className="font-bold text-white uppercase tracking-wider flex items-center gap-1.5 font-mono min-w-0 truncate">
                    <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">Macro News Blackout</span>
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowTvCalendar((v) => !v)}
                      className="text-[10px] text-amber-300 hover:underline cursor-pointer font-bold whitespace-nowrap"
                    >
                      {showTvCalendar ? 'Hide Calendar' : 'Live Calendar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddEventForm(!showAddEventForm)}
                      className="text-[10px] text-emerald-400 hover:underline cursor-pointer font-bold flex items-center gap-0.5 whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Event</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('news_ai')}
                      className="text-[10px] text-amber-400 hover:underline cursor-pointer font-bold whitespace-nowrap"
                    >
                      News Feed
                    </button>
                  </div>
                </div>

                {showAddEventForm && (
                  <form onSubmit={handleAddCalendarEvent} className="p-2.5 rounded-xl bg-black/50 border border-white/10 space-y-2 text-[11px] font-mono">
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="date"
                        aria-label="Event date"
                        required
                        value={newEventDate}
                        onChange={(e) => setNewEventDate(e.target.value)}
                        className="bg-black/60 border border-white/15 rounded px-1.5 py-1.5 text-white min-w-0 text-[11px]"
                      />
                      <input
                        type="text"
                        aria-label="Event UTC time"
                        required
                        value={newEventTimeUTC}
                        onChange={(e) => setNewEventTimeUTC(e.target.value)}
                        placeholder="12:30"
                        className="bg-black/60 border border-white/15 rounded px-1.5 py-1.5 text-white min-w-0"
                      />
                      <input
                        type="text"
                        aria-label="Event currency"
                        required
                        maxLength={4}
                        value={newEventCurrency}
                        onChange={(e) => setNewEventCurrency(e.target.value.toUpperCase())}
                        placeholder="USD"
                        className="bg-black/60 border border-white/15 rounded px-1.5 py-1.5 text-white uppercase min-w-0"
                      />
                    </div>
                    <input
                      type="text"
                      aria-label="Event title"
                      required
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      placeholder="e.g. US CPI YoY / FOMC Rate Decision"
                      className="w-full bg-black/60 border border-white/15 rounded px-2 py-1.5 text-white font-sans"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newEventMajor}
                          onChange={(e) => setNewEventMajor(e.target.checked)}
                        />
                        <span>Major (60m buffer)</span>
                      </label>
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 font-bold cursor-pointer"
                      >
                        Save Event
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-1.5">
                  {calendarEvents.length === 0 ? (
                    <div className="glass-tile-subtle p-3 rounded-xl text-center space-y-1">
                      <div className="text-xs font-semibold text-slate-300">
                        {calendarConfigured
                          ? `Connected (${calendarProviderName || 'Provider'}) — no dated events`
                          : 'Economic calendar not configured'}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        View the{' '}
                        <button
                          type="button"
                          onClick={() => setShowTvCalendar(true)}
                          className="text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-semibold cursor-pointer transition-colors"
                        >
                          live TradingView Calendar
                        </button>
                        , add dated events above, or configure a JSON feed in{' '}
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof openSettingsSection === 'function') {
                              openSettingsSection('ai_keys');
                            } else {
                              setActiveTab('settings');
                            }
                          }}
                          className="text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-semibold cursor-pointer transition-colors"
                        >
                          Settings → Integrations &amp; Secrets
                        </button>
                        .
                      </p>
                    </div>
                  ) : (
                    calendarEvents.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="glass-tile-subtle p-2 rounded-xl flex items-center justify-between text-xs font-mono gap-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-white flex items-center gap-1.5 min-w-0">
                            <span className="text-amber-400 shrink-0">{item.currency}</span>
                            <span className="truncate font-sans text-[11px] text-slate-300">{item.title}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-amber-200 font-bold text-[10px] tabular-nums whitespace-nowrap">
                            {item.date} {item.timeUTC}
                          </span>
                          {item.source === 'MANUAL' && (
                            <button
                              type="button"
                              aria-label={`Remove ${item.title}`}
                              onClick={() => removeManualNewsEvent(item.id)}
                              className="text-rose-400 hover:text-rose-300 p-0.5 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {showTvCalendar && (
                  <div className="pt-1">
                    <TradingViewCalendarWidget heightClass="h-[340px]" compact />
                  </div>
                )}
              </div>

              <p className="text-[10px] text-slate-400 font-mono text-center pt-1 border-t border-white/5">
                15m standard / 60m major dated blackout window
              </p>
            </div>
          )}

          {/* Col 3: Recent Journal Executions */}
          {showJournalSection && (
            <div className="glass-tile rounded-2xl p-3.5 sm:p-4 space-y-2.5 border border-white/10 flex flex-col justify-between min-w-0">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                  <span className="font-bold text-white uppercase tracking-wider font-mono truncate">
                    Recent Setups ({accountTrades.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('journal')}
                    className="text-[10px] text-amber-400 hover:underline cursor-pointer font-bold shrink-0 whitespace-nowrap"
                  >
                    View Journal
                  </button>
                </div>

                <div className="space-y-1.5">
                  {recentTrades.length === 0 ? (
                    <div className="glass-tile-subtle p-4 rounded-xl text-center space-y-2">
                      <p className="text-xs text-slate-400">No trade setups logged yet.</p>
                      <button
                        type="button"
                        onClick={() => openCreateTradeModal()}
                        disabled={metrics.isDailyLossCapTripped}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Log First Setup</span>
                      </button>
                    </div>
                  ) : (
                    recentTrades.slice(0, 4).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => openEditTradeModal(t)}
                        className="w-full text-left glass-tile-subtle p-2 rounded-xl cursor-pointer hover:border-amber-500/30 transition-all text-xs font-mono flex items-center justify-between gap-2 min-w-0"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              t.direction === 'BUY'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : 'bg-blue-500/20 text-blue-400'
                            }`}
                          >
                            {t.direction}
                          </span>
                          <span className="text-white font-bold truncate">{t.pair}</span>
                          <span className="text-slate-400 text-[10px] shrink-0">{t.timeUTC}</span>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            t.status === 'WIN'
                              ? 'text-emerald-400'
                              : t.status === 'LOSS'
                              ? 'text-rose-400'
                              : t.status === 'OPEN'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {t.status === 'OPEN'
                            ? t.tracking?.currentR !== undefined
                              ? `${t.tracking.currentR >= 0 ? '+' : ''}${t.tracking.currentR}R`
                              : 'ACTIVE'
                            : t.status === 'WIN'
                            ? `+${t.realizedR ?? t.projectedRR}R`
                            : t.status === 'LOSS'
                            ? `${t.realizedR ?? -1.0}R`
                            : t.realizedR && t.realizedR !== 0
                            ? `${t.realizedR > 0 ? '+' : ''}${t.realizedR}R`
                            : 'BE'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Restored Edge Distribution & Breakdown Matrices */}
      {showPerformanceSection && <BreakdownCharts trades={accountTrades} />}
    </div>
  );
};
