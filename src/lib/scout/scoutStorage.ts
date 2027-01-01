import {
  DEFAULT_SCOUT_DETECTOR_CONFIG,
  type ScoutAlert,
  type ScoutCooldownMap,
  type ScoutDetectorConfig,
  type ScoutLabBatchInfo,
  type ScoutLabBatchSummarySnapshot,
} from '../../types/scout';

const SCOUT_CONFIG_KEY = 'odin_scout_config_v1';
const SCOUT_ALERTS_KEY = 'odin_scout_alerts_v1';
const SCOUT_COOLDOWN_KEY = 'odin_scout_cooldowns_v1';
const SCOUT_LAB_BATCH_KEY = 'odin_scout_lab_batch_v1';
const MAX_STORED_ALERTS = 120;
const MAX_BATCH_LABEL_LEN = 64;

export function loadScoutConfig(fallbackPairs: string[] = []): ScoutDetectorConfig {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_SCOUT_DETECTOR_CONFIG,
      selectedPairs: fallbackPairs.length > 0 ? fallbackPairs.slice(0, 6) : DEFAULT_SCOUT_DETECTOR_CONFIG.selectedPairs,
    };
  }
  try {
    const raw = window.localStorage.getItem(SCOUT_CONFIG_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SCOUT_DETECTOR_CONFIG,
        selectedPairs: fallbackPairs.length > 0 ? fallbackPairs.slice(0, 6) : DEFAULT_SCOUT_DETECTOR_CONFIG.selectedPairs,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SCOUT_DETECTOR_CONFIG,
      ...parsed,
      detectors: {
        ...DEFAULT_SCOUT_DETECTOR_CONFIG.detectors,
        ...(parsed?.detectors || {}),
      },
      selectedPairs:
        Array.isArray(parsed?.selectedPairs) && parsed.selectedPairs.length > 0
          ? parsed.selectedPairs
          : fallbackPairs.length > 0
          ? fallbackPairs.slice(0, 6)
          : DEFAULT_SCOUT_DETECTOR_CONFIG.selectedPairs,
    };
  } catch {
    return DEFAULT_SCOUT_DETECTOR_CONFIG;
  }
}

export function saveScoutConfig(config: ScoutDetectorConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCOUT_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors
  }
}

export function loadScoutAlerts(): ScoutAlert[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SCOUT_ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_STORED_ALERTS) : [];
  } catch {
    return [];
  }
}

export function saveScoutAlerts(alerts: ScoutAlert[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCOUT_ALERTS_KEY, JSON.stringify(alerts.slice(0, MAX_STORED_ALERTS)));
  } catch {
    // Ignore quota errors
  }
}

export function loadScoutCooldowns(): ScoutCooldownMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SCOUT_COOLDOWN_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveScoutCooldowns(cooldowns: ScoutCooldownMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCOUT_COOLDOWN_KEY, JSON.stringify(cooldowns));
  } catch {
    // Ignore quota errors
  }
}

export function createDefaultScoutLabBatch(nowMs: number = Date.now()): ScoutLabBatchInfo {
  return {
    batchNumber: 1,
    startedAt: nowMs,
  };
}

function normalizeBatchLabel(label?: string): string | undefined {
  if (typeof label !== 'string') return undefined;
  const trimmed = label.trim().slice(0, MAX_BATCH_LABEL_LEN);
  return trimmed.length > 0 ? trimmed : undefined;
}

export function loadScoutLabBatch(): ScoutLabBatchInfo {
  const fallback = createDefaultScoutLabBatch();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(SCOUT_LAB_BATCH_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const batchNumber = Number(parsed?.batchNumber);
    const startedAt = Number(parsed?.startedAt);
    if (!Number.isInteger(batchNumber) || batchNumber < 1) return fallback;
    const result: ScoutLabBatchInfo = {
      batchNumber,
      label: normalizeBatchLabel(parsed?.label),
      startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : fallback.startedAt,
    };
    const prev = parsed?.previousBatchSummary;
    if (prev && typeof prev === 'object' && Number.isInteger(Number(prev.batchNumber)) && Number(prev.total) >= 0) {
      result.previousBatchSummary = {
        batchNumber: Number(prev.batchNumber),
        label: normalizeBatchLabel(prev.label),
        total: Number(prev.total) || 0,
        wins: Number(prev.wins) || 0,
        losses: Number(prev.losses) || 0,
        breakevens: Number(prev.breakevens) || 0,
        netR: Number.isFinite(Number(prev.netR)) ? Number(prev.netR) : 0,
        netPnlUSD: Number.isFinite(Number(prev.netPnlUSD)) ? Number(prev.netPnlUSD) : 0,
        endedAt: Number.isFinite(Number(prev.endedAt)) ? Number(prev.endedAt) : fallback.startedAt,
      };
    }
    return result;
  } catch {
    return fallback;
  }
}

export function saveScoutLabBatch(batch: ScoutLabBatchInfo): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SCOUT_LAB_BATCH_KEY, JSON.stringify(batch));
  } catch {
    // Ignore quota errors
  }
}

export function advanceScoutLabBatch(
  current: ScoutLabBatchInfo,
  outgoingSummary?: {
    total: number;
    wins: number;
    losses: number;
    breakevens: number;
    netR: number;
    netPnlUSD: number;
  },
  nextLabel?: string,
  nowMs: number = Date.now()
): ScoutLabBatchInfo {
  const safeBatchNumber = Number.isInteger(current.batchNumber) && current.batchNumber >= 1
    ? current.batchNumber
    : 1;
  let previousBatchSummary: ScoutLabBatchSummarySnapshot | undefined = current.previousBatchSummary;
  if (outgoingSummary && outgoingSummary.total > 0) {
    previousBatchSummary = {
      batchNumber: safeBatchNumber,
      label: normalizeBatchLabel(current.label),
      total: outgoingSummary.total,
      wins: outgoingSummary.wins,
      losses: outgoingSummary.losses,
      breakevens: outgoingSummary.breakevens,
      netR: outgoingSummary.netR,
      netPnlUSD: outgoingSummary.netPnlUSD,
      endedAt: nowMs,
    };
  }
  return {
    batchNumber: safeBatchNumber + 1,
    label: normalizeBatchLabel(nextLabel),
    startedAt: nowMs,
    previousBatchSummary,
  };
}
