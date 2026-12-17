import React, { useState, useRef } from 'react';
import { X, Upload, AlertTriangle, CheckCircle2, FileWarning } from 'lucide-react';
import type { ImportMode, ImportPreview } from '../lib/importExport';
import { useFocusTrap } from '../lib/useFocusTrap';

interface ImportBackupModalProps {
  file: File;
  preview: ImportPreview;
  existingCount: number;
  onConfirm: (mode: ImportMode, confirmReplace: boolean) => Promise<void>;
  onClose: () => void;
}

export const ImportBackupModal: React.FC<ImportBackupModalProps> = ({
  file,
  preview,
  existingCount,
  onConfirm,
  onClose,
}) => {
  const [mode, setMode] = useState<ImportMode>('merge');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const canSubmit =
    !isSubmitting &&
    (preview.counts.newCount > 0 || (mode === 'replace' && preview.validTrades.length > 0)) &&
    (mode === 'merge' || confirmReplace);

  const handleConfirm = async () => {
    setIsSubmitting(true);
    try {
      await onConfirm(mode, confirmReplace);
    } finally {
      setIsSubmitting(false);
    }
  };

  useFocusTrap(dialogRef, true, onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import Backup Preview"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg glass-tile rounded-3xl p-5 sm:p-6 my-auto space-y-5 border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.9)]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Import Backup Modal"
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1">
          <h2 className="text-base font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
            <Upload className="w-4 h-4 text-amber-400" />
            <span>Import Backup Preview</span>
          </h2>
          <p className="text-xs text-slate-400 font-mono truncate">{file.name}</p>
        </div>

        {/* Count Preview Grid */}
        <div className="grid grid-cols-3 gap-3 text-center font-mono">
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
            <div className="text-lg font-black text-emerald-400">{preview.counts.newCount}</div>
            <div className="text-[11px] text-slate-300">New Trades</div>
          </div>
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30">
            <div className="text-lg font-black text-amber-400">{preview.counts.duplicateCount}</div>
            <div className="text-[11px] text-slate-300">Duplicate IDs</div>
          </div>
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30">
            <div className="text-lg font-black text-rose-400">{preview.counts.invalidCount}</div>
            <div className="text-[11px] text-slate-300">Invalid Rows</div>
          </div>
        </div>

        {/* Invalid Rows Report */}
        {preview.errors.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-1.5 text-xs font-mono">
            <div className="flex items-center gap-1.5 text-rose-300 font-bold">
              <FileWarning className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Invalid rows will be skipped & reported ({preview.errors.length}):</span>
            </div>
            <ul className="max-h-24 overflow-y-auto space-y-1 text-[11px] text-rose-200/90">
              {preview.errors.map((err) => (
                <li key={err.row}>
                  Row {err.row}: {err.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Mode Selector */}
        <div className="space-y-2.5 text-xs font-mono">
          <label
            className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
              mode === 'merge'
                ? 'bg-emerald-500/10 border-emerald-400/50 text-white'
                : 'bg-black/40 border-white/10 text-slate-300'
            }`}
          >
            <input
              type="radio"
              name="importMode"
              checked={mode === 'merge'}
              onChange={() => {
                setMode('merge');
                setConfirmReplace(false);
              }}
              className="mt-1"
            />
            <div>
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Merge with Existing ({existingCount} kept)</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Adds {preview.counts.newCount} new trade(s) and skips {preview.counts.duplicateCount} matching ID(s).
              </div>
            </div>
          </label>

          <label
            className={`flex items-start gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
              mode === 'replace'
                ? 'bg-rose-500/10 border-rose-400/50 text-white'
                : 'bg-black/40 border-white/10 text-slate-300'
            }`}
          >
            <input
              type="radio"
              name="importMode"
              checked={mode === 'replace'}
              onChange={() => setMode('replace')}
              className="mt-1"
            />
            <div>
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                <span>Replace Entire Journal</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Clears all {existingCount} existing trades and restores {preview.validTrades.length} valid trade(s).
              </div>
            </div>
          </label>
        </div>

        {/* Explicit Replace Confirmation */}
        {mode === 'replace' && (
          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 font-mono cursor-pointer">
            <input
              type="checkbox"
              checked={confirmReplace}
              onChange={(e) => setConfirmReplace(e.target.checked)}
              className="mt-0.5"
            />
            <span>I understand and confirm overwriting all {existingCount} existing trades.</span>
          </label>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-40 text-slate-950 font-bold text-xs font-mono cursor-pointer"
          >
            {isSubmitting ? 'Importing...' : mode === 'replace' ? 'Confirm Replace' : 'Merge Trades'}
          </button>
        </div>
      </div>
    </div>
  );
};
