import type {
  MarketKeyRole,
  MarketKeyRoutingMode,
  MarketKeySlot,
  UserSettings,
} from '../../types/trade';

/**
 * Shared 1-minute cadence for dedicated TwelveData dual-key operation:
 * - Scout Scan key fetches HTF/LTF candles for new setups every 60s.
 * - Scout Lab key fetches live quotes for open Scout Lab trades every 60s in parallel.
 */
export const SCOUT_DUAL_KEY_INTERVAL_MS = 60_000;

export const MARKET_KEY_ROLE_HEADER = 'x-market-key-role';
export const MARKET_KEY_SLOT_HEADER = 'x-market-key-slot';
export const MARKET_KEY_STRICT_HEADER = 'x-market-key-strict';
export const MARKET_KEY_SLOT_RESPONSE_HEADER = 'x-odin-market-key-slot';

export interface ResolvedKeySlotDirective {
  role: MarketKeyRole;
  slot: MarketKeySlot | 'AUTO';
  strict: boolean;
}

export interface DirectKeySelection {
  primary: string;
  fallback: string;
  slotUsed: MarketKeySlot | 'NONE';
  allowFailover: boolean;
}

/**
 * Normalizes untrusted role header/input to a strict enum value.
 */
export function normalizeMarketKeyRole(raw: unknown): MarketKeyRole {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'scout_scan' || val === 'scout-scan') return 'scout_scan';
  if (val === 'scout_lab' || val === 'scout-lab') return 'scout_lab';
  return 'auto';
}

/**
 * Normalizes untrusted key slot header/input to a strict enum value.
 */
export function normalizeMarketKeySlot(raw: unknown): MarketKeySlot | 'AUTO' {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'PRIMARY' || val === 'KEY1') return 'PRIMARY';
  if (val === 'BACKUP' || val === 'SECONDARY' || val === 'KEY2') return 'BACKUP';
  return 'AUTO';
}

/**
 * Returns the active TwelveData routing mode (defaults to DEDICATED split routing).
 */
export function getScoutKeyRoutingMode(settings?: UserSettings): MarketKeyRoutingMode {
  return settings?.marketDataConfig?.scoutKeyRouting === 'FAILOVER' ? 'FAILOVER' : 'DEDICATED';
}

/**
 * Returns which TwelveData key slot is assigned to Scout scanning (defaults to PRIMARY / Key 1).
 */
export function getScoutScanKeySlot(settings?: UserSettings): MarketKeySlot {
  return settings?.marketDataConfig?.scoutScanKeySlot === 'BACKUP' ? 'BACKUP' : 'PRIMARY';
}

/**
 * Returns which TwelveData key slot is assigned to Scout Lab trade performance tracking
 * (always the opposite slot from Scout Scan).
 */
export function getScoutLabKeySlot(settings?: UserSettings): MarketKeySlot {
  return getScoutScanKeySlot(settings) === 'PRIMARY' ? 'BACKUP' : 'PRIMARY';
}

/**
 * Returns true when dedicated TwelveData dual-key isolation is active for the current provider.
 */
export function isTwelveDataDedicatedDualKeyActive(settings?: UserSettings): boolean {
  const provider = String(settings?.marketDataConfig?.provider || '').trim().toUpperCase();
  return provider === 'TWELVEDATA' && getScoutKeyRoutingMode(settings) === 'DEDICATED';
}

/**
 * Resolves the requested key slot & strict isolation rule for a market data request role.
 */
export function resolveTwelveDataKeySlotForRole(
  settings: UserSettings | undefined,
  role: MarketKeyRole = 'auto'
): ResolvedKeySlotDirective {
  const cleanRole = normalizeMarketKeyRole(role);
  if (cleanRole === 'auto' || !isTwelveDataDedicatedDualKeyActive(settings)) {
    return { role: cleanRole, slot: 'AUTO', strict: false };
  }
  const slot = cleanRole === 'scout_scan' ? getScoutScanKeySlot(settings) : getScoutLabKeySlot(settings);
  return { role: cleanRole, slot, strict: true };
}

/**
 * Selects the exact TwelveData key for a direct browser or server request.
 * - When `strict` is true and the assigned key exists, it returns ONLY that key (`allowFailover: false`)
 *   so Scout Scan never steals Scout Lab's per-minute quota (and vice versa).
 * - When only one key is configured, it gracefully uses whichever key is available so single-key setups still work.
 * - When `role` is `'auto'` or routing mode is `'FAILOVER'`, behaves identically to classic primary->backup failover.
 */
export function pickTwelveDataKeyForDirective(
  primaryKey: string,
  backupKey: string,
  directive: ResolvedKeySlotDirective
): DirectKeySelection {
  const cleanPrimary = String(primaryKey || '').trim();
  const cleanBackupRaw = String(backupKey || '').trim();
  const cleanBackup = cleanBackupRaw && cleanBackupRaw !== cleanPrimary ? cleanBackupRaw : '';

  if (!cleanPrimary && !cleanBackup) {
    return { primary: '', fallback: '', slotUsed: 'NONE', allowFailover: false };
  }

  if (directive.strict && directive.slot !== 'AUTO') {
    if (directive.slot === 'PRIMARY') {
      if (cleanPrimary) {
        return {
          primary: cleanPrimary,
          fallback: '',
          slotUsed: 'PRIMARY',
          allowFailover: false,
        };
      }
      return {
        primary: cleanBackup,
        fallback: '',
        slotUsed: 'BACKUP',
        allowFailover: false,
      };
    }

    // directive.slot === 'BACKUP'
    if (cleanBackup) {
      return {
        primary: cleanBackup,
        fallback: '',
        slotUsed: 'BACKUP',
        allowFailover: false,
      };
    }
    return {
      primary: cleanPrimary,
      fallback: '',
      slotUsed: 'PRIMARY',
      allowFailover: false,
    };
  }

  // Default / AUTO failover behavior
  if (cleanPrimary) {
    return {
      primary: cleanPrimary,
      fallback: cleanBackup,
      slotUsed: 'PRIMARY',
      allowFailover: Boolean(cleanBackup),
    };
  }

  return {
    primary: cleanBackup,
    fallback: '',
    slotUsed: 'BACKUP',
    allowFailover: false,
  };
}

/**
 * Convenience helper returning a human-readable short label for a key slot (`Key 1` / `Key 2`).
 */
export function formatMarketKeySlotLabel(slot: MarketKeySlot | 'AUTO' | 'NONE' | null | undefined): string {
  if (slot === 'PRIMARY') return 'Key 1';
  if (slot === 'BACKUP') return 'Key 2';
  return 'Auto';
}
