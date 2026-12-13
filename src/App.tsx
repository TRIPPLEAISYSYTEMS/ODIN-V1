import React, { Suspense, lazy } from 'react';
import { TradingProvider, useTrading } from './context/TradingContext';
import { Header } from './components/Header';
import { KillZoneBar } from './components/KillZoneBar';
import { TradeModal } from './components/TradeModal';
import { ScreenshotModal } from './components/ScreenshotModal';
import { AddPairModal } from './components/AddPairModal';
import { SupabaseAuthModal } from './components/SupabaseAuthModal';
import { SettingsModal } from './components/SettingsModal';
import { CashFlowModal } from './components/CashFlowModal';
import { StrategyBuilderModal } from './components/StrategyBuilderModal';
import { GoldenConstellationCanvas } from './components/GoldenConstellationCanvas';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ODIN_SIGIL_IMAGE_PATH } from './components/OdinSigil';
import { formatPriceByPair } from './lib/tradeTracker';

// Route-level code splitting
const DashboardView = lazy(() => import('./components/DashboardView').then((m) => ({ default: m.DashboardView })));
const ChartsView = lazy(() => import('./components/ChartsView').then((m) => ({ default: m.ChartsView })));
const AnalyticsView = lazy(() => import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView })));
const JournalView = lazy(() => import('./components/JournalView').then((m) => ({ default: m.JournalView })));
const BacktestingView = lazy(() => import('./components/BacktestingView').then((m) => ({ default: m.BacktestingView })));
const RiskRulesHub = lazy(() => import('./components/RiskRulesHub').then((m) => ({ default: m.RiskRulesHub })));
const NewsAndAiFeedView = lazy(() => import('./components/NewsAndAiFeedView').then((m) => ({ default: m.NewsAndAiFeedView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));

const ViewLoadingFallback = () => (
  <div className="flex items-center justify-center min-h-[400px] text-amber-400 font-mono text-xs animate-pulse">
    <span>Loading ODIN Module...</span>
  </div>
);

const AppContent: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    isAuthModalOpen,
    closeAuthModal,
    settings,
    isSettingsModalOpen,
    closeSettingsModal,
    recentAutoClosedNotices,
    dismissAutoClosedNotice,
  } = useTrading();

  const themeBg =
    settings.theme === 'obsidian-amber'
      ? 'bg-[#020408]'
      : settings.theme === 'cyber-gold'
      ? 'bg-[#0a0d18]'
      : settings.theme === 'titanium-slate'
      ? 'bg-[#0f172a]'
      : 'bg-black';

  return (
    <div
      className={`relative min-h-screen ${themeBg} text-slate-100 flex flex-col font-sans selection:bg-amber-500/20 selection:text-amber-300 overflow-x-hidden transition-colors duration-300`}
    >
      {settings.showConstellations && <GoldenConstellationCanvas />}

      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        <div className="relative w-[720px] h-[720px] max-w-[88vw] max-h-[88vh] flex items-center justify-center">
          <img
            src={ODIN_SIGIL_IMAGE_PATH}
            alt=""
            className="w-full h-full object-contain opacity-[0.08] filter drop-shadow-[0_0_120px_rgba(245,158,11,0.3)] select-none animate-pulse"
            style={{ animationDuration: '9s' }}
          />
          <div className="absolute inset-0 rounded-full bg-gradient-radial from-amber-500/10 via-amber-600/5 to-transparent blur-3xl pointer-events-none" />
        </div>
      </div>

      <Header />
      <KillZoneBar />

      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 min-w-0">
        <Suspense fallback={<ViewLoadingFallback />}>
          {activeTab === 'dashboard' && <DashboardView />}
          {activeTab === 'charts' && <ChartsView />}
          {activeTab === 'analytics' && <AnalyticsView />}
          {activeTab === 'journal' && <JournalView />}
          {activeTab === 'backtest' && <BacktestingView />}
          {activeTab === 'risk_rules' && <RiskRulesHub />}
          {activeTab === 'news_ai' && <NewsAndAiFeedView />}
          {activeTab === 'settings' && <SettingsView />}
        </Suspense>
      </main>

      <TradeModal />
      <ScreenshotModal />
      <AddPairModal />
      <SupabaseAuthModal isOpen={isAuthModalOpen} onClose={closeAuthModal} />
      <SettingsModal isOpen={isSettingsModalOpen} onClose={closeSettingsModal} />
      <CashFlowModal />
      <StrategyBuilderModal />
      <OfflineIndicator />

      {recentAutoClosedNotices.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[85] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        >
          {recentAutoClosedNotices.map((notice) => (
            <div
              key={notice.id}
              role="status"
              className={`rounded-2xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-xl bg-slate-950/95 space-y-2 ${
                notice.outcome === 'WIN'
                  ? 'border-emerald-500/45 text-emerald-100'
                  : notice.outcome === 'LOSS'
                  ? 'border-rose-500/45 text-rose-100'
                  : 'border-amber-500/45 text-amber-100'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-mono font-bold">
                  {notice.direction} {notice.pair} · {notice.outcome} ({notice.realizedR > 0 ? `+${notice.realizedR}` : notice.realizedR}R)
                </div>
                <button
                  type="button"
                  onClick={() => dismissAutoClosedNotice(notice.id)}
                  className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <div className="text-[11px] text-slate-300 font-mono leading-snug">
                Closed @ {formatPriceByPair(notice.pair, notice.exitPrice)} ·{' '}
                {notice.pnlUSD >= 0 ? `+$${notice.pnlUSD.toLocaleString()}` : `-$${Math.abs(notice.pnlUSD).toLocaleString()}`} — Auto-logged to Journal.
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('journal');
                    dismissAutoClosedNotice(notice.id);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                >
                  View Journal
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <footer className="mt-auto border-t border-white/10 bg-black/30 backdrop-blur-2xl px-3 sm:px-6 py-3.5 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-white tracking-wider shrink-0">ODIN</span>
          <span className="text-slate-600">·</span>
          <span className="truncate">Institutional ICT / SMC Execution Framework</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-[11px] font-mono min-w-0">
          <span className="break-words">Assets: EUR/USD · GBP/USD · USD/JPY · XAU/USD (Gold) · XAG/USD (Silver) · +Custom</span>
          <span className="hidden sm:inline">·</span>
          <span>Session: {settings.sessionStartUTC}–{settings.sessionEndUTC} UTC ({settings.sessionName})</span>
        </div>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <TradingProvider>
        <AppContent />
      </TradingProvider>
    </ErrorBoundary>
  );
}
