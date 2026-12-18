import { UserSettings, EconomicNewsEvent } from '../types/trade';
import { checkNewsBlackout } from '../data/newsEvents';

const TIME_REGEX = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

export function parseHHMMToMinutes(hhmm: string): number | null {
  const cleaned = (hhmm || '').trim();
  if (!TIME_REGEX.test(cleaned)) return null;
  const [h, m] = cleaned.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * Evaluates whether a HH:MM UTC time falls inside [startUTC, endUTC),
 * properly supporting sessions that wrap across midnight (e.g. 22:00 -> 02:00).
 */
export function isTimeInSessionWindow(timeUTC: string, startUTC: string, endUTC: string): boolean {
  const cur = parseHHMMToMinutes(timeUTC);
  const start = parseHHMMToMinutes(startUTC);
  const end = parseHHMMToMinutes(endUTC);
  if (cur === null || start === null || end === null) return false;

  if (start === end) return true;
  if (start < end) {
    return cur >= start && cur < end;
  }
  // Midnight-crossing session (e.g., 22:00 to 02:00)
  return cur >= start || cur < end;
}

/**
 * Classifies a trade entry time (HH:MM UTC) against configured session windows.
 */
export function classifyTradeSession(timeUTC: string, settings: UserSettings): string {
  const primaryName = (settings.sessionName || 'London Kill Zone').trim();
  if (isTimeInSessionWindow(timeUTC, settings.sessionStartUTC || '06:00', settings.sessionEndUTC || '09:00')) {
    return primaryName;
  }
  if (
    settings.enableNYSession &&
    isTimeInSessionWindow(timeUTC, settings.nySessionStartUTC || '12:00', settings.nySessionEndUTC || '15:00')
  ) {
    return 'New York Session';
  }
  return 'Off-Session';
}

/**
 * Derives objective compliance booleans deterministically from trade parameters and calendar state.
 */
export function deriveObjectiveCompliance(params: {
  timeUTC: string;
  date: string;
  pair: string;
  projectedRR: number;
  riskPercentage: number;
  minTargetRR: number;
  settings: UserSettings;
  calendarEvents?: EconomicNewsEvent[];
}): {
  inKillZone: boolean;
  minRRMet: boolean;
  fixedRiskSizing: boolean;
  noNewsBlackout: boolean;
  sessionLabel: string;
  blackoutReason?: string;
} {
  const sessionLabel = classifyTradeSession(params.timeUTC, params.settings);
  const inKillZone = sessionLabel !== 'Off-Session';
  const targetRR = params.minTargetRR || params.settings.tradePlan?.minTargetRR || 2.0;
  const minRRMet = params.projectedRR >= targetRR;
  const minRisk = params.settings.tradePlan?.minRiskPercent ?? 0.5;
  const maxRisk = params.settings.tradePlan?.maxRiskPercent ?? 1.0;
  const fixedRiskSizing = params.riskPercentage >= minRisk && params.riskPercentage <= maxRisk;

  const pairCurrencies = (params.pair || '').split('/').map((c) => c.trim().toUpperCase()).filter(Boolean);
  const blackout = checkNewsBlackout(
    params.timeUTC,
    pairCurrencies,
    params.calendarEvents || [],
    params.date,
    params.settings.tradePlan?.standardNewsBlackoutMin ?? 15,
    params.settings.tradePlan?.majorNewsBlackoutMin ?? 60
  );

  return {
    inKillZone,
    minRRMet,
    fixedRiskSizing,
    noNewsBlackout: !blackout.isBlackout,
    sessionLabel,
    blackoutReason: blackout.reason,
  };
}

/**
 * Formats an instant into YYYY-MM-DD in a target IANA timezone (defaults cleanly to UTC).
 */
function formatDateKeyInZone(instantMs: number, timezone: string = 'UTC'): string {
  try {
    const d = new Date(instantMs);
    if (isNaN(d.getTime())) return '1970-01-01';
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (y && m && day) return `${y}-${m}-${day}`;
  } catch {
    // Fallback to UTC ISO slice on invalid timezone
  }
  return new Date(instantMs).toISOString().split('T')[0];
}

/**
 * Maps a UTC date/time (or timestamp) to its logical trading day key (YYYY-MM-DD),
 * accounting for rolloverHourUTC (e.g. 22:00 UTC starts the next trading day) and timezone.
 */
export function getTradingDayKey(
  dateStr: string,
  timeUTC: string = '00:00',
  rolloverHourUTC: number = 0,
  timezone: string = 'UTC'
): string {
  const cleanDate = (dateStr || '1970-01-01').trim();
  const cleanTime = TIME_REGEX.test((timeUTC || '').trim()) ? timeUTC.trim() : '00:00';
  const paddedTime = cleanTime.length === 4 ? `0${cleanTime}` : cleanTime;
  const parsed = Date.parse(`${cleanDate}T${paddedTime}:00Z`);
  if (isNaN(parsed)) return cleanDate;

  const rollover = ((Number(rolloverHourUTC) || 0) % 24 + 24) % 24;
  if (rollover > 0) {
    // Shift forward so HH >= rolloverHourUTC rolls into the next calendar trading day
    const shiftHours = (24 - rollover) % 24;
    const shifted = parsed + shiftHours * 3_600_000;
    return formatDateKeyInZone(shifted, 'UTC');
  }

  return formatDateKeyInZone(parsed, timezone || 'UTC');
}

export function getTradingDayKeyFromDate(
  dateObj: Date = new Date(),
  rolloverHourUTC: number = 0,
  timezone: string = 'UTC'
): string {
  const iso = dateObj.toISOString();
  return getTradingDayKey(iso.slice(0, 10), iso.slice(11, 16), rolloverHourUTC, timezone);
}

export const NAIROBI_TIMEZONE = 'Africa/Nairobi';

export function getShortTimezoneLabel(
  timezone: string = NAIROBI_TIMEZONE,
  referenceDate: Date = new Date()
): string {
  const tz = (timezone || NAIROBI_TIMEZONE).trim();
  if (tz === 'Africa/Nairobi') return 'EAT';
  if (tz === 'UTC' || tz === 'Etc/UTC') return 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(referenceDate);
    return parts.find((p) => p.type === 'timeZoneName')?.value || tz;
  } catch {
    return tz;
  }
}

/**
 * Formats a Date into HH:MM:SS + zone labels for any configured IANA timezone.
 */
export function formatClockInTimezone(
  dateObj: Date = new Date(),
  timezone: string = NAIROBI_TIMEZONE
): {
  hours: string;
  minutes: string;
  seconds: string;
  timeStr: string;
  fullTimeStr: string;
  timezoneLabel: string;
  shortLabel: string;
} {
  const tz = timezone || NAIROBI_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(dateObj);
    const rawHours = parts.find((p) => p.type === 'hour')?.value || '00';
    const hours = rawHours === '24' ? '00' : rawHours;
    const minutes = parts.find((p) => p.type === 'minute')?.value || '00';
    const seconds = parts.find((p) => p.type === 'second')?.value || '00';
    return {
      hours,
      minutes,
      seconds,
      timeStr: `${hours}:${minutes}`,
      fullTimeStr: `${hours}:${minutes}:${seconds}`,
      timezoneLabel: tz,
      shortLabel: getShortTimezoneLabel(tz, dateObj),
    };
  } catch {
    const hours = String(dateObj.getUTCHours()).padStart(2, '0');
    const minutes = String(dateObj.getUTCMinutes()).padStart(2, '0');
    const seconds = String(dateObj.getUTCSeconds()).padStart(2, '0');
    return {
      hours,
      minutes,
      seconds,
      timeStr: `${hours}:${minutes}`,
      fullTimeStr: `${hours}:${minutes}:${seconds}`,
      timezoneLabel: 'UTC',
      shortLabel: 'UTC',
    };
  }
}

/**
 * Converts a HH:MM UTC time-of-day string to HH:MM in the target IANA timezone.
 */
export function formatUtcHHMMInTimezone(
  hhmmUTC: string,
  timezone: string = NAIROBI_TIMEZONE,
  referenceDate: Date = new Date()
): string {
  const cleaned = (hhmmUTC || '').trim();
  if (!TIME_REGEX.test(cleaned)) return cleaned;
  const [hStr, mStr] = cleaned.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const utcDate = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate(), h, m, 0)
  );
  return formatClockInTimezone(utcDate, timezone).timeStr;
}

/**
 * Formats a UTC session window [startUTC, endUTC] in the target IANA timezone (e.g. "09:00–12:00 EAT").
 */
export function formatSessionWindowInTimezone(
  startUTC: string,
  endUTC: string,
  timezone: string = NAIROBI_TIMEZONE,
  referenceDate: Date = new Date()
): string {
  const tz = timezone || NAIROBI_TIMEZONE;
  const startLocal = formatUtcHHMMInTimezone(startUTC || '06:00', tz, referenceDate);
  const endLocal = formatUtcHHMMInTimezone(endUTC || '09:00', tz, referenceDate);
  const shortLabel = getShortTimezoneLabel(tz, referenceDate);
  return `${startLocal}–${endLocal} ${shortLabel}`;
}
