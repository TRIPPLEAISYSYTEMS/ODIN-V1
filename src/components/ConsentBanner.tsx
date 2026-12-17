import React, { useEffect, useRef, useState } from 'react';
import { Shield, SlidersHorizontal, X, Cookie } from 'lucide-react';
import { useConsent } from '../context/ConsentContext';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ConsentBannerProps {
  onNavigateLegal?: (doc: 'privacy' | 'cookies') => void;
}

export const ConsentBanner: React.FC<ConsentBannerProps> = ({ onNavigateLegal }) => {
  const {
    consent,
    isBannerVisible,
    isPreferencesOpen,
    acceptAll,
    rejectNonEssential,
    savePreferences,
    openPreferences,
    closePreferences,
  } = useConsent();

  const [thirdPartyDraft, setThirdPartyDraft] = useState(consent.thirdPartyEmbeds);
  const [analyticsDraft, setAnalyticsDraft] = useState(consent.analytics);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isPreferencesOpen) {
      setThirdPartyDraft(consent.thirdPartyEmbeds);
      setAnalyticsDraft(consent.analytics);
    }
  }, [isPreferencesOpen, consent.thirdPartyEmbeds, consent.analytics]);

  useFocusTrap(dialogRef, isPreferencesOpen, closePreferences);

  return (
    <>
      {isBannerVisible && !isPreferencesOpen && (
        <section
          role="region"
          aria-label="Cookie and Storage Consent"
          className="fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-6 sm:right-auto sm:max-w-xl z-[70] rounded-2xl bg-[#090d16]/95 backdrop-blur-2xl border border-amber-400/35 p-3.5 sm:p-5 shadow-[0_24px_60px_rgba(0,0,0,0.9)] space-y-3 max-h-[65dvh] overflow-y-auto"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300 shrink-0">
              <Cookie className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="space-y-1 text-xs">
              <h2 className="font-bold text-white uppercase tracking-wider font-mono text-xs">
                Privacy &amp; Storage Choices
              </h2>
              <p className="text-slate-300 leading-relaxed">
                ODIN uses essential browser storage (<code className="text-amber-300 font-mono">localStorage</code> &amp;{' '}
                <code className="text-amber-300 font-mono">IndexedDB</code>) to save your journal, risk limits, and sign-in
                session. Optional third-party TradingView chart embeds stay blocked until you opt in.
              </p>
              {onNavigateLegal && (
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onNavigateLegal('cookies')}
                    className="text-amber-300 hover:text-amber-200 underline cursor-pointer"
                  >
                    Cookie Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateLegal('privacy')}
                    className="text-amber-300 hover:text-amber-200 underline cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Equal-prominence non-manipulative choices */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={openPreferences}
              className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/15 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Customize</span>
            </button>
            <button
              type="button"
              onClick={rejectNonEssential}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/20 text-slate-100 text-xs font-bold cursor-pointer"
            >
              Reject Non-Essential
            </button>
            <button
              type="button"
              onClick={acceptAll}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Accept All
            </button>
          </div>
        </section>
      )}

      {isPreferencesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cookie and Storage Preferences"
          className="fixed inset-0 z-[95] flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto"
          onClick={closePreferences}
        >
          <div
            ref={dialogRef}
            className="relative w-full max-w-lg rounded-3xl bg-[#090d16] border border-amber-400/35 p-4 sm:p-6 my-auto shadow-[0_25px_70px_rgba(0,0,0,0.92)] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300">
                  <Shield className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                    Cookie &amp; Storage Preferences
                  </h2>
                  <p className="text-xs text-slate-300">
                    Choose which optional storage and third-party embeds are permitted.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-autofocus="true"
                onClick={closePreferences}
                aria-label="Close Cookie Preferences"
                className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/15 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-white">Essential Terminal Storage</div>
                  <p className="text-slate-300 leading-relaxed">
                    Always active. Stores your journal trades, account balances, authentication session, and consent choice.
                  </p>
                </div>
                <span className="px-2 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-mono text-[11px] shrink-0">
                  Always On
                </span>
              </div>

              <label className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/15 flex items-start justify-between gap-3 cursor-pointer hover:border-amber-400/40">
                <div className="space-y-1">
                  <span className="font-bold text-white block">Third-Party Chart Embeds (TradingView)</span>
                  <span className="text-slate-300 leading-relaxed block">
                    Allows loading <code className="text-amber-300 font-mono">s3.tradingview.com/tv.js</code> widgets and external chart frames.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={thirdPartyDraft}
                  onChange={(e) => setThirdPartyDraft(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/15 flex items-start justify-between gap-3 cursor-pointer hover:border-amber-400/40">
                <div className="space-y-1">
                  <span className="font-bold text-white block">Optional Usage Diagnostics</span>
                  <span className="text-slate-300 leading-relaxed block">
                    No third-party behavioral analytics trackers are active in ODIN. Reserved strictly for optional opt-in diagnostics.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={analyticsDraft}
                  onChange={(e) => setAnalyticsDraft(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={rejectNonEssential}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/20 text-slate-100 text-xs font-bold cursor-pointer"
              >
                Reject Non-Essential
              </button>
              <button
                type="button"
                onClick={() =>
                  savePreferences({
                    thirdPartyEmbeds: thirdPartyDraft,
                    analytics: analyticsDraft,
                  })
                }
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold cursor-pointer"
              >
                Save Choices
              </button>
              <button
                type="button"
                onClick={acceptAll}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Accept All
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
