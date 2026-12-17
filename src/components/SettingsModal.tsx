import React, { useRef } from 'react';
import { Sliders, X } from 'lucide-react';
import { SettingsPanel } from './SettingsPanel';
import { useFocusTrap } from '../lib/useFocusTrap';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="System and Profile Settings"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl glass-tile rounded-3xl border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.9)] flex flex-col my-auto max-h-[92dvh] sm:max-h-[90dvh] overflow-hidden animate-in fade-in zoom-in-95"
      >
        <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-white/10 bg-black/40 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-400">
              <Sliders className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white uppercase tracking-wider">
                System &amp; Profile Settings
              </h2>
              <p className="text-[11px] text-slate-400">
                Personalize your trader identity, session timings, timezone, rollover, and risk rules
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Settings Modal"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <SettingsPanel mode="modal" onClose={onClose} />
      </div>
    </div>
  );
};
