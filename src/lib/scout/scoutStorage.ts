import {
  DEFAULT_SCOUT_DETECTOR_CONFIG,
  type ScoutAlert,
  type ScoutCooldownMap,
  type ScoutDetectorConfig,
} from '../../types/scout';

const SCOUT_CONFIG_KEY = 'odin_scout_config_v1';
const SCOUT_ALERTS_KEY = 'odin_scout_alerts_v1';
const SCOUT_COOLDOWN_KEY = 'odin_scout_cooldowns_v1';
const MAX_STORED_ALERTS = 120;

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
