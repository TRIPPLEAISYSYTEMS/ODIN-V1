import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import { UPDATE_NOTES, markUpdateNoteSeen } from '../data/updateNotes';
import { APP_VERSION } from '../lib/version';
import { useFocusTrap } from '../lib/useFocusTrap';

interface UpdateNotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMarkSeen?: () => void;
}

export const UpdateNotesModal: React.FC<UpdateNotesModalProps> = ({ isOpen, onClose, onMarkSeen }) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    markUpdateNoteSeen();
    onMarkSeen?.();
  }, [isOpen, onMarkSeen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="What's New and Update Notes"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl glass-tile rounded-3xl border border-amber-400/25 shadow-[0_25px_70px_rgba(0,0,0,0.9)] flex flex-col my-auto max-h-[88dvh] overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
                <span>Update Notes</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[11px] font-mono font-bold text-amber-300">
                  v{APP_VERSION}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 font-mono">
                Summary of recent changes and improvements in ODIN
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Update Notes"
            className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {UPDATE_NOTES.map((note, idx) => (
            <article
              key={note.id}
              className={`p-4 rounded-2xl border space-y-2.5 ${
                idx === 0
                  ? 'bg-amber-500/10 border-amber-400/35'
                  : 'bg-black/35 border-white/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-white">{note.title}</h3>
                  {idx === 0 && (
                    <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[10px] font-bold uppercase tracking-wider">
                      Latest
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <span>v{note.version}</span>
                  <span aria-hidden="true">·</span>
                  <span>{note.date}</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{note.summary}</p>

              <ul className="space-y-1.5 pt-1">
                {note.changes.map((change) => (
                  <li key={change} className="flex items-start gap-2 text-xs text-slate-200">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{change}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <div className="px-6 py-3.5 border-t border-white/10 bg-black/40 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
