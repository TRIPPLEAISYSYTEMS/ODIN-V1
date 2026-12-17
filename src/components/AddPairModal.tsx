import React, { useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import { PairManager } from './PairManager';
import { useFocusTrap } from '../lib/useFocusTrap';

export const AddPairModal: React.FC = () => {
  const { isAddPairModalOpen, closeAddPairModal, trades } = useTrading();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, isAddPairModalOpen, closeAddPairModal);

  if (!isAddPairModalOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Watchlist Currency Pair Manager"
      onClick={closeAddPairModal}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-2xl w-full my-auto"
      >
        <PairManager
          onClose={closeAddPairModal}
          trades={trades}
        />
      </div>
    </div>
  );
};
