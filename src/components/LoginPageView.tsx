import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ShieldCheck, Database, KeyRound, RefreshCw, RotateCcw } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import { OdinSigil } from './OdinSigil';
import { SupabaseAuthForm } from './SupabaseAuthForm';
import {
  GlassShatterOverlay,
  captureDomSnapshot,
  type CapturedDomSnapshot,
} from './GlassShatterOverlay';
import { prefersReducedMotion, type Point2D } from '../lib/glassShatter';

const SHATTER_REDIRECT_DURATION_MS = 1050;
const SHATTER_OVERLAY_CLEANUP_MS = 1400;

export const LoginPageView: React.FC = () => {
  const { user, setActiveTab, openSettingsSection } = useTrading();
  const navigateToIntegrations = () => {
    if (typeof openSettingsSection === 'function') {
      openSettingsSection('ai_keys');
    } else {
      setActiveTab('settings');
    }
  };
  const { openPreferences } = useConsent();

  const [shatterPhase, setShatterPhase] = useState<'idle' | 'shattering' | 'cleared'>('idle');
  const [shatterOrigin, setShatterOrigin] = useState<Point2D | null>(null);
  const [capturedSnapshot, setCapturedSnapshot] = useState<CapturedDomSnapshot | null>(null);
  const loginContentRef = useRef<HTMLDivElement | null>(null);
  const shatterStartRef = useRef<number>(0);
  const cleanupTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (cleanupTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const handleGoogleSignInStart = useCallback(
    (origin: Point2D) => {
      clearTimers();
      // Capture exact pre-click DOM synchronously before React switches Google button to loading spinner
      setCapturedSnapshot(captureDomSnapshot(loginContentRef.current));
      shatterStartRef.current = Date.now();
      setShatterOrigin(origin);
      setShatterPhase('shattering');

      if (typeof window !== 'undefined') {
        const delay = prefersReducedMotion() ? 180 : SHATTER_OVERLAY_CLEANUP_MS;
        cleanupTimerRef.current = window.setTimeout(() => {
          setShatterPhase('cleared');
        }, delay);
      }
    },
    [clearTimers]
  );

  const handleGoogleSignInCancel = useCallback(() => {
    clearTimers();
    setShatterPhase('idle');
    setShatterOrigin(null);
    setCapturedSnapshot(null);
  }, [clearTimers]);

  const handleBeforeGoogleRedirect = useCallback(async () => {
    if (prefersReducedMotion()) return;
    const elapsed = Date.now() - shatterStartRef.current;
    const remaining = Math.max(0, SHATTER_REDIRECT_DURATION_MS - elapsed);
    if (remaining > 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, remaining);
      });
    }
  }, []);

  const isBreakingAway = shatterPhase !== 'idle';

  return (
    <>
      <GlassShatterOverlay
        active={shatterPhase === 'shattering'}
        origin={shatterOrigin}
        sourceElement={loginContentRef.current}
        capturedSnapshot={capturedSnapshot}
      />

      <div
        ref={loginContentRef}
        className={`w-full max-w-5xl mx-auto mt-1 sm:mt-4 py-2 sm:py-4 space-y-5 sm:space-y-6 min-w-0 ${
          isBreakingAway ? 'invisible pointer-events-none select-none' : ''
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Left on desktop / Second on mobile: Terminal Context & Return Escape */}
          <section className="order-2 lg:order-1 lg:col-span-5 glass-tile rounded-3xl p-4 sm:p-8 border border-white/15 space-y-5 sm:space-y-6 min-w-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <OdinSigil size="lg" className="border border-amber-400/40 shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-amber-300">
                  ODIN Terminal Access
                </div>
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  {user ? 'Cloud Account Active' : 'Cloud Sign In'}
                </h1>
              </div>
            </div>

            <p className="text-sm text-slate-200 leading-relaxed">
              Sign in with Google or Email via Supabase to synchronize your trade journal, multi-account ledgers, and
              integration preferences across sessions. No platform fee ($0.00); analytical software only.
            </p>

            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-start gap-3 text-xs">
                <Database className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold text-white">Row-Level Security Sync</div>
                  <p className="text-slate-300 leading-relaxed mt-0.5">
                    Trades, accounts, and playbooks remain scoped exclusively to your authenticated Supabase user ID.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 text-xs">
                <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold text-white">Server Vault &amp; BYO Routing</div>
                  <p className="text-slate-300 leading-relaxed mt-0.5">
                    Connect TwelveData, OANDA v20, NVIDIA NIM, Gemini, OpenAI, or custom endpoints from Settings &rarr; Integrations.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold text-white">Persistent Session Access</div>
                  <p className="text-slate-300 leading-relaxed mt-0.5">
                    Create or sign into an account to unlock ODIN Terminal. Your session remains active until you click Sign Out.
                  </p>
                </div>
              </div>
            </div>

            {user && (
              <div className="pt-2 flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/20 text-xs font-semibold text-slate-100 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Return to Terminal</span>
                </button>
                <button
                  type="button"
                  onClick={navigateToIntegrations}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-transparent hover:bg-white/[0.06] border border-white/15 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  <span>Integration Settings</span>
                </button>
              </div>
            )}
          </section>

          {/* Right on desktop / First on mobile: Dedicated Authentication Form */}
          <section className="order-1 lg:order-2 lg:col-span-7 glass-tile rounded-3xl p-4 sm:p-8 border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.65)] min-w-0">
            <SupabaseAuthForm
              variant="page"
              isActive={true}
              onAuthComplete={() => setActiveTab('dashboard')}
              onNavigateSettings={navigateToIntegrations}
              onGoogleSignInStart={handleGoogleSignInStart}
              onGoogleSignInCancel={handleGoogleSignInCancel}
              onBeforeGoogleRedirect={handleBeforeGoogleRedirect}
            />
          </section>
        </div>

        {/* Standalone Compliance Navigation Bar (intentionally avoids <footer> element to preserve isolated login shell) */}
        <nav
          aria-label="Login legal and privacy links"
          className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 text-xs text-slate-300 pt-2 pb-4"
        >
          <button type="button" onClick={() => setActiveTab('privacy')} className="hover:text-amber-300 underline cursor-pointer">
            Privacy Policy
          </button>
          <button type="button" onClick={() => setActiveTab('terms')} className="hover:text-amber-300 underline cursor-pointer">
            Terms of Service
          </button>
          <button type="button" onClick={() => setActiveTab('refund')} className="hover:text-amber-300 underline cursor-pointer">
            Refund Policy
          </button>
          <button type="button" onClick={() => setActiveTab('cookies')} className="hover:text-amber-300 underline cursor-pointer">
            Cookie Policy
          </button>
          <button type="button" onClick={() => setActiveTab('legal')} className="hover:text-amber-300 underline cursor-pointer">
            Business Details
          </button>
          <button type="button" onClick={openPreferences} className="text-amber-300 hover:text-amber-200 underline cursor-pointer">
            Cookie Preferences
          </button>
        </nav>
      </div>

      {/* Subtle floating recovery control over the starry background after shards fall */}
      {isBreakingAway && shatterPhase === 'cleared' && (
        <div
          role="status"
          className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-4 px-4 pointer-events-none"
        >
          <div className="flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-black/45 border border-amber-400/35 backdrop-blur-md text-xs font-mono text-amber-200 shadow-[0_0_30px_rgba(245,158,11,0.18)]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" aria-hidden="true" />
            <span>Connecting with Google...</span>
          </div>
          <button
            type="button"
            onClick={handleGoogleSignInCancel}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/15 border border-white/15 text-[11px] font-mono text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Restore Sign-In</span>
          </button>
        </div>
      )}
    </>
  );
};
