import React from 'react';
import { Sparkles, Eye } from 'lucide-react';
import { RELEASE_NOTES, type ReleaseNoteCategory } from '../../data/releaseNotes';
import { APP_VERSION } from '../../lib/version';

export interface UpdatesSectionProps {
  onShowLatestPopup?: () => void;
}

const CATEGORY_STYLES: Record<ReleaseNoteCategory, string> = {
  Feature: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
  Visual: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  Fix: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35',
  Safety: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
};

export const UpdatesSection: React.FC<UpdatesSectionProps> = ({ onShowLatestPopup }) => {
  return (
    <div className="space-y-5" data-testid="settings-updates-section">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div className="space-y-1">
          <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Updates &amp; Release Notes</span>
          </h3>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Every ODIN release records a user-facing update note here. Currently running{' '}
            <span className="font-mono text-amber-300 font-semibold">v{APP_VERSION}</span>.
          </p>
        </div>

        {onShowLatestPopup && (
          <button
            type="button"
            onClick={onShowLatestPopup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Show Latest Popup</span>
          </button>
        )}
      </div>

      <div className="space-y-3.5">
        {RELEASE_NOTES.map((entry, entryIdx) => {
          const isCurrent = entry.version === APP_VERSION || entryIdx === 0;
          return (
            <article
              key={entry.version}
              className={`p-4 rounded-2xl border space-y-3 ${
                isCurrent
                  ? 'glass-tile border-amber-400/40'
                  : 'glass-tile-subtle border-white/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-amber-300">
                    v{entry.version}
                  </span>
                  {isCurrent && (
                    <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/35">
                      Latest
                    </span>
                  )}
                  <h4 className="text-sm font-bold text-white">{entry.title}</h4>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {entry.date}
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{entry.summary}</p>

              <ul className="space-y-2 pt-1">
                {entry.items.map((item, idx) => (
                  <li key={`${entry.version}-item-${idx}`} className="flex items-start gap-2 text-xs">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 mt-0.5 ${
                        CATEGORY_STYLES[item.category]
                      }`}
                    >
                      {item.category}
                    </span>
                    <span className="text-slate-200 leading-relaxed">{item.text}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </div>
  );
};
