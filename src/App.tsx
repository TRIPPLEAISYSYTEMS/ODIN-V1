import React, { Suspense, lazy, useEffect, useState } from 'react';
import { formatMicrosTimeUTC } from './lib/time/microseconds';
import { TradingProvider, useTrading } from './context/TradingContext';
import { ConsentProvider, useConsent } from './context/ConsentContext';
import { Header } from './components/Header';
import { KillZoneBar } from './components/KillZoneBar';
import { TradeModal } from './components/TradeModal';
import { ScreenshotModal } from './components/ScreenshotModal';
import { AddPairModal } from './components/AddPairModal';
import { SupabaseAuthModal } from './components/SupabaseAuthModal';
import { SettingsModal } from './components/SettingsModal';
import { CashFlowModal } from './components/CashFlowModal';
import { StrategyBuilderModal } from './components/StrategyBuilderModal';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { GoldenConstellationCanvas } from './components/GoldenConstellationCanvas';
import { ThreeParticleBackground } from './components/ThreeParticleBackground';
import { WhatsNewModal } from './components/WhatsNewModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ConsentBanner } from './components/ConsentBanner';
import { ArrowLeft, Bell, ShieldAlert, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { ODIN_SIGIL_IMAGE_PATH } from './components/OdinSigil';
import { formatPriceByPair } from './lib/tradeTracker';
import { formatSessionWindowInTimezone, NAIROBI_TIMEZONE } from './lib/tradingDay';
import type { LegalDocTab } from './components/LegalDocumentView';
import { QuickCommandModal } from './components/QuickCommandModal';
import { retryLazyImport } from './lib/chunkRecovery';
import { APP_VERSION } from './lib/version';
import {
  getLatestReleaseNote,
  hasUnseenReleaseNote,
  writeLastSeenUpdateVersion,
} from './data/releaseNotes';

// Route-level code splitting with stale-chunk auto-recovery across deploys
const DashboardView = lazy(retryLazyImport(() => import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))));
const ChartsView = lazy(retryLazyImport(() => import('./components/ChartsView').then((m) => ({ default: m.ChartsView }))));
const MarketScreenerView = lazy(retryLazyImport(() => import('./components/MarketScreenerView').then((m) => ({ default: m.MarketScreenerView }))));
const ScoutAgentView = lazy(retryLazyImport(() => import('./components/ScoutAgentView').then((m) => ({ default: m.ScoutAgentView }))));
const AnalyticsView = lazy(retryLazyImport(() => import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))));
const JournalView = lazy(retryLazyImport(() => import('./components/JournalView').then((m) => ({ default: m.JournalView }))));
const BacktestingView = lazy(retryLazyImport(() => import('./components/BacktestingView').then((m) => ({ default: m.BacktestingView }))));
const RiskRulesHub = lazy(retryLazyImport(() => import('./components/RiskRulesHub').then((m) => ({ default: m.RiskRulesHub }))));
const NewsAndAiFeedView = lazy(retryLazyImport(() => import('./components/NewsAndAiFeedView').then((m) => ({ default: m.NewsAndAiFeedView }))));
const SettingsView = lazy(retryLazyImport(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))));
const LoginPageView = lazy(retryLazyImport(() => import('./components/LoginPageView').then((m) => ({ default: m.LoginPageView }))));
const LegalDocumentView = lazy(retryLazyImport(() => import('./components/LegalDocumentView').then((m) => ({ default: m.LegalDocumentView }))));
const WidgetStandaloneView = lazy(
  retryLazyImport(() => import('./components/WidgetStandaloneView').then((m) => ({ default: m.WidgetStandaloneView })))
);

const LEGAL_TABS: readonly LegalDocTab[] = ['privacy', 'terms', 'refund', 'cookies', 'legal', 'unsubscribe'];

const ViewLoadingFallback = () => (
  <div className="flex items-center justify-center min-h-[400px] text-amber-300 font-mono text-xs animate-pulse">
    <span>Loading ODIN Module...</span>
  </div>
);

const AppContent: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    user,
    isAuthChecking,
    isAuthModalOpen,
    closeAuthModal,
    settings,
    isSettingsModalOpen,
    closeSettingsModal,
    recentAutoClosedNotices,
    dismissAutoClosedNotice,
    accountDeletionNotice,
    clearAccountDeletionNotice,
    activeToastNotifications = [],
    dismissToastNotification,
    markNotificationRead,
    openSettingsSection,
    openCreateTradeModal,
    openCoachForTrade,
    openScoutAlert,
    updateSettings,
  } = useTrading();
  const { openPreferences, isBannerVisible } = useConsent();

  const latestReleaseNote = getLatestReleaseNote(APP_VERSION);
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);

  useEffect(() => {
    if (!user || isAuthChecking) return;
    if (hasUnseenReleaseNote(settings.lastSeenUpdateVersion, APP_VERSION)) {
      setIsWhatsNewOpen(true);
    }
  }, [user, isAuthChecking, settings.lastSeenUpdateVersion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOpen = () => setIsWhatsNewOpen(true);
    window.addEventListener('odin:open-whats-new', handleOpen);
    return () => window.removeEventListener('odin:open-whats-new', handleOpen);
  }, []);

  const dismissWhatsNew = () => {
    writeLastSeenUpdateVersion(latestReleaseNote.version);
    updateSettings({ lastSeenUpdateVersion: latestReleaseNote.version });
    setIsWhatsNewOpen(false);
  };

  const viewAllUpdatesFromModal = () => {
    writeLastSeenUpdateVersion(latestReleaseNote.version);
    updateSettings({ lastSeenUpdateVersion: latestReleaseNote.version });
    setIsWhatsNewOpen(false);
    openSettingsSection('updates');
  };

  const [isWidgetMode, setIsWidgetMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'widget';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncUrlMode = () => {
      const params = new URLSearchParams(window.location.search);
      setIsWidgetMode(params.get('mode') === 'widget');
    };
    window.addEventListener('popstate', syncUrlMode);
    return () => window.removeEventListener('popstate', syncUrlMode);
  }, []);

  useEffect(() => {
    if (!user || isAuthChecking || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const reqTab = params.get('tab');
    const reqAction = params.get('action');
    if (reqTab && ['dashboard', 'charts', 'screener', 'scout', 'analytics', 'journal', 'backtest', 'risk_rules', 'news_ai', 'settings'].includes(reqTab)) {
      setActiveTab(reqTab as any);
    }
    if (reqAction === 'new-trade') {
      openCreateTradeModal();
      params.delete('action');
      const nextUrl = new URL(window.location.href);
      nextUrl.search = params.toString();
      window.history.replaceState({}, '', nextUrl.toString());
    }
  }, [user, isAuthChecking]);

  const exitWidgetMode = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('mode');
      window.history.pushState({}, '', url.toString());
    }
    setIsWidgetMode(false);
  };

  const isThreeTheme = settings.theme === 'light-prism' || settings.theme === 'dark-glacial';

  const backgroundBackdrop = (
    <>
      {isThreeTheme ? (
        <ThreeParticleBackground
          theme={settings.theme as 'light-prism' | 'dark-glacial'}
          tuning={settings.themeTuning}
        />
      ) : (
        settings.showConstellations && <GoldenConstellationCanvas theme={settings.theme} />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        <div className="relative w-[720px] h-[720px] max-w-[88vw] max-h-[88vh] flex items-center justify-center">
          <img
            src={ODIN_SIGIL_IMAGE_PATH}
            alt=""
            className={`w-full h-full object-contain select-none animate-pulse ${
              settings.theme === 'light-prism'
                ? 'opacity-[0.05] filter drop-shadow-[0_0_90px_rgba(59,130,246,0.22)]'
                : settings.theme === 'dark-glacial'
                ? 'opacity-[0.07] filter drop-shadow-[0_0_120px_rgba(56,189,248,0.28)]'
                : 'opacity-[0.08] filter drop-shadow-[0_0_120px_rgba(245,158,11,0.3)]'
            }`}
            style={{ animationDuration: '9s' }}
          />
          <div className="absolute inset-0 rounded-full bg-gradient-radial from-amber-500/10 via-amber-600/5 to-transparent blur-3xl pointer-events-none" />
        </div>
      </div>
    </>
  );

  const isLegalTab = (LEGAL_TABS as readonly string[]).includes(activeTab);

  if (isAuthChecking && !isLegalTab) {
    return (
      <div className="relative min-h-[100dvh] bg-[var(--odin-bg,#03050a)] text-slate-100 flex flex-col font-sans overflow-x-clip transition-colors duration-300">
        {backgroundBackdrop}
        <main
          id="main-content"
          tabIndex={-1}
          className="relative z-10 flex-1 w-full flex flex-col items-center justify-center px-4 py-10 focus:outline-none"
        >
          <div className="glass-tile rounded-3xl px-6 py-5 border border-white/15 flex items-center gap-3 text-amber-300 font-mono text-xs animate-pulse">
            <span>Restoring ODIN Session...</span>
          </div>
        </main>
        <ConsentBanner onNavigateLegal={(doc) => setActiveTab(doc)} />
      </div>
    );
  }

  if (!user && isLegalTab) {
    return (
      <div className="relative min-h-[100dvh] bg-[var(--odin-bg,#03050a)] text-slate-100 flex flex-col font-sans selection:bg-amber-500/20 selection:text-amber-300 overflow-x-clip transition-colors duration-300">
        {backgroundBackdrop}
        <div className="relative z-10 border-b border-white/10 odin-header-surface backdrop-blur-xl px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('login')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-100 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            <span>Back to Sign In</span>
          </button>
          <span className="text-xs font-mono uppercase tracking-[0.2em] text-amber-300 font-bold">
            ODIN Compliance
          </span>
        </div>
        <main
          id="main-content"
          tabIndex={-1}
          className={`relative z-10 flex-1 max-w-[1100px] w-full mx-auto px-3 sm:px-6 pt-6 ${
            isBannerVisible ? 'pb-64 sm:pb-48' : 'pb-16'
          } min-w-0 focus:outline-none`}
        >
          <Suspense fallback={<ViewLoadingFallback />}>
            <LegalDocumentView activeDoc={activeTab as LegalDocTab} />
          </Suspense>
        </main>
        <ConsentBanner onNavigateLegal={(doc) => setActiveTab(doc)} />
      </div>
    );
  }

  if (!user || activeTab === 'login') {
    return (
      <div className="relative min-h-[100dvh] bg-[var(--odin-bg,#03050a)] text-slate-100 flex flex-col font-sans selection:bg-amber-500/20 selection:text-amber-300 overflow-x-clip transition-colors duration-300">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-amber-400 focus:text-slate-950 focus:font-bold focus:text-xs"
        >
          Skip to main content
        </a>
        {backgroundBackdrop}
        <main
          id="main-content"
          tabIndex={-1}
          className={`relative z-10 flex-1 w-full flex flex-col items-center justify-start px-3 sm:px-6 pt-4 sm:pt-8 ${
            isBannerVisible ? 'pb-64 sm:pb-52' : 'pb-10'
          } min-w-0 focus:outline-none`}
        >
          <Suspense fallback={<ViewLoadingFallback />}>
            <LoginPageView />
          </Suspense>
        </main>
        <ConsentBanner onNavigateLegal={(doc) => setActiveTab(doc)} />
      </div>
    );
  }

  if (isWidgetMode) {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <WidgetStandaloneView
          onExitWidgetMode={exitWidgetMode}
          onQuickLog={() => {
            exitWidgetMode();
            openCreateTradeModal();
          }}
          onCustomizeWidgets={() => {
            exitWidgetMode();
            openSettingsSection('widgets');
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="relative min-h-[100dvh] bg-[var(--odin-bg,#03050a)] text-slate-100 flex flex-col font-sans selection:bg-amber-500/20 selection:text-amber-300 overflow-x-clip transition-colors duration-300">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[120] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-amber-400 focus:text-slate-950 focus:font-bold focus:text-xs"
      >
        Skip to main content
      </a>
      {backgroundBackdrop}

      <Header />
      <KillZoneBar />

      <main
        id="main-content"
        tabIndex={-1}
        className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 pt-4 pb-24 sm:py-6 min-w-0 focus:outline-none"
      >
        <Suspense fallback={<ViewLoadingFallback />}>
          {activeTab === 'dashboard' && <DashboardView />}
          {activeTab === 'charts' && <ChartsView />}
          {activeTab === 'screener' && <MarketScreenerView />}
          {activeTab === 'scout' && <ScoutAgentView />}
          {activeTab === 'analytics' && <AnalyticsView />}
          {activeTab === 'journal' && <JournalView />}
          {activeTab === 'backtest' && <BacktestingView />}
          {activeTab === 'risk_rules' && <RiskRulesHub />}
          {activeTab === 'news_ai' && <NewsAndAiFeedView />}
          {activeTab === 'settings' && <SettingsView />}
          {isLegalTab && <LegalDocumentView activeDoc={activeTab as LegalDocTab} />}
        </Suspense>
      </main>

      <TradeModal />
      <ScreenshotModal />
      <AddPairModal />
      <SupabaseAuthModal isOpen={isAuthModalOpen} onClose={closeAuthModal} />
      <SettingsModal isOpen={isSettingsModalOpen} onClose={closeSettingsModal} />
      <CashFlowModal />
      <StrategyBuilderModal />
      <OnboardingTourModal />
      <WhatsNewModal
        isOpen={isWhatsNewOpen}
        entry={latestReleaseNote}
        onDismiss={dismissWhatsNew}
        onViewAll={viewAllUpdatesFromModal}
      />
      <QuickCommandModal />
      <OfflineIndicator />
      <ConsentBanner onNavigateLegal={(doc) => setActiveTab(doc)} />

      {accountDeletionNotice && (
        <div
          role={accountDeletionNotice.ok ? 'status' : 'alert'}
          className={`fixed top-16 right-4 z-[92] max-w-md rounded-2xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-xl flex items-start gap-3 ${
            accountDeletionNotice.ok
              ? 'bg-slate-950/95 border-emerald-500/45 text-emerald-100'
              : 'bg-slate-950/95 border-rose-500/45 text-rose-100'
          }`}
        >
          <span className="leading-relaxed flex-1">{accountDeletionNotice.message}</span>
          <button
            type="button"
            onClick={clearAccountDeletionNotice}
            aria-label="Dismiss account deletion notice"
            className="px-2 py-0.5 rounded border border-white/20 text-slate-200 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeToastNotifications.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 right-4 z-[88] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        >
          {activeToastNotifications.map((toast) => (
            <div
              key={toast.id}
              role={toast.severity === 'critical' ? 'alert' : 'status'}
              className={`rounded-2xl border px-4 py-3 text-xs shadow-2xl backdrop-blur-xl bg-slate-950/95 space-y-2 ${
                toast.severity === 'critical'
                  ? 'border-rose-500/55 text-rose-100'
                  : toast.severity === 'warning'
                  ? 'border-amber-500/50 text-amber-100'
                  : toast.severity === 'success'
                  ? 'border-emerald-500/50 text-emerald-100'
                  : 'border-cyan-500/45 text-slate-100'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono font-bold">
                  {toast.severity === 'critical' ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : toast.severity === 'warning' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : toast.severity === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  )}
                  <span>{toast.title}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Dismiss ${toast.title}`}
                  onClick={() => dismissToastNotification?.(toast.id)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug">{toast.message}</p>
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                <span>{formatMicrosTimeUTC(toast.createdAtMicros || toast.createdAt)} UTC</span>
                {toast.popupDurationMs ? (
                  <span>{Math.round(toast.popupDurationMs / 1000)}s</span>
                ) : null}
              </div>
              {(toast.actionTab || toast.actionSettingsSection || toast.actionTradeId || toast.actionScoutAlertId) && (
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      markNotificationRead?.(toast.id);
                      dismissToastNotification?.(toast.id);
                      if (toast.actionScoutAlertId && typeof openScoutAlert === 'function') {
                        openScoutAlert(toast.actionScoutAlertId);
                      } else if (toast.actionTradeId && typeof openCoachForTrade === 'function') {
                        openCoachForTrade(toast.actionTradeId);
                      } else if (toast.actionSettingsSection && typeof openSettingsSection === 'function') {
                        openSettingsSection(toast.actionSettingsSection);
                      } else if (toast.actionTab) {
                        setActiveTab(toast.actionTab);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                  >
                    <Bell className="w-3 h-3" />
                    <span>{toast.actionLabel || 'Open'}</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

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
                  className="text-[11px] text-slate-300 hover:text-white cursor-pointer"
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

      <footer
        className={`mt-auto border-t border-white/15 odin-header-surface backdrop-blur-2xl px-3 sm:px-6 pt-4 ${
          isBannerVisible ? 'pb-60 sm:pb-44' : 'pb-4'
        } text-xs text-slate-300 space-y-2.5`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-white tracking-wider shrink-0">ODIN</span>
            <button
              type="button"
              onClick={() => openSettingsSection('updates')}
              title="View update notes"
              className="font-mono text-[11px] text-amber-300/90 hover:underline shrink-0 cursor-pointer"
              data-testid="app-version"
            >
              v{APP_VERSION}
            </button>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span>Quantitative Trading Journal &amp; Execution Framework</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-300">Analytical software only — not financial advice.</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            <span>
              Session: {formatSessionWindowInTimezone(settings.sessionStartUTC, settings.sessionEndUTC, settings.timezone || NAIROBI_TIMEZONE)}
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span>$0 Platform Fee (BYO APIs billed by provider)</span>
          </div>
        </div>

        <nav aria-label="Footer legal and privacy links" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] pt-1 border-t border-white/10">
          <button type="button" onClick={() => setActiveTab('privacy')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Privacy Policy
          </button>
          <button type="button" onClick={() => setActiveTab('terms')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Terms of Service
          </button>
          <button type="button" onClick={() => setActiveTab('refund')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Refund Policy
          </button>
          <button type="button" onClick={() => setActiveTab('cookies')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Cookie Policy
          </button>
          <button type="button" onClick={() => setActiveTab('legal')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Business Details
          </button>
          <button type="button" onClick={() => setActiveTab('unsubscribe')} className="text-slate-300 hover:text-amber-300 underline cursor-pointer">
            Email &amp; Unsubscribe
          </button>
          <button type="button" onClick={openPreferences} className="text-amber-300 hover:text-amber-200 underline cursor-pointer">
            Cookie Preferences
          </button>
        </nav>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ConsentProvider>
        <TradingProvider>
          <AppContent />
        </TradingProvider>
      </ConsentProvider>
    </ErrorBoundary>
  );
}
