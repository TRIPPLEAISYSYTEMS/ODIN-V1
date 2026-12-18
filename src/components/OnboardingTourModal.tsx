import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  ArrowRight,
  ArrowLeft,
  LayoutDashboard,
  Wallet,
  ClipboardCheck,
  Sliders,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { useFocusTrap } from '../lib/useFocusTrap';
import { OdinSigil } from './OdinSigil';

interface TourStep {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
  actionLabel: string;
  onAction: () => void;
  icon: React.ReactNode;
}

export const OnboardingTourModal: React.FC = () => {
  const {
    isTutorialOpen,
    closeTutorial,
    completeTutorial,
    setActiveTab,
    openSettingsSection,
    openCreateTradeModal,
    openStrategyBuilder,
  } = useTrading();

  const [stepIndex, setStepIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isTutorialOpen) {
      setStepIndex(0);
    }
  }, [isTutorialOpen]);

  const handleCloseSkip = () => {
    closeTutorial({ markCompleted: true, skipped: true });
  };

  useFocusTrap(dialogRef, isTutorialOpen, handleCloseSkip);

  const steps: TourStep[] = [
    {
      id: 'welcome',
      eyebrow: 'Welcome to ODIN',
      title: 'Your Strategy-Neutral Trading Terminal',
      description:
        'Track trades, enforce your own risk limits, backtest ideas, and review performance from one workspace. Every rule, checklist, and strategy preset is fully customizable to match how you trade.',
      highlights: [
        'Use the top navigation bar to switch between Dashboard, Charts, Journal, Backtest Lab, and Settings.',
        'Your accounts, trades, and preferences stay isolated under your own sign-in via Row-Level Security.',
        'Replay this guide anytime using the Guide button in the top header.',
      ],
      actionLabel: 'Go to Dashboard',
      onAction: () => {
        completeTutorial();
        setActiveTab('dashboard');
      },
      icon: <LayoutDashboard className="w-5 h-5 text-amber-400" aria-hidden="true" />,
    },
    {
      id: 'accounts-risk',
      eyebrow: 'Accounts & Risk Limits',
      title: 'Set Your Starting Balance & Daily Caps',
      description:
        'Switch between Demo, Live, and Prop Firm accounts from the header menu. Define your risk percentage per trade, max daily losses, and max daily trades so ODIN keeps discipline front and center.',
      highlights: [
        'Edit account names, balances, deposits, and withdrawals in Settings → Multi-Account.',
        'Configure hard daily loss and trade caps inside Settings → Risk Rules & Trade Plan.',
        'Built-in Position & Lot Calculator helps size trades consistently before entering.',
      ],
      actionLabel: 'Open Risk Settings',
      onAction: () => {
        completeTutorial();
        openSettingsSection('risk');
      },
      icon: <Wallet className="w-5 h-5 text-amber-400" aria-hidden="true" />,
    },
    {
      id: 'checklist-log',
      eyebrow: 'Execution Routine',
      title: 'Log Trades with a Custom Pre-Trading Checklist',
      description:
        'Click the + button in the header (or Alt+N) to log a new live trade or manual backtest. Review your personal pre-trading checks, entry parameters, and notes before saving.',
      highlights: [
        'Customize, reorder, or require checklist items inside Settings → Pre-Trading Checklist.',
        'Attach chart screenshots or markup PDFs and record your mindset for every trade.',
        'Click any "Editable in Settings" shortcut button to jump directly to its configuration section.',
      ],
      actionLabel: 'Try Logging a Trade',
      onAction: () => {
        completeTutorial();
        openCreateTradeModal();
      },
      icon: <ClipboardCheck className="w-5 h-5 text-amber-400" aria-hidden="true" />,
    },
    {
      id: 'strategies-presets',
      eyebrow: 'Playbooks & Presets',
      title: 'Pick a Preset or Build Your Own Strategy',
      description:
        'ODIN starts with a strategy-neutral General Execution Plan so it never forces one methodology. Pick a preset or author your own ruleset for Trend Following, Breakout, Mean Reversion, Price Action, or ICT/SMC.',
      highlights: [
        'Apply ready-made Trade Plan presets directly inside Settings → Risk Rules & Trade Plan.',
        'Create custom playbooks with preferred timeframes, minimum R:R, and required rules.',
        'Filter Journal and Analytics views to compare performance across strategies.',
      ],
      actionLabel: 'Open Strategy Builder',
      onAction: () => {
        completeTutorial();
        openStrategyBuilder();
      },
      icon: <Sliders className="w-5 h-5 text-amber-400" aria-hidden="true" />,
    },
    {
      id: 'integrations-ready',
      eyebrow: 'Optional Extras',
      title: 'Connect Market Feeds, AI & Backtest Data',
      description:
        'You can journal trades manually right away with zero API keys. When you want live market quotes, economic calendar feeds, or AI-assisted post-trade reviews, bring your own keys securely in Settings.',
      highlights: [
        'Keys are managed inside Settings → Integrations & Secrets.',
        'Use CSV imports inside Backtest Lab to test strategies offline without a paid feed.',
        'Export JSON or CSV backups anytime in Settings → Data & Backup.',
      ],
      actionLabel: 'Open Integrations',
      onAction: () => {
        completeTutorial();
        openSettingsSection('ai_keys');
      },
      icon: <Sparkles className="w-5 h-5 text-amber-400" aria-hidden="true" />,
    },
  ];

  useEffect(() => {
    if (!isTutorialOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTutorialOpen, steps.length]);

  if (!isTutorialOpen) return null;

  const currentStep = steps[stepIndex] || steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-tour-title"
      onClick={handleCloseSkip}
      className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl glass-tile rounded-3xl border border-white/15 shadow-[0_25px_65px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col max-h-[90dvh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-white/10 bg-black/35 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <OdinSigil size="sm" className="border border-amber-400/40 shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-amber-300 tabular-nums">
                Quick Start Guide · Step {stepIndex + 1} of {steps.length}
              </div>
              <div className="text-xs text-slate-400 truncate">{currentStep.eyebrow}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseSkip}
            aria-label="Close tutorial"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Body */}
        <div className="p-5 sm:p-7 space-y-5 overflow-y-auto flex-1">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
              {currentStep.icon}
            </div>
            <div className="space-y-1.5 min-w-0">
              <h2
                id="onboarding-tour-title"
                className="text-lg sm:text-xl font-bold text-white tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                {currentStep.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {currentStep.description}
              </p>
            </div>
          </div>

          <ul className="space-y-2.5 pt-2 border-t border-white/10">
            {currentStep.highlights.map((line, i) => (
              <li key={i} className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-200 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={currentStep.onAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-amber-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{currentStep.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1.5" role="tablist" aria-label="Tutorial steps">
              {steps.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === stepIndex}
                  aria-label={`Go to step ${idx + 1}: ${s.title}`}
                  onClick={() => setStepIndex(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === stepIndex
                      ? 'w-6 bg-amber-400'
                      : idx < stepIndex
                      ? 'w-2 bg-amber-400/50 hover:bg-amber-400/80'
                      : 'w-2 bg-white/20 hover:bg-white/40'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 border-t border-white/10 bg-black/35 shrink-0">
          <button
            type="button"
            onClick={handleCloseSkip}
            className="text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer px-2 py-1.5 whitespace-nowrap"
          >
            Skip Tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={completeTutorial}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Finish Tour</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.min(steps.length - 1, prev + 1))}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
