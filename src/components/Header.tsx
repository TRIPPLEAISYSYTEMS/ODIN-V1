import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useTrading } from '../context/TradingContext';
import type { NotificationCategory, OdinNotification } from '../types/trade';
import {
  Plus,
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
  LogOut,
  User,
  ChevronDown,
  Check,
  Wallet,
  ScanSearch,
  Bell,
  Search,
  CheckCheck,
  X,
  Trash2,
  AlertTriangle,
  Info,
  CheckCircle2,
  Radar,
  HelpCircle,
} from 'lucide-react';
import { AccountCustomizerModal } from './AccountCustomizerModal';
import { PWAInstallButton } from './PWAInstallButton';
import { OdinSigil } from './OdinSigil';

export const Header: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    openCreateTradeModal,
    metrics,
    user,
    userProfile,
    signOutUser,
    isSupabaseActive,
    settings,
    accounts,
    activeAccountId,
    activeAccount,
    switchAccount,
    openSettingsSection,
    notifications = [],
    unreadNotificationsCount = 0,
    markNotificationRead,
    markAllNotificationsRead,
    dismissNotification,
    clearAllNotifications,
    openCoachForTrade,
    openScoutAlert,
    openTutorial,
  } = useTrading();

  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);
  const [isNavExpanded, setIsNavExpanded] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'ALL' | 'TRADE' | 'SCOUT' | 'RISK' | 'SESSION_NEWS' | 'COACH'>('ALL');
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountListboxRef = useRef<HTMLDivElement | null>(null);
  const notifMenuRef = useRef<HTMLDivElement | null>(null);
  const notifTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isNotificationsOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (notifMenuRef.current && !notifMenuRef.current.contains(e.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsNotificationsOpen(false);
        window.requestAnimationFrame(() => notifTriggerRef.current?.focus());
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isNotificationsOpen]);

  const hasCriticalUnread = useMemo(
    () => notifications.some((n) => !n.read && n.severity === 'critical'),
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (notifFilter === 'ALL') return true;
      if (notifFilter === 'TRADE') return n.category === 'TRADE' || n.category === 'PRICE_ALERT';
      if (notifFilter === 'SCOUT') return n.category === 'SCOUT';
      if (notifFilter === 'RISK') return n.category === 'RISK';
      if (notifFilter === 'SESSION_NEWS') return n.category === 'SESSION' || n.category === 'NEWS';
      if (notifFilter === 'COACH') return n.category === 'COACH';
      return true;
    });
  }, [notifications, notifFilter]);

  const handleNotificationAction = (n: OdinNotification) => {
    markNotificationRead?.(n.id);
    setIsNotificationsOpen(false);
    if (n.actionScoutAlertId && typeof openScoutAlert === 'function') {
      openScoutAlert(n.actionScoutAlertId);
      return;
    }
    if (n.actionTradeId && typeof openCoachForTrade === 'function') {
      openCoachForTrade(n.actionTradeId);
      return;
    }
    if (n.actionSettingsSection && typeof openSettingsSection === 'function') {
      openSettingsSection(n.actionSettingsSection);
      return;
    }
    if (n.actionTab) {
      setActiveTab(n.actionTab);
    }
  };

  const formatCategoryBadge = (cat: NotificationCategory) => {
    if (cat === 'PRICE_ALERT') return 'PRICE ALERT';
    if (cat === 'SCOUT') return 'SCOUT';
    return cat;
  };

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
    tab: 'dashboard' | 'charts' | 'screener' | 'scout' | 'analytics' | 'journal' | 'backtest' | 'risk_rules' | 'news_ai' | 'settings';
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }

  const navItems: NavItem[] = [
    { tab: 'dashboard', label: 'Dashboard Overview', shortLabel: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { tab: 'charts', label: 'Live 16 Grid Charts', shortLabel: 'Charts', icon: <LineChart className="w-4 h-4 shrink-0" /> },
    { tab: 'screener', label: 'Multi-Asset Screener & Heatmap', shortLabel: 'Screener', icon: <ScanSearch className="w-4 h-4 shrink-0" /> },
    { tab: 'scout', label: 'Scout Agent Scanner', shortLabel: 'Scout', icon: <Radar className="w-4 h-4 shrink-0" /> },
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
      <header className="md:sticky md:top-0 z-30 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 xl:gap-4 px-2.5 sm:px-5 py-2 sm:py-2.5 odin-header-surface backdrop-blur-2xl border-b border-white/10 shadow-[0_4px_30px_rgba(0,0,0,0.5)] transition-colors duration-300">
        {/* Mobile/Tablet Top Row: spread icons cleanly across full width; xl+ unwraps into top-level flex slots */}
        <div className="order-1 w-full min-w-0 flex items-center justify-between gap-1 sm:gap-2 xl:contents">
          {/* Slot 1: Brand Wordmark (+ Logo on desktop where mobile logo menu trigger is hidden) */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            aria-label="ODIN Terminal Dashboard"
            title="ODIN Terminal Dashboard"
            className="xl:order-1 flex items-center gap-2 px-2 sm:px-2.5 py-1.5 min-h-[36px] rounded-xl bg-white/[0.04] hover:bg-amber-500/10 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <span className="hidden xl:inline-flex shrink-0">
              <OdinSigil
                size="xs"
                decorative
                withGlow={false}
                className="border border-amber-400/40"
              />
            </span>
            <span className="text-xs font-black tracking-[0.2em] sm:tracking-[0.22em] text-amber-300 font-mono uppercase whitespace-nowrap">
              ODIN
            </span>
            {settings.username && (
              <span className="hidden lg:inline text-[10px] font-mono font-semibold text-slate-400 uppercase whitespace-nowrap border-l border-white/10 pl-2 max-w-[110px] truncate">
                {settings.username}
              </span>
            )}
          </button>

          {/* Slot 2: Distributed Right Actions (Quick Jump, Notifications, Auth, +, Logo Menu Toggle on < xl) */}
          <div className="contents xl:order-4 xl:flex xl:items-center xl:gap-2 xl:shrink-0">
            {metrics.isDailyLossCapTripped && (
              <div className="hidden lg:flex items-center gap-1 px-2.5 py-1 bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-xl text-xs font-semibold whitespace-nowrap">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono text-[10px]">CAP TRIP</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('odin:open-command-palette'));
                }
              }}
              aria-label="Quick Jump Command Palette (Ctrl+K)"
              title="Quick Jump & Actions (Ctrl+K / Cmd+K)"
              className="flex items-center justify-center gap-1.5 w-9 h-9 min-w-[36px] min-h-[36px] 2xl:w-auto 2xl:px-2.5 text-xs font-semibold rounded-xl bg-white/[0.04] hover:bg-amber-500/15 text-slate-300 hover:text-amber-300 border border-white/10 hover:border-amber-400/40 transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <Search className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="hidden 2xl:inline font-mono text-[10px] text-slate-400">⌘K</span>
            </button>

            <div ref={notifMenuRef} className="relative shrink-0">
              <button
                ref={notifTriggerRef}
                type="button"
                onClick={() => setIsNotificationsOpen((prev) => !prev)}
                aria-label={`Notifications (${unreadNotificationsCount} unread)`}
                aria-expanded={isNotificationsOpen}
                aria-haspopup="dialog"
                title="ODIN Notification Center"
                className={`relative flex items-center justify-center w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  hasCriticalUnread
                    ? 'bg-rose-500/15 border-rose-500/50 text-rose-300 shadow-[0_0_14px_rgba(244,63,94,0.3)]'
                    : isNotificationsOpen
                    ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    : 'bg-white/[0.04] hover:bg-amber-500/15 border-white/10 hover:border-amber-400/40 text-slate-300 hover:text-amber-300'
                }`}
              >
                <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
                {unreadNotificationsCount > 0 && (
                  <span
                    data-testid="notification-unread-badge"
                    className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-mono font-black flex items-center justify-center tabular-nums shadow-md ${
                      hasCriticalUnread ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                )}
              </button>

              {isNotificationsOpen && (
                <div
                  role="dialog"
                  aria-label="Notification Center"
                  className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-96 z-50 rounded-2xl bg-[#090d16]/95 backdrop-blur-2xl border border-amber-400/35 shadow-[0_24px_60px_rgba(0,0,0,0.92)] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                    <div className="flex items-center gap-2">
                      <Bell className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      <span className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                        Notifications
                      </span>
                      {unreadNotificationsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-mono font-bold tabular-nums">
                          {unreadNotificationsCount} new
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {unreadNotificationsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead?.()}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-slate-200 cursor-pointer"
                          title="Mark all notifications as read"
                        >
                          <CheckCheck className="w-3 h-3 text-emerald-400" />
                          <span>Read All</span>
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={() => clearAllNotifications?.()}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-[10px] font-mono text-slate-300 hover:text-rose-300 cursor-pointer"
                          title="Clear all notifications"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Close notifications"
                        onClick={() => setIsNotificationsOpen(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Category Filter Strip */}
                  <div className="flex items-center gap-1 overflow-x-auto scroll-strip pb-0.5">
                    {(
                      [
                        { id: 'ALL', label: 'All' },
                        { id: 'SCOUT', label: 'Scout' },
                        { id: 'TRADE', label: 'Trades' },
                        { id: 'RISK', label: 'Risk' },
                        { id: 'SESSION_NEWS', label: 'Session/News' },
                        { id: 'COACH', label: 'Coach' },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setNotifFilter(cat.id)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          notifFilter === cat.id
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white/[0.05] text-slate-300 hover:text-white'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {/* Notification Items */}
                  <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
                    {filteredNotifications.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400 space-y-1">
                        <p>No notifications in this category yet.</p>
                        <p className="text-[11px] text-slate-500">
                          Trade closes, Kill Zones, News Blackouts, Price Alerts &amp; Tilt warnings appear here.
                        </p>
                      </div>
                    ) : (
                      filteredNotifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border transition-colors text-xs space-y-1.5 ${
                            n.read
                              ? 'bg-white/[0.02] border-white/10 text-slate-300'
                              : n.severity === 'critical'
                              ? 'bg-rose-500/12 border-rose-500/40 text-white'
                              : n.severity === 'warning'
                              ? 'bg-amber-500/10 border-amber-500/35 text-white'
                              : 'bg-white/[0.06] border-amber-400/25 text-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {n.severity === 'critical' ? (
                                <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              ) : n.severity === 'warning' ? (
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              ) : n.severity === 'success' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              )}
                              <span className="font-bold truncate">{n.title}</span>
                            </div>
                            <button
                              type="button"
                              aria-label={`Dismiss notification ${n.title}`}
                              onClick={() => dismissNotification?.(n.id)}
                              className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>

                          <p className="text-[11px] text-slate-300 leading-snug">{n.message}</p>

                          <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] font-mono">
                            <span className="text-slate-400">
                              {formatCategoryBadge(n.category)} · {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {!n.read && (
                                <button
                                  type="button"
                                  onClick={() => markNotificationRead?.(n.id)}
                                  className="text-slate-300 hover:text-white cursor-pointer"
                                >
                                  Mark read
                                </button>
                              )}
                              {(n.actionTab || n.actionSettingsSection || n.actionTradeId) && (
                                <button
                                  type="button"
                                  onClick={() => handleNotificationAction(n)}
                                  className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-300 font-bold cursor-pointer"
                                >
                                  {n.actionLabel || 'Open'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Footer Link to Notification Settings */}
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsNotificationsOpen(false);
                        if (typeof openSettingsSection === 'function') {
                          openSettingsSection('notifications');
                        } else {
                          setActiveTab('settings');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Notification Settings</span>
                    </button>
                    <span className="text-[10px] font-mono text-slate-400">
                      {settings.notificationPreferences?.enabled === false ? 'Paused' : 'Active'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={openTutorial}
              aria-label="Open Quick Start Tutorial"
              title="Quick Start Guide"
              className="flex items-center justify-center gap-1.5 w-9 h-9 min-w-[36px] min-h-[36px] md:w-auto md:px-2.5 text-xs font-semibold rounded-xl bg-white/[0.04] hover:bg-amber-500/15 text-slate-300 hover:text-amber-200 border border-white/10 hover:border-amber-400/40 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <HelpCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline font-mono text-[10px]">Guide</span>
            </button>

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
              className={`flex items-center justify-center gap-1.5 w-9 h-9 min-w-[36px] min-h-[36px] md:w-auto md:px-2.5 text-xs font-semibold rounded-xl border backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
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

            {user && (
              <button
                type="button"
                onClick={() => void signOutUser()}
                aria-label="Sign Out"
                title="Sign Out of ODIN Terminal"
                className="flex items-center justify-center gap-1.5 w-9 h-9 min-w-[36px] min-h-[36px] md:w-auto md:px-2.5 text-xs font-semibold rounded-xl bg-white/[0.04] hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 border border-white/10 hover:border-rose-500/40 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline font-mono text-[10px]">Sign Out</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openCreateTradeModal()}
              disabled={metrics.isDailyLossCapTripped}
              aria-label="Log New Trade Setup"
              title={
                metrics.isDailyLossCapTripped
                  ? `Hard Gate: ${settings.maxDailyLosses} losses reached today.`
                  : 'Log new setup (Alt+N)'
              }
              className={`flex items-center justify-center w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl transition-all shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                metrics.isDailyLossCapTripped
                  ? 'bg-slate-800 text-slate-400 cursor-not-allowed border border-slate-700'
                  : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.3)] active:scale-95'
              }`}
            >
              <Plus className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setIsNavExpanded((prev) => !prev)}
              aria-expanded={isNavExpanded}
              aria-label={isNavExpanded ? 'Collapse navigation menu' : 'Expand all navigation pages'}
              title={isNavExpanded ? 'Collapse sections menu' : 'Expand all sections'}
              className={`xl:hidden flex items-center justify-center w-9 h-9 min-w-[36px] min-h-[36px] rounded-xl border transition-all cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                isNavExpanded
                  ? 'bg-amber-500/20 border-amber-400/70 shadow-[0_0_16px_rgba(245,158,11,0.4)] scale-105'
                  : 'bg-white/[0.06] hover:bg-amber-500/15 border-white/15 hover:border-amber-400/50'
              }`}
            >
              <OdinSigil
                size="sm"
                decorative
                withGlow={isNavExpanded}
                className="w-6 h-6 rounded-lg border border-amber-400/45"
              />
            </button>
          </div>
        </div>

        {/* Slot 3: Active Account Switcher (Full breathable row on mobile/tablet, compact inline on xl+) */}
        <div
          ref={accountMenuRef}
          className="order-3 xl:order-2 w-full xl:w-auto flex items-center gap-2 min-w-0 relative"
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
                      if (typeof openSettingsSection === 'function') {
                        openSettingsSection('accounts');
                      } else {
                        setActiveTab('settings');
                      }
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

        {/* Slot 4: Primary Navigation (Horizontally scrollable strip on mobile/tablet when expanded, and safely scrollable on xl+) */}
        <nav
          aria-label="Primary Terminal Navigation"
          className={
            isNavExpanded
              ? 'order-4 xl:order-3 w-full max-w-full min-w-0 xl:w-auto xl:flex-1 xl:max-w-2xl flex items-center justify-start 2xl:justify-evenly gap-1.5 xl:gap-2 overflow-x-auto scroll-strip flex-nowrap bg-white/[0.04] border border-white/10 rounded-2xl p-1.5 xl:px-2.5 xl:py-1 backdrop-blur-md'
              : 'order-4 xl:order-3 hidden xl:flex xl:flex-1 xl:min-w-0 xl:max-w-2xl xl:items-center xl:justify-start 2xl:justify-evenly gap-1.5 xl:gap-2 xl:overflow-x-auto scroll-strip xl:flex-nowrap bg-white/[0.03] border border-white/10 rounded-2xl px-2.5 py-1 backdrop-blur-md'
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
