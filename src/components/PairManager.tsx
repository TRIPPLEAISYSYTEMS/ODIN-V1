import React, { useState, useEffect } from 'react';
import { Instrument, AssetClass, getDefaultTemplateByAssetClass } from '../lib/instruments/registry';
import { useInstruments } from '../lib/instruments/useInstruments';
import { Plus, Archive, RefreshCw, Trash2, Search, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { useOptionalTrading } from '../context/TradingContext';
import { getMarketHeadersAsync } from '../lib/aiClient';

interface PairManagerProps {
  onSelectPair?: (symbol: string) => void;
  onClose?: () => void;
  trades?: any[];
  alerts?: any[];
  strategies?: any[];
}

export const PairManager: React.FC<PairManagerProps> = ({
  onSelectPair,
  onClose,
  trades = [],
  alerts = [],
  strategies = [],
}) => {
  const tradingCtx = useOptionalTrading();
  const {
    activeInstruments,
    allInstruments,
    addInstrument,
    archiveInstrument,
    restoreInstrument,
    deleteInstrument,
  } = useInstruments();

  const [tab, setTab] = useState<'active' | 'archived' | 'add'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Add form state
  const [symbolInput, setSymbolInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [assetClass, setAssetClass] = useState<AssetClass>('forex');
  const [pipSize, setPipSize] = useState<number>(0.0001);
  const [decimals, setDecimals] = useState<number>(5);
  const [contractSize, setContractSize] = useState<number>(100000);
  const [quoteCurrency, setQuoteCurrency] = useState<string>('USD');
  const [defaultSpreadPips, setDefaultSpreadPips] = useState<number>(1.0);
  const [commissionPerLotUSD, setCommissionPerLotUSD] = useState<number>(7.0);

  const [providerSymbols, setProviderSymbols] = useState<any[]>([]);
  const [loadingProviderSymbols, setLoadingProviderSymbols] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteSymbol, setConfirmDeleteSymbol] = useState<string | null>(null);

  // Auto fill template when symbol or assetClass changes
  useEffect(() => {
    if (symbolInput.trim()) {
      const template = getDefaultTemplateByAssetClass(assetClass, symbolInput);
      setPipSize(template.pipSize);
      setDecimals(template.decimals);
      setContractSize(template.contractSize);
      setQuoteCurrency(template.quoteCurrency);
      setDefaultSpreadPips(template.defaultSpreadPips);
    }
  }, [symbolInput, assetClass]);

  // Fetch available symbols from backend API if available
  useEffect(() => {
    async function fetchSymbols() {
      setLoadingProviderSymbols(true);
      try {
        const headers = await getMarketHeadersAsync(tradingCtx?.settings);
        const res = await fetch('/api/market/symbols', { headers });
        if (res.ok) {
          const data = await res.json();
          setProviderSymbols(data.symbols || []);
        }
      } catch (err) {
        // API offline or static mode
      } finally {
        setLoadingProviderSymbols(false);
      }
    }
    if (tab === 'add') {
      fetchSymbols();
    }
  }, [tab]);

  const countReferences = (symbol: string): number => {
    const symUpper = symbol.toUpperCase();
    const tradeCount = trades.filter((t) => t.pair?.toUpperCase() === symUpper).length;
    const alertCount = alerts.filter((a) => a.symbol?.toUpperCase() === symUpper).length;
    const stratCount = strategies.filter((s) => s.pairs?.some((p: string) => p.toUpperCase() === symUpper)).length;
    return tradeCount + alertCount + stratCount;
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const sym = symbolInput.trim().toUpperCase();
    if (!sym) {
      setErrorMsg('Symbol is required.');
      return;
    }

    try {
      const newInst: Instrument = {
        symbol: sym,
        displayName: displayNameInput.trim() || sym,
        assetClass,
        pipSize: Number(pipSize),
        decimals: Number(decimals),
        contractSize: Number(contractSize),
        quoteCurrency: quoteCurrency.trim().toUpperCase() || 'USD',
        defaultSpreadPips: Number(defaultSpreadPips),
        commissionPerLotUSD: Number(commissionPerLotUSD),
        minLot: 0.01,
        maxLot: 100.0,
        stepLot: 0.01,
        enabled: true,
        archived: false,
        sortOrder: allInstruments.length + 1,
      };

      await addInstrument(newInst);
      setSuccessMsg(`Successfully added pair ${sym}`);
      setSymbolInput('');
      setDisplayNameInput('');
      if (onSelectPair) onSelectPair(sym);
      setTimeout(() => setTab('active'), 800);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to add instrument');
    }
  };

  const handleArchive = async (symbol: string) => {
    setErrorMsg(null);
    try {
      await archiveInstrument(symbol);
      setSuccessMsg(`Archived ${symbol}. It can still be viewed in historical reports.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to archive');
    }
  };

  const handleRestore = async (symbol: string) => {
    setErrorMsg(null);
    try {
      await restoreInstrument(symbol);
      setSuccessMsg(`Restored ${symbol} to active pairs.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to restore');
    }
  };

  const handleDelete = (symbol: string) => {
    setErrorMsg(null);
    const refs = countReferences(symbol);
    if (refs > 0) {
      setErrorMsg(`Cannot delete ${symbol}: referenced by ${refs} active trade(s)/record(s). Archive it instead.`);
      return;
    }
    setConfirmDeleteSymbol(symbol);
  };

  const executeDelete = async () => {
    if (!confirmDeleteSymbol) return;
    const sym = confirmDeleteSymbol;
    setConfirmDeleteSymbol(null);
    try {
      await deleteInstrument(sym, countReferences(sym));
      setSuccessMsg(`Permanently deleted ${sym}`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete');
    }
  };

  const archivedInstruments = allInstruments.filter((i) => i.archived);
  const filteredActive = activeInstruments.filter(
    (i) =>
      i.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
      i.displayName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl text-slate-200 max-w-2xl w-full">
      <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-4">
        <div>
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            Instrument Registry & Pair Manager
          </h3>
          <p className="text-xs text-slate-400">
            Manage trading pairs across Rules Hub, Backtest Lab, Journal, Charts, and Filters.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Pair Manager"
            className="text-slate-400 hover:text-white text-sm px-2 py-1 bg-slate-800 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Close
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="mb-4 p-3 bg-red-950/80 border border-red-800/80 rounded-lg text-red-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="mb-4 p-3 bg-emerald-950/80 border border-emerald-800/80 rounded-lg text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex items-center gap-2 mb-4 border-b border-slate-800/80 pb-2">
        <button
          onClick={() => setTab('active')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'active'
              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
              : 'text-slate-400 hover:text-white bg-slate-800/50'
          }`}
        >
          Active Pairs ({activeInstruments.length})
        </button>
        <button
          onClick={() => setTab('add')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
            tab === 'add'
              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
              : 'text-slate-400 hover:text-white bg-slate-800/50'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          Add Pair
        </button>
        <button
          onClick={() => setTab('archived')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'archived'
              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
              : 'text-slate-400 hover:text-white bg-slate-800/50'
          }`}
        >
          Archived Pairs ({archivedInstruments.length})
        </button>
      </div>

      {tab === 'active' && (
        <div>
          <div className="relative mb-3">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search pairs by symbol or name"
              placeholder="Search pairs by symbol or name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500/50"
            />
          </div>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {filteredActive.map((inst) => {
              const refs = countReferences(inst.symbol);
              return (
                <div
                  key={inst.symbol}
                  className="flex items-center justify-between bg-slate-950/60 border border-slate-800/80 p-3 rounded-lg hover:border-slate-700 transition-colors"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-sm">{inst.symbol}</span>
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded">
                        {inst.assetClass}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-3">
                      <span>Pip: {inst.pipSize}</span>
                      <span>Contract: {inst.contractSize.toLocaleString()}</span>
                      <span>Spread: {inst.defaultSpreadPips} pips</span>
                      {refs > 0 && <span className="text-slate-400">({refs} refs)</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {onSelectPair && (
                      <button
                        onClick={() => {
                          onSelectPair(inst.symbol);
                          if (onClose) onClose();
                        }}
                        className="px-2.5 py-1 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 text-xs rounded font-medium"
                      >
                        Select
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleArchive(inst.symbol)}
                      title="Archive pair (safe, preserves history)"
                      aria-label={`Archive ${inst.symbol}`}
                      className="p-1.5 text-slate-400 hover:text-amber-400 hover:bg-slate-800 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-colors"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'add' && (
        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Symbol (e.g. EUR/USD, XAU/USD, BTC/USD)
              </label>
              <input
                type="text"
                required
                placeholder="USD/CHF"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white uppercase focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Asset Class</label>
              <select
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as AssetClass)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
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

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Pip Size</label>
              <input
                type="number"
                step="any"
                required
                value={pipSize}
                onChange={(e) => setPipSize(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Decimals</label>
              <input
                type="number"
                required
                value={decimals}
                onChange={(e) => setDecimals(parseInt(e.target.value) || 2)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Contract Size</label>
              <input
                type="number"
                required
                value={contractSize}
                onChange={(e) => setContractSize(parseFloat(e.target.value) || 100000)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Quote Currency</label>
              <input
                type="text"
                required
                value={quoteCurrency}
                onChange={(e) => setQuoteCurrency(e.target.value.toUpperCase())}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Default Spread (pips)</label>
              <input
                type="number"
                step="0.1"
                value={defaultSpreadPips}
                onChange={(e) => setDefaultSpreadPips(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">Commission ($/lot)</label>
              <input
                type="number"
                step="0.5"
                value={commissionPerLotUSD}
                onChange={(e) => setCommissionPerLotUSD(parseFloat(e.target.value) || 0)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
          </div>

          {providerSymbols.length > 0 && (
            <div className="pt-2 border-t border-slate-800">
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Available Provider Instruments ({providerSymbols.length})
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {providerSymbols.slice(0, 30).map((ps: any) => (
                  <button
                    key={ps.symbol}
                    type="button"
                    onClick={() => setSymbolInput(ps.symbol)}
                    className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] rounded"
                  >
                    {ps.symbol}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setTab('active')}
              className="px-4 py-2 bg-slate-800 text-slate-300 hover:text-white text-xs rounded-lg font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black text-xs rounded-lg font-bold"
            >
              Add Instrument
            </button>
          </div>
        </form>
      )}

      {tab === 'archived' && (
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {archivedInstruments.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-4 text-center">No archived instruments.</p>
          ) : (
            archivedInstruments.map((inst) => {
              const refs = countReferences(inst.symbol);
              return (
                <div
                  key={inst.symbol}
                  className="flex items-center justify-between bg-slate-950/60 border border-slate-800/80 p-3 rounded-lg"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-300 text-sm">{inst.symbol}</span>
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded">
                        Archived
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {refs > 0 ? `Preserved in ${refs} historical records` : 'No referenced trades'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleRestore(inst.symbol)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded font-medium flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(inst.symbol)}
                      title={refs > 0 ? `Cannot delete: referenced by ${refs} record(s)` : 'Permanently delete'}
                      aria-label={`Delete ${inst.symbol}`}
                      className={`p-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-colors ${
                        refs > 0 ? 'text-slate-400 cursor-not-allowed' : 'text-red-400 hover:bg-red-950/50'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDeleteSymbol)}
        title="Delete Trading Pair"
        message={confirmDeleteSymbol ? `Are you sure you want to permanently delete ${confirmDeleteSymbol}?` : ''}
        confirmLabel="Delete Pair"
        onCancel={() => setConfirmDeleteSymbol(null)}
        onConfirm={executeDelete}
      />
    </div>
  );
};
