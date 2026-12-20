import { BacktestRunRecord } from '../db';
import { backtestRunToDbRecord, decodeCloudBacktestRunsBatch, mergeByUpdatedAt } from '../tradeMappers';

interface SyncRunWithTs extends BacktestRunRecord {
  updatedAt?: number;
}

export async function mergeAndSyncBacktestRuns(params: {
  localRuns: BacktestRunRecord[];
  supabaseClient: any;
  isSupabaseConfigured: boolean;
  userId?: string | null;
  saveRunToIdb?: (run: BacktestRunRecord) => Promise<void>;
}): Promise<{ runs: BacktestRunRecord[]; error: string | null }> {
  const { localRuns, supabaseClient, isSupabaseConfigured, userId, saveRunToIdb } = params;

  const sortedLocal = [...localRuns].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (!isSupabaseConfigured || !supabaseClient || !userId) {
    return { runs: sortedLocal, error: null };
  }

  try {
    const { data, error } = await supabaseClient
      .from('backtest_runs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      return {
        runs: sortedLocal,
        error: `Cloud backtest sync read failed: ${error.message || 'Unknown error'}`,
      };
    }

    const rowUpdatedMap = new Map<string, number>();
    if (Array.isArray(data)) {
      for (const r of data) {
        if (r && r.id && r.updated_at) {
          const ts = Date.parse(r.updated_at);
          if (Number.isFinite(ts)) rowUpdatedMap.set(String(r.id), ts);
        }
      }
    }

    const cloudRuns: SyncRunWithTs[] = decodeCloudBacktestRunsBatch(data).map((decoded) => ({
      ...decoded,
      updatedAt: rowUpdatedMap.get(decoded.id) ?? decoded.createdAt,
    }));

    const localTagged: SyncRunWithTs[] = sortedLocal.map((r) => ({
      ...r,
      updatedAt: r.createdAt || 0,
    }));

    const merged = mergeByUpdatedAt(localTagged, cloudRuns)
      .map(({ updatedAt: _u, ...rest }) => rest as BacktestRunRecord)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (saveRunToIdb) {
      const localMap = new Map(sortedLocal.map((r) => [r.id, r]));
      for (const r of merged) {
        const existing = localMap.get(r.id);
        if (!existing || existing.createdAt !== r.createdAt || existing.hash !== r.hash) {
          await saveRunToIdb(r);
        }
      }
    }

    return { runs: merged, error: null };
  } catch (err: any) {
    return {
      runs: sortedLocal,
      error: `Cloud backtest sync failed: ${err?.message || 'Unknown error'}`,
    };
  }
}

export async function upsertBacktestRunToCloud(params: {
  run: BacktestRunRecord;
  supabaseClient: any;
  isSupabaseConfigured: boolean;
  userId?: string | null;
}): Promise<{ error: string | null }> {
  const { run, supabaseClient, isSupabaseConfigured, userId } = params;
  if (!isSupabaseConfigured || !supabaseClient || !userId) {
    return { error: null };
  }
  try {
    const payload = backtestRunToDbRecord(run, userId);
    const { error } = await supabaseClient.from('backtest_runs').upsert(payload, { onConflict: 'id' });
    if (error) {
      return { error: `Failed to sync backtest run to cloud: ${error.message || 'Unknown error'}` };
    }
    return { error: null };
  } catch (err: any) {
    return { error: `Failed to sync backtest run to cloud: ${err?.message || 'Unknown error'}` };
  }
}
