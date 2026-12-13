import React, { useEffect } from 'react';
import { useTrading } from '../context/TradingContext';
import { PairManager } from './PairManager';

export const AddPairModal: React.FC = () => {
  const { isAddPairModalOpen, closeAddPairModal, trades } = useTrading();

  useEffect(() => {
    if (!isAddPairModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAddPairModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAddPairModalOpen, closeAddPairModal]);

  if (!isAddPairModalOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Watchlist Currency Pair Manager"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative max-w-2xl w-full">
        <PairManager
          onClose={closeAddPairModal}
          trades={trades}
        />
      </div>
    </div>
  );
};
