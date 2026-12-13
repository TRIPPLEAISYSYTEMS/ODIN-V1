import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import {
  PlusCircle,
  ShieldAlert,
  Coins,
  Sparkles,
  Database,
  Settings as SettingsIcon,
  LayoutDashboard,
  LineChart,
  BarChart3,
  BookOpen,
  Shield,
  Radio,
  Sliders,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { OdinSigil } from './OdinSigil';
import { AccountCustomizerModal } from './AccountCustomizerModal';
import { PWAInstallButton } from './PWAInstallButton';

export const Header: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    openCreateTradeModal,
    openAddPairModal,
    metrics,
    user,
    userProfile,
    isSupabaseActive,
    openAuthModal,
    settings,
    openSettingsModal,
    accounts,
    activeAccountId,
    activeAccount,
    switchAccount,
    openCashFlowModal,
  } = useTrading();

  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [isNavExpanded, setIsNavExpanded] = useState(false);

  interface NavItem {
    tab: 'dashboard' | 'charts' | 'analytics' | 'journal' | 'backtest' | 'risk_rules' | 'news_ai' | 'settings';
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }

  const navItems: NavItem[] = [
    { tab: 'dashboard', label: 'Dashboard Overview', shortLabel: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { tab: 'charts', label: 'Live 16 Grid Charts', shortLabel: 'Charts', icon: <LineChart className="w-4 h-4 shrink-0" /> },
    { tab: 'analytics', label: 'Analytics & Strategy Edge', shortLabel: 'Analytics', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
    { tab: 'journal', label: 'Trade Executions Journal', shortLabel: 'Journal', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
    { tab: 'backtest', label: 'AI Backtesting Lab', shortLabel: 'Backtest', icon: <Sparkles className="w-4 h-4 shrink-0" /> },
    { tab: 'risk_rules', label: 'Rules & Risk Discipline Hub', shortLabel: 'Risk Rules', icon: <Shield className="w-4 h-4 shrink-0" /> },
    { tab: 'news_ai', label: 'AI Live News & Watchdog', shortLabel: 'News & AI', icon: <Radio className="w-4 h-4 shrink-0" /> },
    { tab: 'settings', label: 'System & Playbook Settings', shortLabel: 'Settings', icon: <SettingsIcon className="w-4 h-4 shrink-0" /> },
  ];

  return (
    <>
      <header className="md:sticky md:top-0 z-30 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 bg-black/75 backdrop-blur-2xl border-b border-white/10 shadow-[0_4px_30px_rgba(0,0,0,0.5)]">
        {/* Zone 1: Sideways-scrollable ODIN Sigil + Trader Profile + Account Selector on narrow viewports */}
        <div className="order-1 flex items-center gap-2 min-w-0 flex-1 xl:flex-initial overflow-x-auto scroll-strip pb-0.5 sm:pb-0">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('dashboard');
            }}
            aria-label="ODIN Terminal Dashboard"
            title="ODIN Terminal Dashboard"
            className="group flex items-center justify-center p-0.5 hover:scale-105 transition-all shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <OdinSigil size="sm" className="border border-amber-400/40 group-hover:border-amber-400/80 group-hover:shadow-[0_0_20px_rgba(245,158,11,0.5)] transition-all" />
          </a>

          {/* TRADER PROFILE PLACARD */}
          <button
            type="button"
            onClick={openSettingsModal}
            aria-label="Trader Settings and Identity"
            title="Trader Settings & Identity"
            className="group relative flex items-center gap-2 px-2.5 py-1.5 min-h-[36px] rounded-xl bg-gradient-to-r from-amber-500/15 via-black/80 to-amber-500/15 hover:from-amber-500/25 border border-amber-400/40 shadow-[0_0_15px_rgba(245,158,11,0.2)] backdrop-blur-xl transition-all cursor-pointer select-none shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <div className="flex flex-col text-left leading-none font-mono">
              <span className="text-[11px] font-extrabold tracking-wider bg-gradient-to-r from-amber-200 via-amber-300 to-amber-100 bg-clip-text text-transparent uppercase whitespace-nowrap">
                {settings.username || 'TRADER'}
              </span>
              <span className="text-[8px] text-amber-300/80 tracking-tight mt-0.5 whitespace-nowrap">
                {settings.title || 'ICT SPEC'}
              </span>
            </div>
            <SettingsIcon className="w-3 h-3 text-amber-400/70 group-hover:text-amber-300 group-hover:rotate-45 transition-all ml-0.5 shrink-0" />
          </button>

          {/* Customizable Account Dropdown & Balance Widget */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 min-h-[36px] rounded-xl bg-white/[0.04] border border-white/10 hover:border-amber-400/40 backdrop-blur-xl transition-all shrink-0">
            <select
              aria-label="Active Trading Account"
              value={activeAccountId}
              onChange={(e) => switchAccount(e.target.value)}
              className="bg-transparent text-xs font-bold text-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded cursor-pointer font-mono max-w-[140px] sm:max-w-none"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-slate-900 text-slate-200">
                  {acc.type === 'LIVE' ? '⚡' : acc.type === 'PROP_FIRM' ? '🏆' : '🎮'} {acc.name}
                </option>
              ))}
            </select>

            <span className="text-xs font-black font-mono text-emerald-400 tracking-tight whitespace-nowrap tabular-nums">
              ${activeAccount.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </span>

            {/* Customize Account Parameters Gear/Sliders */}
            <button
              type="button"
              onClick={() => setIsCustomizerOpen(true)}
              aria-label="Customize Account Parameters"
              title="Customize Account Parameters (Balance, Mode, Strategy)"
              className="p-1.5 rounded-lg bg-white/5 hover:bg-amber-500/20 text-slate-400 hover:text-amber-300 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer ml-0.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <Sliders className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={openCashFlowModal}
              aria-label="Deposit or Withdraw Cash"
              title="Deposit or Withdraw Cash"
              className="text-[10px] font-mono font-bold px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-500/40 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              + Cash
            </button>
          </div>
        </div>

        {/* Zone 3: Quick Action Buttons & Nav Expand Toggle */}
        <div className="order-2 xl:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={openAuthModal}
            aria-label={user ? `Cloud Sync connected as ${user.email}` : 'Sign in with Google or Email'}
            title={
              user
                ? `Connected to Supabase (${user.email}).`
                : isSupabaseActive
                ? 'Sign in with Google or Email via Supabase.'
                : 'Connect Supabase for Google & Email Sign-In.'
            }
            className={`flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-xl border backdrop-blur-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              user
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-white/[0.05] text-slate-300 hover:text-white border-white/10 hover:border-amber-400/40'
            }`}
          >
            {user && (userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture) ? (
              <img
                src={userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture}
                alt={userProfile?.display_name || user.email || 'Account'}
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-full object-cover shrink-0"
              />
            ) : (
              <Database className={`w-3.5 h-3.5 shrink-0 ${user ? 'text-emerald-400' : 'text-amber-400'}`} />
            )}
            <span className="hidden md:inline font-mono text-[10px] whitespace-nowrap max-w-[110px] truncate">
              {user
                ? userProfile?.display_name || user.user_metadata?.full_name || user.email?.split('@')[0]
                : 'Sign In'}
            </span>
          </button>

          <button
            type="button"
            onClick={openAddPairModal}
            aria-label="Manage Watchlist Currency Pairs"
            title="Add Watchlist Currency Pair"
            className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-mono font-semibold rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-amber-300 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>+ Pair</span>
          </button>

          {metrics.isDailyLossCapTripped && (
            <div className="hidden lg:flex items-center gap-1 px-2.5 py-1 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs font-semibold whitespace-nowrap">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono text-[10px]">CAP TRIP</span>
            </div>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => openCreateTradeModal()}
            disabled={metrics.isDailyLossCapTripped}
            aria-label="Log New Trade Setup"
            title={metrics.isDailyLossCapTripped ? "Hard Gate: 3 losses reached today." : "Log new setup"}
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              metrics.isDailyLossCapTripped
                ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.3)] active:scale-95'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono">+ Trade</span>
          </button>

          <button
            type="button"
            onClick={() => setIsNavExpanded((prev) => !prev)}
            aria-expanded={isNavExpanded}
            aria-label={isNavExpanded ? 'Collapse navigation menu' : 'Expand all navigation pages'}
            title={isNavExpanded ? 'Collapse navigation strip' : 'Expand all navigation pages'}
            className="xl:hidden flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 transition-all cursor-pointer whitespace-nowrap"
          >
            {isNavExpanded ? <ChevronUp className="w-3.5 h-3.5 text-amber-400" /> : <ChevronDown className="w-3.5 h-3.5 text-amber-400" />}
            <span className="text-[11px] font-mono">Nav</span>
          </button>
        </div>

        {/* Zone 2: Horizontal Sideways-Scrollable Navbar (expands downward when toggled on smaller screens) */}
        <nav
          aria-label="Primary Terminal Navigation"
          className={
            isNavExpanded
              ? 'order-3 xl:order-2 w-full xl:w-auto grid grid-cols-2 sm:grid-cols-4 xl:flex xl:items-center gap-1.5 xl:gap-1 bg-white/[0.04] border border-white/10 rounded-2xl p-1.5 xl:p-1 backdrop-blur-md'
              : 'order-3 xl:order-2 w-full xl:w-auto min-w-0 flex items-center gap-1 bg-white/[0.03] border border-white/10 rounded-2xl p-1 backdrop-blur-md overflow-x-auto scroll-strip'
          }
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  setActiveTab(item.tab as any);
                  setIsNavExpanded(false);
                }}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                className={`flex items-center gap-1.5 px-2.5 xl:p-2 py-2 min-h-[36px] rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  isActive
                    ? 'bg-amber-500/25 text-amber-300 border border-amber-400/60 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                    : 'text-slate-300 xl:text-slate-400 hover:text-white hover:bg-white/10 border border-transparent'
                }`}
              >
                {item.icon}
                <span className="text-[11px] font-semibold xl:hidden">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Account Customization Modal */}
      <AccountCustomizerModal
        isOpen={isCustomizerOpen}
        onClose={() => setIsCustomizerOpen(false)}
      />
    </>
  );
};
