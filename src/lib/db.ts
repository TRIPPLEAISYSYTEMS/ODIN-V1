import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { Trade, TradingAccount, CustomStrategy } from '../types/trade';
import { Instrument } from './instruments/registry';

export interface CandleRecord {
  key: string; // `${symbol}_${interval}_${yearMonth}`
  symbol: string;
  interval: string;
  yearMonth: string;
  candles: Array<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  coveredRanges?: Array<[number, number]>;
  updatedAt: number;
}

export interface UserDataset {
  id: string;
  name: string;
  symbol: string;
  interval: string;
  candleCount: number;
  startTimestamp: number;
  endTimestamp: number;
  candles: Array<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  createdAt: number;
}

export interface BacktestRunRecord {
  id: string;
  hash: string;
  strategyId: string;
  strategyName: string;
  symbols: string[];
  dateRange: { start: string; end: string };
  timeframe: string;
  sizingModel: string;
  sizingValue: number;
  costs: { spreadPips: number; commissionPerLotUSD: number; slippagePips: number };
  metrics: Record<string, any>;
  tradesCount: number;
  trades: any[];
  sameBarAmbiguityCount: number;
  coverageOverride?: {
    overridden: boolean;
    thresholdPercent: number;
    minCoveragePercent: number;
    reason?: string;
    symbolCoverages: Record<string, number>;
    timestamp: number;
  };
  newsFilter?: {
    enabled: boolean;
    fileName?: string;
    eventCount: number;
    blockedEntriesCount: number;
    windowMinutes: number;
    reason: string;
  };
  createdAt: number;
}

export interface AppStateRecord<T = any> {
  key: string;
  value: T;
  updatedAt: number;
}

interface OdinDBSchema extends DBSchema {
  trades: {
    key: string;
    value: Trade;
    indexes: { 'by-account': string; 'by-date': string };
  };
  accounts: {
    key: string;
    value: TradingAccount;
  };
  strategies: {
    key: string;
    value: CustomStrategy;
  };
  blobs: {
    key: string;
    value: { id: string; blob: Blob; mimeType: string; fileName?: string };
  };
  instruments: {
    key: string;
    value: Instrument;
  };
  market_candles: {
    key: string;
    value: CandleRecord;
    indexes: { 'by-symbol': string };
  };
  user_datasets: {
    key: string;
    value: UserDataset;
  };
  backtest_runs: {
    key: string;
    value: BacktestRunRecord;
  };
  chart_layouts: {
    key: string;
    value: any;
  };
  custom_scripts: {
    key: string;
    value: any;
  };
  paper_trading: {
    key: string;
    value: any;
  };
  app_state: {
    key: string;
    value: AppStateRecord;
  };
}

const DB_NAME = 'odin_trading_db_v2';
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<OdinDBSchema>> | null = null;
let dbFactoryRef: unknown = null;

export function getDB(): Promise<IDBPDatabase<OdinDBSchema>> {
  const currentFactory = typeof globalThis !== 'undefined' ? (globalThis as any).indexedDB : undefined;
  if (!dbPromise || dbFactoryRef !== currentFactory) {
    dbFactoryRef = currentFactory;
    dbPromise = openDB<OdinDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const tradeStore = db.createObjectStore('trades', { keyPath: 'id' });
          tradeStore.createIndex('by-account', 'accountId');
          tradeStore.createIndex('by-date', 'date');

          db.createObjectStore('accounts', { keyPath: 'id' });
          db.createObjectStore('strategies', { keyPath: 'id' });
          db.createObjectStore('blobs', { keyPath: 'id' });
        }
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains('instruments')) {
            db.createObjectStore('instruments', { keyPath: 'symbol' });
          }
          if (!db.objectStoreNames.contains('market_candles')) {
            const candleStore = db.createObjectStore('market_candles', { keyPath: 'key' });
            candleStore.createIndex('by-symbol', 'symbol');
          }
          if (!db.objectStoreNames.contains('user_datasets')) {
            db.createObjectStore('user_datasets', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('backtest_runs')) {
            db.createObjectStore('backtest_runs', { keyPath: 'id' });
          }
        }
        if (oldVersion < 3) {
          if (!db.objectStoreNames.contains('chart_layouts')) {
            db.createObjectStore('chart_layouts', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('custom_scripts')) {
            db.createObjectStore('custom_scripts', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('paper_trading')) {
            db.createObjectStore('paper_trading', { keyPath: 'id' });
          }
        }
        if (oldVersion < 4) {
          if (!db.objectStoreNames.contains('app_state')) {
            db.createObjectStore('app_state', { keyPath: 'key' });
          }
        }
      },
    });
  }
  return dbPromise;
}

// Storage operations
export async function getAllTradesFromIDB(): Promise<Trade[]> {
  try {
    const db = await getDB();
    return await db.getAll('trades');
  } catch (err) {
    console.error('Failed to read trades from IndexedDB:', err);
    return [];
  }
}

export async function saveTradeToIDB(trade: Trade): Promise<void> {
  try {
    const db = await getDB();
    await db.put('trades', trade);
  } catch (err) {
    console.error('Failed to save trade to IndexedDB:', err);
    throw new Error('Storage quota exceeded or storage blocked');
  }
}

export async function saveTradesBatchToIDB(trades: Trade[]): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction('trades', 'readwrite');
    for (const trade of trades) {
      await tx.store.put(trade);
    }
    await tx.done;
  } catch (err) {
    console.error('Failed to batch save trades to IndexedDB:', err);
  }
}

export async function deleteTradeFromIDB(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('trades', id);
  } catch (err) {
    console.error('Failed to delete trade from IndexedDB:', err);
  }
}

export async function clearAllTradesFromIDB(): Promise<void> {
  try {
    const db = await getDB();
    await db.clear('trades');
  } catch (err) {
    console.error('Failed to clear trades from IndexedDB:', err);
  }
}

export async function getAllAccountsFromIDB(): Promise<TradingAccount[]> {
  try {
    const db = await getDB();
    return await db.getAll('accounts');
  } catch (err) {
    console.error('Failed to read accounts from IndexedDB:', err);
    return [];
  }
}

export async function saveAccountToIDB(account: TradingAccount): Promise<void> {
  try {
    const db = await getDB();
    await db.put('accounts', account);
  } catch (err) {
    console.error('Failed to save account to IndexedDB:', err);
  }
}

export async function saveAccountsBatchToIDB(accounts: TradingAccount[]): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction('accounts', 'readwrite');
    for (const acc of accounts) {
      await tx.store.put(acc);
    }
    await tx.done;
  } catch (err) {
    console.error('Failed to save accounts to IndexedDB:', err);
  }
}

export async function deleteAccountFromIDB(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('accounts', id);
  } catch (err) {
    console.error('Failed to delete account from IndexedDB:', err);
  }
}

export async function getAllStrategiesFromIDB(): Promise<CustomStrategy[]> {
  try {
    const db = await getDB();
    return await db.getAll('strategies');
  } catch (err) {
    console.error('Failed to read strategies from IndexedDB:', err);
    return [];
  }
}

export async function saveStrategyToIDB(strategy: CustomStrategy): Promise<void> {
  try {
    const db = await getDB();
    await db.put('strategies', strategy);
  } catch (err) {
    console.error('Failed to save strategy to IndexedDB:', err);
  }
}

export async function deleteStrategyFromIDB(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('strategies', id);
  } catch (err) {
    console.error('Failed to delete strategy from IndexedDB:', err);
  }
}

export async function saveBlobToIDB(id: string, blob: Blob, fileName?: string): Promise<string> {
  try {
    const db = await getDB();
    await db.put('blobs', { id, blob, mimeType: blob.type, fileName });
    return id;
  } catch (err) {
    console.error('Failed to save Blob to IndexedDB:', err);
    throw err;
  }
}

export async function getBlobFromIDB(id: string): Promise<{ blob: Blob; mimeType: string; fileName?: string } | null> {
  try {
    const db = await getDB();
    const res = await db.get('blobs', id);
    return res || null;
  } catch (err) {
    console.error('Failed to read Blob from IndexedDB:', err);
    return null;
  }
}

export async function deleteBlobFromIDB(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('blobs', id);
  } catch (err) {
    console.error('Failed to delete Blob from IndexedDB:', err);
  }
}

// Instruments
export async function getAllInstrumentsFromIDB(): Promise<Instrument[]> {
  try {
    const db = await getDB();
    return await db.getAll('instruments');
  } catch (err) {
    console.error('Failed to read instruments from IndexedDB:', err);
    return [];
  }
}

export async function saveInstrumentToIDB(inst: Instrument): Promise<void> {
  try {
    const db = await getDB();
    await db.put('instruments', inst);
  } catch (err) {
    console.error('Failed to save instrument to IndexedDB:', err);
  }
}

export async function saveInstrumentsBatchToIDB(instruments: Instrument[]): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction('instruments', 'readwrite');
    for (const inst of instruments) {
      await tx.store.put(inst);
    }
    await tx.done;
  } catch (err) {
    console.error('Failed to batch save instruments:', err);
  }
}

export async function deleteInstrumentFromIDB(symbol: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('instruments', symbol);
  } catch (err) {
    console.error('Failed to delete instrument:', err);
  }
}

// Market Candles Chunk Store
export async function getCandleRecordFromIDB(key: string): Promise<CandleRecord | null> {
  try {
    const db = await getDB();
    const res = await db.get('market_candles', key);
    return res || null;
  } catch (err) {
    return null;
  }
}

export async function saveCandleRecordToIDB(record: CandleRecord): Promise<void> {
  try {
    const db = await getDB();
    await db.put('market_candles', record);
  } catch (err) {
    console.error('Failed to save candle chunk:', err);
  }
}

// User Imported Datasets
export async function getAllUserDatasetsFromIDB(): Promise<UserDataset[]> {
  try {
    const db = await getDB();
    return await db.getAll('user_datasets');
  } catch (err) {
    return [];
  }
}

export async function saveUserDatasetToIDB(dataset: UserDataset): Promise<void> {
  try {
    const db = await getDB();
    await db.put('user_datasets', dataset);
  } catch (err) {
    console.error('Failed to save user dataset:', err);
  }
}

export async function deleteUserDatasetFromIDB(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('user_datasets', id);
  } catch (err) {
    console.error('Failed to delete dataset:', err);
  }
}

// Backtest Runs
export async function getAllBacktestRunsFromIDB(): Promise<BacktestRunRecord[]> {
  try {
    const db = await getDB();
    return await db.getAll('backtest_runs');
  } catch (err) {
    return [];
  }
}

export async function saveBacktestRunToIDB(run: BacktestRunRecord): Promise<void> {
  try {
    const db = await getDB();
    await db.put('backtest_runs', run);
  } catch (err) {
    console.error('Failed to save backtest run:', err);
  }
}

export async function getAllChartLayoutsFromIDB(): Promise<any[]> {
  try {
    const db = await getDB();
    return await db.getAll('chart_layouts');
  } catch {
    return [];
  }
}

export async function saveChartLayoutToIDB(layout: any): Promise<void> {
  try {
    const db = await getDB();
    await db.put('chart_layouts', layout);
  } catch (err) {
    console.error('Failed to save chart layout:', err);
  }
}

export async function getAllCustomScriptsFromIDB(): Promise<any[]> {
  try {
    const db = await getDB();
    return await db.getAll('custom_scripts');
  } catch {
    return [];
  }
}

export async function saveCustomScriptToIDB(script: any): Promise<void> {
  try {
    const db = await getDB();
    await db.put('custom_scripts', script);
  } catch (err) {
    console.error('Failed to save custom script:', err);
  }
}

export async function getAppStateFromIDB<T = any>(key: string): Promise<AppStateRecord<T> | null> {
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains('app_state')) return null;
    const res = await db.get('app_state', key);
    return (res as AppStateRecord<T>) || null;
  } catch {
    return null;
  }
}

export async function saveAppStateToIDB<T = any>(
  key: string,
  value: T,
  updatedAt: number = Date.now()
): Promise<void> {
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains('app_state')) return;
    await db.put('app_state', { key, value, updatedAt });
  } catch (err) {
    console.error('Failed to save app state to IndexedDB:', err);
  }
}

export async function clearUserScopedDataFromIDB(): Promise<void> {
  try {
    const db = await getDB();
    const stores: Array<
      | 'trades'
      | 'accounts'
      | 'strategies'
      | 'blobs'
      | 'instruments'
      | 'user_datasets'
      | 'backtest_runs'
      | 'chart_layouts'
      | 'custom_scripts'
      | 'paper_trading'
      | 'app_state'
    > = [
      'trades',
      'accounts',
      'strategies',
      'blobs',
      'instruments',
      'user_datasets',
      'backtest_runs',
      'chart_layouts',
      'custom_scripts',
      'paper_trading',
      'app_state',
    ];
    for (const storeName of stores) {
      try {
        await db.clear(storeName);
      } catch {}
    }
  } catch (err) {
    console.error('Failed to wipe user-scoped IndexedDB stores:', err);
  }
}

export async function clearAllLocalDataFromIDB(): Promise<void> {
  try {
    const db = await getDB();
    const stores: Array<
      | 'trades'
      | 'accounts'
      | 'strategies'
      | 'blobs'
      | 'instruments'
      | 'market_candles'
      | 'user_datasets'
      | 'backtest_runs'
      | 'chart_layouts'
      | 'custom_scripts'
      | 'paper_trading'
      | 'app_state'
    > = [
      'trades',
      'accounts',
      'strategies',
      'blobs',
      'instruments',
      'market_candles',
      'user_datasets',
      'backtest_runs',
      'chart_layouts',
      'custom_scripts',
      'paper_trading',
      'app_state',
    ];
    for (const storeName of stores) {
      try {
        await db.clear(storeName);
      } catch {}
    }
  } catch (err) {
    console.error('Failed to wipe IndexedDB stores:', err);
  }
}
