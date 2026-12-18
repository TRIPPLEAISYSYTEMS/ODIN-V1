import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { SupabaseAuthForm } from './SupabaseAuthForm';
import { useFocusTrap } from '../lib/useFocusTrap';

interface SupabaseAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SupabaseAuthModal: React.FC<SupabaseAuthModalProps> = ({ isOpen, onClose }) => {
  const { setActiveTab, openSettingsSection } = useTrading();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Supabase Cloud Authentication"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md glass-tile rounded-3xl p-4 sm:p-7 border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.85)] my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Authentication Modal"
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        <SupabaseAuthForm
          variant="modal"
          isActive={isOpen}
          onAuthComplete={onClose}
          onNavigateSettings={() => {
            onClose();
            if (typeof openSettingsSection === 'function') {
              openSettingsSection('ai_keys');
            } else {
              setActiveTab('settings');
            }
          }}
          onOpenLoginPage={() => {
            onClose();
            setActiveTab('login');
          }}
          onNavigateLegal={(tab) => {
            onClose();
            setActiveTab(tab);
          }}
        />
      </div>
    </div>
  );
};
