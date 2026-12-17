import React, { useState, useRef } from 'react';
import { Instrument, AssetClass } from '../lib/instruments/registry';
import { useInstruments } from '../lib/instruments/useInstruments';
import { X, Check, Sliders, AlertCircle, Save, Trash2 } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface EditInstrumentModalProps {
  instrument: Instrument;
  onClose: () => void;
  trades?: any[];
}

export const EditInstrumentModal: React.FC<EditInstrumentModalProps> = ({
  instrument,
  onClose,
  trades = [],
}) => {
  const { updateInstrument, archiveInstrument, deleteInstrument } = useInstruments();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const [symbol, setSymbol] = useState(instrument.symbol);
  const [displayName, setDisplayName] = useState(instrument.displayName || instrument.symbol);
  const [assetClass, setAssetClass] = useState<AssetClass>(instrument.assetClass || 'forex');
  const [pipSize, setPipSize] = useState<number>(instrument.pipSize);
  const [decimals, setDecimals] = useState<number>(instrument.decimals);
  const [contractSize, setContractSize] = useState<number>(instrument.contractSize);
  const [quoteCurrency, setQuoteCurrency] = useState<string>(instrument.quoteCurrency || 'USD');
  const [defaultSpreadPips, setDefaultSpreadPips] = useState<number>(instrument.defaultSpreadPips || 1.0);
  const [commissionPerLotUSD, setCommissionPerLotUSD] = useState<number>(instrument.commissionPerLotUSD || 7.0);
  const [minLot, setMinLot] = useState<number>(instrument.minLot || 0.01);
  const [maxLot, setMaxLot] = useState<number>(instrument.maxLot || 100.0);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      await updateInstrument(instrument.symbol, {
        displayName,
        assetClass,
        pipSize: Number(pipSize),
        decimals: Number(decimals),
        contractSize: Number(contractSize),
        quoteCurrency: quoteCurrency.toUpperCase(),
        defaultSpreadPips: Number(defaultSpreadPips),
        commissionPerLotUSD: Number(commissionPerLotUSD),
        minLot: Number(minLot),
        maxLot: Number(maxLot),
      });

      setSuccessMsg(`Successfully updated specifications for ${instrument.symbol}`);
      setTimeout(() => onClose(), 800);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update instrument');
    }
  };

  const handleArchive = async () => {
    try {
      await archiveInstrument(instrument.symbol);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to archive instrument');
    }
  };

  useFocusTrap(dialogRef, true, onClose);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Instrument Specs: ${instrument.symbol}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-amber-500/40 rounded-2xl p-4 sm:p-6 max-w-lg w-full my-auto shadow-2xl space-y-4 text-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white font-mono">
              Edit Instrument Specs: {instrument.symbol}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close edit modal for ${instrument.symbol}`}
            className="p-1 text-slate-400 hover:text-white rounded bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-950/80 border border-red-800/80 rounded-xl text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 bg-emerald-950/80 border border-emerald-800/80 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 font-semibold mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1">Asset Class</label>
              <select
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as AssetClass)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none focus:border-amber-500"
              >
                <option value="forex">Forex</option>
                <option value="metal">Metals</option>
                <option value="index">Indices</option>
                <option value="crypto">Crypto</option>
                <option value="commodity">Commodities</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 font-semibold mb-1">Pip Size</label>
              <input
                type="number"
                step="any"
                required
                value={pipSize}
                onChange={(e) => setPipSize(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1">Decimals</label>
              <input
                type="number"
                required
                value={decimals}
                onChange={(e) => setDecimals(parseInt(e.target.value) || 2)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1">Contract Size</label>
              <input
                type="number"
                required
                value={contractSize}
                onChange={(e) => setContractSize(parseFloat(e.target.value) || 100000)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 font-semibold mb-1">Quote Currency</label>
              <input
                type="text"
                required
                value={quoteCurrency}
                onChange={(e) => setQuoteCurrency(e.target.value.toUpperCase())}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white uppercase focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1">Default Spread (pips)</label>
              <input
                type="number"
                step="0.1"
                value={defaultSpreadPips}
                onChange={(e) => setDefaultSpreadPips(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1">Commission ($/lot)</label>
              <input
                type="number"
                step="0.5"
                value={commissionPerLotUSD}
                onChange={(e) => setCommissionPerLotUSD(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-3 flex items-center justify-between border-t border-slate-800">
            <button
              type="button"
              onClick={handleArchive}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs rounded-xl font-semibold flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Archive Pair
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-800 text-slate-300 hover:text-white text-xs rounded-xl font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs rounded-xl flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
