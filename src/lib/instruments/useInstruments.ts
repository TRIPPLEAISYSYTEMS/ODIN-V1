import { useState, useEffect, useCallback, useMemo } from 'react';
import { Instrument, DEFAULT_INSTRUMENTS, getDefaultTemplateByAssetClass } from './registry';
import {
  getAllInstrumentsFromIDB,
  saveInstrumentToIDB,
  saveInstrumentsBatchToIDB,
  deleteInstrumentFromIDB,
} from '../db';

export function useInstruments() {
  const [instruments, setInstruments] = useState<Instrument[]>(DEFAULT_INSTRUMENTS);
  const [loaded, setLoaded] = useState(false);

  // Load from IndexedDB on initial mount
  useEffect(() => {
    async function load() {
      try {
        const stored = await getAllInstrumentsFromIDB();
        if (stored && stored.length > 0) {
          setInstruments(stored);
        } else {
          // Seed defaults
          await saveInstrumentsBatchToIDB(DEFAULT_INSTRUMENTS);
          setInstruments(DEFAULT_INSTRUMENTS);
        }
      } catch (err) {
        console.error('Failed loading instruments from IDB:', err);
        setInstruments(DEFAULT_INSTRUMENTS);
      } finally {
        setLoaded(true);
      }
    }
    load();
  }, []);

  const activeInstruments = useMemo(() => {
    return instruments.filter((i) => !i.archived && i.enabled);
  }, [instruments]);

  const allInstruments = useMemo(() => {
    return instruments;
  }, [instruments]);

  const addInstrument = useCallback(async (inst: Instrument) => {
    const symbolUpper = inst.symbol.toUpperCase();
    if (instruments.some((i) => i.symbol.toUpperCase() === symbolUpper)) {
      throw new Error(`Instrument with symbol ${symbolUpper} already exists.`);
    }

    const newInst: Instrument = {
      ...inst,
      symbol: symbolUpper,
      displayName: inst.displayName || symbolUpper,
      enabled: inst.enabled ?? true,
      archived: false,
      sortOrder: inst.sortOrder || instruments.length + 1,
    };

    setInstruments((prev) => [...prev, newInst]);
    await saveInstrumentToIDB(newInst);
  }, [instruments]);

  const updateInstrument = useCallback(async (symbol: string, updates: Partial<Instrument>) => {
    const symbolUpper = symbol.toUpperCase();
    setInstruments((prev) => {
      const next = prev.map((item) => {
        if (item.symbol.toUpperCase() === symbolUpper) {
          const updated = { ...item, ...updates };
          saveInstrumentToIDB(updated);
          return updated;
        }
        return item;
      });
      return next;
    });
  }, []);

  const archiveInstrument = useCallback(async (symbol: string) => {
    await updateInstrument(symbol, { archived: true, enabled: false });
  }, [updateInstrument]);

  const restoreInstrument = useCallback(async (symbol: string) => {
    await updateInstrument(symbol, { archived: false, enabled: true });
  }, [updateInstrument]);

  const deleteInstrument = useCallback(async (symbol: string, referencedCount: number) => {
    if (referencedCount > 0) {
      throw new Error(`Cannot delete ${symbol}: referenced by ${referencedCount} record(s). Archive it instead.`);
    }
    const symbolUpper = symbol.toUpperCase();
    setInstruments((prev) => prev.filter((i) => i.symbol.toUpperCase() !== symbolUpper));
    await deleteInstrumentFromIDB(symbolUpper);
  }, []);

  const getInstrumentBySymbol = useCallback((symbol: string): Instrument => {
    const symbolUpper = symbol.toUpperCase();
    const found =
      instruments.find((i) => i.symbol.toUpperCase() === symbolUpper) ||
      DEFAULT_INSTRUMENTS.find((i) => i.symbol.toUpperCase() === symbolUpper);
    if (found) return found;

    // Fallback template
    const inferredClass = symbolUpper.includes('XAU') || symbolUpper.includes('XAG') ? 'metal' : 'forex';
    return getDefaultTemplateByAssetClass(inferredClass, symbolUpper);
  }, [instruments]);

  return {
    instruments,
    activeInstruments,
    allInstruments,
    loaded,
    addInstrument,
    updateInstrument,
    archiveInstrument,
    restoreInstrument,
    deleteInstrument,
    getInstrumentBySymbol,
  };
}
