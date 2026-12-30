import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import {
  Search,
  LayoutDashboard,
  LineChart,
  ScanSearch,
  BarChart3,
  BookOpen,
  Sparkles,
  Shield,
  Radio,
  Settings as SettingsIcon,
  PlusCircle,
  Bell,
  Brain,
  Sliders,
  Wallet,
  RefreshCw,
  X,
  ArrowRight,
  Radar,
  FlaskConical,
} from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';
import { isScoutTestDemoAccount } from '../lib/scout/scoutAutoLog';

interface CommandAction {
  id: string;
  group: 'Navigation' | 'Quick Action' | 'Settings Section' | 'Switch Account';
  label: string;
  subtitle: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void;
}

export const QuickCommandModal: React.FC = () => {
  const {
    setActiveTab,
    openCreateTradeModal,
    openSettingsSection,
    openCoachForTrade,
    syncActiveTradesNow,
    triggerTestNotification,
    accounts,
    activeAccountId,
    switchAccount,
    openScoutJournal,
    metrics,
  } = useTrading();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOpenEvent = () => {
      setQuery('');
      setSelectedIndex(0);
      setIsOpen(true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => {
          const next = !prev;
          if (next) {
            setQuery('');
            setSelectedIndex(0);
          }
          return next;
        });
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isTyping && e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (!metrics.isDailyLossCapTripped) {
          openCreateTradeModal();
        }
      }
    };

    window.addEventListener('odin:open-command-palette', onOpenEvent);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('odin:open-command-palette', onOpenEvent);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openCreateTradeModal, metrics.isDailyLossCapTripped]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(timer);
  }, [isOpen]);

  useFocusTrap(dialogRef, isOpen, () => setIsOpen(false));

  const commands = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      {
        id: 'act-new-trade',
        group: 'Quick Action',
        label: 'Log New Trade Setup',
        subtitle: metrics.isDailyLossCapTripped
          ? 'Blocked: Daily loss cap reached'
          : 'Open Trade Modal with Pre-Trading Checklist (Alt+N)',
        keywords: 'log trade new order buy sell entry checklist',
        icon: <PlusCircle className="w-4 h-4 text-amber-400" />,
        run: () => {
          if (!metrics.isDailyLossCapTripped) openCreateTradeModal();
        },
      },
      {
        id: 'act-ai-coach',
        group: 'Quick Action',
        label: 'Open AI Post-Trade Coach & Tilt Analyzer',
        subtitle: 'Inspect checklist expectancy edge, mindset leaks & AI coaching',
        keywords: 'coach ai post trade tilt checklist edge psychology',
        icon: <Brain className="w-4 h-4 text-cyan-400" />,
        run: () => {
          if (typeof openCoachForTrade === 'function') {
            openCoachForTrade(undefined);
          } else {
            setActiveTab('analytics');
          }
        },
      },
      {
        id: 'act-sync-active',
        group: 'Quick Action',
        label: 'Sync Live Open Trade Prices',
        subtitle: 'Poll market prices and evaluate TP/SL milestones',
        keywords: 'sync poll live prices active trades mfe mae',
        icon: <RefreshCw className="w-4 h-4 text-emerald-400" />,
        run: () => {
          void syncActiveTradesNow();
        },
      },
      {
        id: 'act-test-notif',
        group: 'Quick Action',
        label: 'Send Test Notification Alert',
        subtitle: 'Verify chime, header bell badge, and live toast stack',
        keywords: 'notification alert bell test sound chime',
        icon: <Bell className="w-4 h-4 text-amber-400" />,
        run: () => {
          triggerTestNotification?.();
        },
      },
      {
        id: 'nav-dashboard',
        group: 'Navigation',
        label: 'Dashboard Overview',
        subtitle: 'Equity summary, prop rules, active trades & daily stats',
        keywords: 'dashboard home overview equity',
        icon: <LayoutDashboard className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('dashboard'),
      },
      {
        id: 'nav-charts',
        group: 'Navigation',
        label: 'Live Charts & Alerts',
        subtitle: 'Interactive charts, TradingView & Price Alert center',
        keywords: 'charts live tradingview alerts price',
        icon: <LineChart className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('charts'),
      },
      {
        id: 'nav-screener',
        group: 'Navigation',
        label: 'Multi-Asset Screener & Heatmap',
        subtitle: 'Cross-pair confluence and volatility overview',
        keywords: 'screener heatmap pairs scanner',
        icon: <ScanSearch className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('screener'),
      },
      {
        id: 'nav-scout',
        group: 'Navigation',
        label: 'Scout Agent Scanner',
        subtitle: 'HTF/LTF FVG, S&D, MSS, sweeps, OB & pattern alerts',
        keywords: 'scout agent scanner fvg supply demand mss sweep order block alert',
        icon: <Radar className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('scout'),
      },
      {
        id: 'nav-analytics',
        group: 'Navigation',
        label: 'Analytics & AI Post-Trade Coach',
        subtitle: 'R-Multiple curves, breakdowns, tilt score & checklist edge',
        keywords: 'analytics metrics expectancy coach drawdown',
        icon: <BarChart3 className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('analytics'),
      },
      {
        id: 'nav-journal',
        group: 'Navigation',
        label: 'Trade Executions Journal',
        subtitle: 'Filterable trade log, screenshots & post-trade debriefs',
        keywords: 'journal log trades history screenshots',
        icon: <BookOpen className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('journal'),
      },
      {
        id: 'nav-backtest',
        group: 'Navigation',
        label: 'AI Backtesting Lab',
        subtitle: 'Historical simulation, walk-forward tests & replay',
        keywords: 'backtest strategy simulation replay',
        icon: <Sparkles className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('backtest'),
      },
      {
        id: 'nav-risk',
        group: 'Navigation',
        label: 'Rules & Risk Discipline Hub',
        subtitle: 'Daily caps, kill zones, hard gates & playbook checks',
        keywords: 'risk rules hub hard gate compliance plan',
        icon: <Shield className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('risk_rules'),
      },
      {
        id: 'nav-news',
        group: 'Navigation',
        label: 'AI Live News & Watchdog',
        subtitle: 'Economic calendar, verified wire & high-impact blackouts',
        keywords: 'news ai watchdog calendar economic events',
        icon: <Radio className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('news_ai'),
      },
      {
        id: 'nav-settings',
        group: 'Navigation',
        label: 'System & Playbook Settings',
        subtitle: 'Full configuration workspace',
        keywords: 'settings preferences configuration',
        icon: <SettingsIcon className="w-4 h-4 text-amber-400" />,
        run: () => setActiveTab('settings'),
      },
      {
        id: 'set-notifications',
        group: 'Settings Section',
        label: 'Settings → Notifications & Alert Chimes',
        subtitle: 'Toggle sound alerts, browser push & category triggers',
        keywords: 'settings notifications bell sound push alerts',
        icon: <Bell className="w-4 h-4 text-emerald-400" />,
        run: () => openSettingsSection('notifications'),
      },
      {
        id: 'set-checklist',
        group: 'Settings Section',
        label: 'Settings → Pre-Trading Checklist',
        subtitle: 'Add, reorder, or enforce required pre-entry checks',
        keywords: 'settings checklist pre-trading required gate',
        icon: <Sliders className="w-4 h-4 text-emerald-400" />,
        run: () => openSettingsSection('checklist'),
      },
      {
        id: 'set-ai-keys',
        group: 'Settings Section',
        label: 'Settings → Integrations & Secrets',
        subtitle: 'AI provider API keys, Market Data feeds & webhooks',
        keywords: 'settings api key gemini openai market data twelvedata oanda webhook',
        icon: <Sliders className="w-4 h-4 text-emerald-400" />,
        run: () => openSettingsSection('ai_keys'),
      },
      {
        id: 'set-risk',
        group: 'Settings Section',
        label: 'Settings → Risk Rules & Trade Plan',
        subtitle: 'Risk bounds, daily loss limits, blackout buffers & rules',
        keywords: 'settings risk plan losses trades drawdown',
        icon: <Shield className="w-4 h-4 text-emerald-400" />,
        run: () => openSettingsSection('risk'),
      },
      {
        id: 'set-themes',
        group: 'Settings Section',
        label: 'Settings → Theme & Layout Density',
        subtitle: 'Switch ODIN palette, glow bloom & layout spacing',
        keywords: 'settings theme color dark gold cyan slate density',
        icon: <Sliders className="w-4 h-4 text-emerald-400" />,
        run: () => openSettingsSection('themes'),
      },
    ];

    accounts.forEach((acc) => {
      if (acc.id === activeAccountId) return;
      if (isScoutTestDemoAccount(acc)) {
        base.push({
          id: `nav-scout-lab-${acc.id}`,
          group: 'Navigation',
          label: 'Open Scout Lab',
          subtitle: `Sandboxed Demo · Auto-Logged Scout Tests · $${acc.currentBalance.toLocaleString()}`,
          keywords: `scout lab research demo expectancy ${acc.name}`,
          icon: <FlaskConical className="w-4 h-4 text-sky-300" />,
          run: () => {
            if (typeof openScoutJournal === 'function') {
              openScoutJournal();
            } else {
              setActiveTab('scout');
            }
          },
        });
        return;
      }
      base.push({
        id: `acc-${acc.id}`,
        group: 'Switch Account',
        label: `Switch Account → ${acc.name}`,
        subtitle: `${acc.type} · $${acc.currentBalance.toLocaleString()}`,
        keywords: `account switch ${acc.name} ${acc.type}`,
        icon: <Wallet className="w-4 h-4 text-amber-300" />,
        run: () => switchAccount(acc.id),
      });
    });

    return base;
  }, [
    accounts,
    activeAccountId,
    metrics.isDailyLossCapTripped,
    openCoachForTrade,
    openCreateTradeModal,
    openScoutJournal,
    openSettingsSection,
    setActiveTab,
    switchAccount,
    syncActiveTradesNow,
    triggerTestNotification,
  ]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.subtitle.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q) ||
        cmd.group.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, isOpen]);

  if (!isOpen) return null;

  const executeCommand = (cmd: CommandAction | undefined) => {
    if (!cmd) return;
    setIsOpen(false);
    cmd.run();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % filteredCommands.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeCommand(filteredCommands[selectedIndex] || filteredCommands[0]);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ODIN Quick Jump Command Palette"
      onClick={() => setIsOpen(false)}
      className="fixed inset-0 z-[100] flex items-start justify-center pt-16 sm:pt-24 p-3 bg-black/80 backdrop-blur-md"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-[#090d16]/95 border border-amber-400/35 shadow-[0_25px_70px_rgba(0,0,0,0.92)] overflow-hidden flex flex-col"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10">
          <Search className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Jump to view, settings section, account, or quick action..."
            aria-label="Search commands"
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close command palette"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filteredCommands.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No matching views or actions for "{query}".
            </div>
          ) : (
            filteredCommands.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeCommand(cmd)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/20 border border-amber-400/40 text-white'
                      : 'bg-transparent hover:bg-white/[0.05] border border-transparent text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="shrink-0">{cmd.icon}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{cmd.label}</div>
                      <div className="text-[11px] text-slate-400 truncate">{cmd.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400">
                      {cmd.group}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-black/40 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
          <span>↑↓ Navigate · Enter Execute · Esc Close</span>
          <span>Shortcuts: Ctrl/Cmd+K Search · Alt+N Log Trade</span>
        </div>
      </div>
    </div>
  );
};
