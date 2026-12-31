import React, { useRef } from 'react';
import { Sparkles, X, ArrowRight, Check } from 'lucide-react';
import type { ReleaseNoteCategory, ReleaseNoteEntry } from '../data/releaseNotes';
import { useFocusTrap } from '../lib/useFocusTrap';

export interface WhatsNewModalProps {
  isOpen: boolean;
  entry: ReleaseNoteEntry;
  onDismiss: () => void;
  onViewAll: () => void;
}

const CATEGORY_STYLES: Record<ReleaseNoteCategory, string> = {
  Feature: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
  Visual: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  Fix: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
  Safety: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
};

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({
  isOpen,
  entry,
  onDismiss,
  onViewAll,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onDismiss);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
      data-testid="whats-new-modal"
      onClick={onDismiss}
      className="fixed inset-0 z-[96] flex items-center justify-center p-3 sm:p-5 bg-black/65 backdrop-blur-md"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl glass-tile rounded-3xl p-5 sm:p-7 space-y-5 border border-white/20 shadow-2xl max-h-[88dvh] overflow-y-auto"
      >
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close update notes"
          className="absolute top-4 right-4 p-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 hover:text-white border border-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="glass-icon-box w-11 h-11 shrink-0 text-amber-300">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/35">
                What&apos;s New · v{entry.version}
              </span>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {entry.date}
              </span>
            </div>
            <h2 id="whats-new-title" className="text-base sm:text-lg font-bold text-white leading-snug">
              {entry.title}
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">{entry.summary}</p>
          </div>
        </div>

        <ul className="space-y-2.5 border-t border-white/10 pt-4">
          {entry.items.map((item, idx) => (
            <li
              key={`${entry.version}-${idx}`}
              className="glass-tile-subtle rounded-2xl p-3 flex items-start gap-2.5 text-xs"
            >
              <span
                className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md border shrink-0 mt-0.5 ${
                  CATEGORY_STYLES[item.category]
                }`}
              >
                {item.category}
              </span>
              <span className="text-slate-200 leading-relaxed">{item.text}</span>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
          >
            <span>View All Updates</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-lg transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Got It</span>
          </button>
        </div>
      </div>
    </div>
  );
};
