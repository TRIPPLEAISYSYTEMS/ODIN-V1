import React, { useState, useEffect, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import {
  PlusCircle,
  ShieldAlert,
  Sparkles,
  Settings as SettingsIcon,
  LayoutDashboard,
  LineChart,
  BarChart3,
  BookOpen,
  Shield,
  Radio,
  Sliders,
  LogIn,
  User,
  ChevronDown,
  Check,
  Wallet,
} from 'lucide-react';
import { AccountCustomizerModal } from './AccountCustomizerModal';
import { PWAInstallButton } from './PWAInstallButton';

const FlamingArrowIcon: React.FC<{ expanded: boolean }> = ({ expanded }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    data-testid="nav-flaming-arrow"
    data-direction={expanded ? 'up' : 'down'}
    className={`w-5 h-5 transition-transform duration-300 ease-out ${
      expanded ? 'rotate-180' : 'rotate-0'
    }`}
  >
    <defs>
      <linearGradient id="odinFlameArrowGrad" x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ef4444" />
        <stop offset="48%" stopColor="#f97316" />
        <stop offset="100%" stopColor="#fde047" />
      </linearGradient>
    </defs>
    {/* Stylized flame aura rising behind the arrow */}
    <path
      d="M12 2c1.2 2 2.9 3.1 2.9 5.3 0 .8-.2 1.5-.6 2.1.7-.4 1.3-1.1 1.6-2 .9 1.2 1.5 2.7 1.5 4.2 0 1.4-.5 2.8-1.3 3.9l-1.4-1.4c.5-.7.8-1.6.8-2.5 0-.7-.2-1.4-.6-2-.2.8-.7 1.4-1.4 1.8V6.2L12 4.3l-1.5 1.9v5.2c-.7-.4-1.2-1-1.4-1.8-.4.6-.6 1.3-.6 2 0 .9.3 1.8.8 2.5l-1.4 1.4c-.8-1.1-1.3-2.5-1.3-3.9 0-1.5.6-3 1.5-4.2.3.9.9 1.6 1.6 2-.4-.6-.6-1.3-.6-2.1C9.1 5.1 10.8 4 12 2z"
      fill="url(#odinFlameArrowGrad)"
      opacity="0.92"
    />
    {/* Iconic directional arrow pointing down when collapsed, up when expanded */}
    <path
      d="M12 6.5v13m0 0l-5-5m5 5l5-5"
      stroke="url(#odinFlameArrowGrad)"
      strokeWidth="2.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Header: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    openCreateTradeModal,
    metrics,
    user,
    userProfile,
    isSupabaseActive,
    settings,
    accounts,
    activeAccountId,
    activeAccount,
    switchAccount,
  } = useTrading();

  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [isNavExpanded, setIsNavExpanded] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountListboxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isAccountMenuOpen) return;
    const closeAndRestore = () => {
      setIsAccountMenuOpen(false);
      window.requestAnimationFrame(() => accountTriggerRef.current?.focus());
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setIsAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndRestore();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.requestAnimationFrame(() => {
      const options = Array.from(
        accountListboxRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
      );
      if (options.length > 0) {
        const activeOption = options.find((el) => el.getAttribute('aria-selected') === 'true');
        (activeOption || options[0]).focus();
      }
    });
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  const handleListboxKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const options = Array.from(
      accountListboxRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []
    );
    if (options.length === 0) return;
    const currentIdx = options.findIndex((el) => el === document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      options[(currentIdx + 1) % options.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      options[(currentIdx - 1 + options.length) % options.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      options[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      options[options.length - 1].focus();
    } else if (e.key === 'Tab') {
      setIsAccountMenuOpen(false);
    }
  };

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

  const accountDisplayName = user
    ? userProfile?.display_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'Account'
    : 'Sign In';

  const formatAccountType = (type: string) =>
    type === 'PROP_FIRM' ? 'Prop Firm' : type === 'LIVE' ? 'Live' : 'Demo';

  return (
    <>
      <header className="md:sticky md:top-0 z-30 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 xl:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 bg-black/80 backdrop-blur-2xl border-b border-white/10 shadow-[0_4px_30px_rgba(0,0,0,0.5)]">
        {/* Slot 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          aria-label="ODIN Terminal Dashboard"
          title="ODIN Terminal Dashboard"
          className="order-1 flex items-center gap-2 px-2.5 py-1.5 min-h-[40px] sm:min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-amber-500/10 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <span className="text-xs font-black tracking-[0.22em] text-amber-300 font-mono uppercase whitespace-nowrap">
            ODIN
          </span>
          {settings.username && (
            <span className="hidden lg:inline text-[10px] font-mono font-semibold text-slate-400 uppercase whitespace-nowrap border-l border-white/10 pl-2 max-w-[110px] truncate">
              {settings.username}
            </span>
          )}
        </button>

        {/* Slot 2: Right Actions (Auth, + Trade, Mobile Flaming Nav Toggle) */}
        <div className="order-2 xl:order-4 flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto sm:ml-0">
          {metrics.isDailyLossCapTripped && (
            <div className="hidden lg:flex items-center gap-1 px-2.5 py-1 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs font-semibold whitespace-nowrap">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono text-[10px]">CAP TRIP</span>
            </div>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setActiveTab('login')}
            aria-label={user ? `Account profile (${user.email})` : 'Sign in with Google or Email'}
            title={
              user
                ? `Signed in as ${user.email}`
                : isSupabaseActive
                ? 'Sign in with Google or Email'
                : 'Open Account & Cloud Sign-In'
            }
            className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[40px] sm:min-h-[36px] text-xs font-semibold rounded-xl border backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              user
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:border-emerald-400/60'
                : 'bg-white/[0.05] text-slate-300 hover:text-white border-white/10 hover:border-amber-400/40'
            }`}
          >
            {user && (userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture) ? (
              <img
                src={userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture}
                alt={`${accountDisplayName} profile avatar`}
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-full object-cover shrink-0"
              />
            ) : user ? (
              <User className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <LogIn className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden md:inline font-mono text-[10px] whitespace-nowrap max-w-[110px] truncate">
              {accountDisplayName}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openCreateTradeModal()}
            disabled={metrics.isDailyLossCapTripped}
            aria-label="Log New Trade Setup"
            title={metrics.isDailyLossCapTripped ? 'Hard Gate: 3 losses reached today.' : 'Log new setup'}
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] sm:min-h-[36px] text-xs font-bold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              metrics.isDailyLossCapTripped
                ? 'bg-slate-800 text-slate-400 cursor-not-allowed border border-slate-700'
                : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.3)] active:scale-95'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="font-mono">+ Trade</span>
          </button>

          <button
            type="button"
            onClick={() => setIsNavExpanded((prev) => !prev)}
            aria-expanded={isNavExpanded}
            aria-label={isNavExpanded ? 'Collapse navigation menu' : 'Expand all navigation pages'}
            title={isNavExpanded ? 'Collapse sections menu' : 'Expand all sections'}
            className={`xl:hidden flex items-center justify-center w-10 h-10 sm:w-9 sm:h-9 rounded-xl border transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              isNavExpanded
                ? 'bg-amber-500/20 border-amber-400/60 shadow-[0_0_14px_rgba(249,115,22,0.35)]'
                : 'bg-white/[0.06] hover:bg-amber-500/15 border-white/10 hover:border-amber-400/40'
            }`}
          >
            <FlamingArrowIcon expanded={isNavExpanded} />
          </button>
        </div>

        {/* Slot 3: Active Account Switcher (Full breathable row on mobile, inline on tablet/desktop) */}
        <div
          ref={accountMenuRef}
          className="order-3 xl:order-2 w-full sm:w-auto flex items-center gap-1.5 min-w-0 relative"
        >
          <button
            ref={accountTriggerRef}
            type="button"
            onClick={() => setIsAccountMenuOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !isAccountMenuOpen) {
                e.preventDefault();
                setIsAccountMenuOpen(true);
              }
            }}
            aria-label="Active Trading Account"
            aria-haspopup="listbox"
            aria-expanded={isAccountMenuOpen}
            className="flex-1 sm:flex-initial min-w-0 flex items-center justify-between gap-2 px-3 py-1.5 min-h-[40px] sm:min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 hover:border-amber-400/40 backdrop-blur-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Wallet className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-amber-300 font-mono truncate max-w-[150px] sm:max-w-[140px]">
                {activeAccount.name}
              </span>
            </span>

            <span className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs font-black font-mono text-emerald-400 tracking-tight whitespace-nowrap tabular-nums">
                ${activeAccount.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                  isAccountMenuOpen ? 'rotate-180 text-amber-300' : ''
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsCustomizerOpen(true)}
            aria-label="Customize Account Parameters"
            title="Customize Account Parameters (Balance, Mode, Strategy)"
            className="flex items-center justify-center min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] p-2 rounded-xl bg-white/[0.04] hover:bg-amber-500/20 text-slate-400 hover:text-amber-300 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {/* ODIN-themed Account Selection Popup */}
          {isAccountMenuOpen && (
            <>
              <div
                aria-hidden="true"
                onClick={() => setIsAccountMenuOpen(false)}
                className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] sm:hidden"
              />
              <div
                ref={accountListboxRef}
                role="listbox"
                aria-label="Trading Accounts"
                onKeyDown={handleListboxKeyDown}
                className="fixed inset-x-3 top-28 sm:inset-x-auto sm:absolute sm:top-full sm:left-0 sm:mt-2 sm:w-72 z-50 rounded-2xl bg-[#090d16]/95 backdrop-blur-2xl border border-amber-400/35 shadow-[0_24px_60px_rgba(0,0,0,0.92)] p-2 space-y-1"
              >
                <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-white/10 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  <span>Trading Accounts</span>
                  <span className="text-amber-300 font-bold">{accounts.length}</span>
                </div>

                <div className="max-h-60 overflow-y-auto space-y-1 py-0.5">
                  {accounts.map((acc) => {
                    const isSelected = acc.id === activeAccountId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          switchAccount(acc.id);
                          setIsAccountMenuOpen(false);
                          window.requestAnimationFrame(() => accountTriggerRef.current?.focus());
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 min-h-[44px] rounded-xl text-left transition-all cursor-pointer border ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-400/45 text-white'
                            : 'bg-white/[0.02] hover:bg-white/[0.07] border-transparent text-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{acc.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {formatAccountType(acc.type)}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-bold font-mono text-emerald-400 tabular-nums">
                            ${acc.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1.5 mt-1 border-t border-white/10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      setIsCustomizerOpen(true);
                    }}
                    className="flex-1 px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-amber-500/15 border border-white/10 hover:border-amber-400/35 text-[11px] font-semibold text-amber-300 text-center transition-colors cursor-pointer"
                  >
                    Customize Active
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      setActiveTab('settings');
                    }}
                    className="flex-1 px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] font-semibold text-slate-300 text-center transition-colors cursor-pointer"
                  >
                    Manage All
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Slot 4: Primary Navigation (Hidden on mobile/tablet until Flaming Arrow toggled; always visible row on xl+) */}
        <nav
          aria-label="Primary Terminal Navigation"
          className={
            isNavExpanded
              ? 'order-4 xl:order-3 w-full xl:w-auto grid grid-cols-2 sm:grid-cols-4 xl:flex xl:items-center gap-1.5 xl:gap-1 bg-white/[0.04] border border-white/10 rounded-2xl p-1.5 xl:p-1 backdrop-blur-md'
              : 'order-4 xl:order-3 hidden xl:flex xl:items-center gap-1 bg-white/[0.03] border border-white/10 rounded-2xl p-1 backdrop-blur-md'
          }
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  setActiveTab(item.tab);
                  setIsNavExpanded(false);
                }}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                className={`flex items-center gap-1.5 px-2.5 xl:p-2 py-2 min-h-[40px] sm:min-h-[36px] rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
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

      <AccountCustomizerModal
        isOpen={isCustomizerOpen}
        onClose={() => setIsCustomizerOpen(false)}
      />
    </>
  );
};
