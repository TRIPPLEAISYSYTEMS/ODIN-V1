import React, { useEffect } from 'react';
import { useTrading } from '../context/TradingContext';
import { X, Download } from 'lucide-react';
import { useResolvedMediaUrl } from './MediaElements';

export const ScreenshotModal: React.FC = () => {
  const { activeScreenshotModal, closeScreenshotModal } = useTrading();
  const rawUrl = activeScreenshotModal.screenshot?.url;
  const resolvedUrl = useResolvedMediaUrl(rawUrl);

  useEffect(() => {
    if (!activeScreenshotModal.isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeScreenshotModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeScreenshotModal.isOpen, closeScreenshotModal]);

  if (!activeScreenshotModal.isOpen || !activeScreenshotModal.screenshot) return null;

  const { screenshot } = activeScreenshotModal;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Screenshot Viewer: ${screenshot.label}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl"
      onClick={closeScreenshotModal}
    >
      <div
        className="relative max-w-5xl w-full glass-tile rounded-3xl overflow-hidden shadow-[0_25px_60px_rgba(0,0,0,0.9),0_0_40px_rgba(245,158,11,0.2)] flex flex-col border border-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] bg-black/50 backdrop-blur-xl">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              {screenshot.label}
            </h3>
            {screenshot.caption && (
              <p className="text-xs text-slate-400 mt-0.5">{screenshot.caption}</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <a
              href={resolvedUrl || '#'}
              download="odin_chart_screenshot"
              target="_blank"
              rel="noreferrer"
              aria-label={`Open full size ${screenshot.label}`}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-colors"
              title="Open full size"
            >
              <Download className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={closeScreenshotModal}
              aria-label="Close screenshot modal"
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Image Display */}
        <div className="relative flex items-center justify-center bg-black/40 min-h-[400px] max-h-[75vh] p-2 overflow-auto">
          {resolvedUrl ? (
            <img
              src={resolvedUrl}
              alt={screenshot.label}
              className="max-w-full max-h-[70vh] object-contain rounded"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="text-xs font-mono text-slate-400">Loading screenshot from local storage...</span>
          )}
        </div>
      </div>
    </div>
  );
};
