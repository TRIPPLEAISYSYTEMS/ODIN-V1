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
    isAuthModalOpen,
    closeAuthModal,
    settings,
    isSettingsModalOpen,
    closeSettingsModal,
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
            src="/assets/aistudio/96dfd8f2-3885-4392-a394-fca76cb48ee1_35814364.png"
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
