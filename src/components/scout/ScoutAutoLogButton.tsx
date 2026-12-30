import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, FlaskConical, ShieldCheck, Zap } from 'lucide-react';
import type { ScoutAlert } from '../../types/scout';
import type { Trade } from '../../types/trade';
import type { ScoutAutoLogMode } from '../../lib/scout/scoutAutoLog';

export interface ScoutAutoLogButtonProps {
  alert: ScoutAlert;
  compact?: boolean;
  activeAccountName?: string;
  loggedTestTrade?: Trade;
  loggedActualTrade?: Trade;
  onAutoLog: (alert: ScoutAlert, mode: ScoutAutoLogMode) => void;
}

function formatOutcomeTag(trade: Trade): string {
  if (trade.status === 'OPEN') return 'OPEN';
  const rText =
    typeof trade.realizedR === 'number' && Number.isFinite(trade.realizedR)
      ? ` ${trade.realizedR > 0 ? '+' : ''}${trade.realizedR}R`
      : '';
  return `${trade.status}${rText}`;
}

export const ScoutAutoLogButton: React.FC<ScoutAutoLogButtonProps> = ({
  alert,
  compact = false,
  activeAccountName = 'Active Account',
  loggedTestTrade,
  loggedActualTrade,
  onAutoLog,
}) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const updateMenuPosition = () => {
    if (!compact || !buttonRef.current || typeof window === 'undefined') {
      setMenuPos(null);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    const menuWidth = 288;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    const clampedTop = Math.min(window.innerHeight - 180, rect.bottom + 6);
    setMenuPos({ top: Math.max(8, clampedTop), left: clampedLeft });
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const handleScrollOrResize = () => {
      if (compact) setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open, compact]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        updateMenuPosition();
      }
      return next;
    });
  };

  const handleSelect = (mode: ScoutAutoLogMode) => {
    setOpen(false);
    onAutoLog(alert, mode);
  };

  const hasAnyLogged = Boolean(loggedTestTrade || loggedActualTrade);

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? `Auto-log trade for ${alert.pair}` : 'Auto-Log Trade'}
        title="Auto-Log Trade (Test Demo or Actual)"
        onClick={handleToggle}
        className={
          compact
            ? `px-2 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                hasAnyLogged
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-sky-500/15 border-sky-400/40 text-sky-200 hover:bg-sky-500/25'
              }`
            : `w-full min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                hasAnyLogged
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/30'
                  : 'bg-sky-500/20 border-sky-400/50 text-sky-100 hover:bg-sky-500/30'
              }`
        }
      >
        <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Auto-Log' : 'Auto-Log Trade'}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`Auto-log options for ${alert.pair}`}
          style={
            compact && menuPos
              ? { position: 'fixed', top: menuPos.top, left: menuPos.left }
              : undefined
          }
          className={`z-50 rounded-xl bg-slate-950/95 border border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.65)] backdrop-blur-md p-1.5 space-y-1 ${
            compact ? 'w-72' : 'absolute left-0 right-0 mt-1.5 min-w-[260px]'
          }`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => handleSelect('TEST')}
            className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-sky-500/15 transition-colors cursor-pointer space-y-0.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-200">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Test Trade (Demo Account)</span>
              </span>
              {loggedTestTrade && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-[10px] font-mono text-sky-200">
                  {formatOutcomeTag(loggedTestTrade)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              Logs to separate <strong className="text-slate-200">Scout Research Lab (Test Demo)</strong> account. Outcome (WIN/LOSS/BE) is auto-logged by the system.
            </p>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => handleSelect('ACTUAL')}
            className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-amber-500/15 transition-colors cursor-pointer space-y-0.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Actual Trade ({activeAccountName})</span>
              </span>
              {loggedActualTrade && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-mono text-amber-200">
                  {formatOutcomeTag(loggedActualTrade)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              Logs directly to your active account with full risk gate checks and live outcome tracking.
            </p>
          </button>
        </div>
      )}
    </div>
  );
};
