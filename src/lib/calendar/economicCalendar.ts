import { EconomicNewsEvent, UserSettings } from '../../types/trade';
import { checkNewsBlackout } from '../../data/newsEvents';
import type { NewsBlackoutEvaluator } from '../riskGate';
import { getCalendarHeadersAsync } from '../aiClient';
import { resolveBackendApiUrl } from '../marketData/clientMarketRouter';

export const MANUAL_CALENDAR_STORAGE_KEY = 'odin_manual_calendar_events_v1';

export function getManualCalendarEvents(): EconomicNewsEvent[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(MANUAL_CALENDAR_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date));
  } catch {
    return [];
  }
}

export function saveManualCalendarEvents(events: EconomicNewsEvent[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MANUAL_CALENDAR_STORAGE_KEY, JSON.stringify(events));
  } catch {
    // ignore storage errors
  }
}

export function addManualCalendarEvent(
  event: Omit<EconomicNewsEvent, 'id' | 'source'> & { date: string }
): EconomicNewsEvent {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) {
    throw new Error('Calendar event date must be formatted as YYYY-MM-DD');
  }
  const existing = getManualCalendarEvents();
  const created: EconomicNewsEvent = {
    ...event,
    id: `cal-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source: 'MANUAL',
  };
  saveManualCalendarEvents([created, ...existing]);
  return created;
}

export function removeManualCalendarEvent(id: string): EconomicNewsEvent[] {
  const next = getManualCalendarEvents().filter((e) => e.id !== id);
  saveManualCalendarEvents(next);
  return next;
}

export function clearManualCalendarEvents(): void {
  saveManualCalendarEvents([]);
}

export interface CalendarStatusResponse {
  configured: boolean;
  provider?: string;
  events: EconomicNewsEvent[];
}

export async function fetchProviderCalendar(settings?: UserSettings): Promise<CalendarStatusResponse> {
  try {
    const headers = await getCalendarHeadersAsync(settings);
    const res = await fetch(resolveBackendApiUrl('/api/calendar/events'), { headers });
    if (!res.ok) {
      return { configured: false, events: [] };
    }
    const data = await res.json();
    return {
      configured: Boolean(data.configured),
      provider: data.provider,
      events: Array.isArray(data.events) ? data.events : [],
    };
  } catch {
    return { configured: false, events: [] };
  }
}

export function mergeCalendarEvents(
  providerEvents: EconomicNewsEvent[],
  manualEvents: EconomicNewsEvent[]
): EconomicNewsEvent[] {
  const seen = new Set<string>();
  const combined: EconomicNewsEvent[] = [];
  for (const ev of [...providerEvents, ...manualEvents]) {
    if (!ev?.date || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) continue;
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    combined.push(ev);
  }
  return combined.sort((a, b) => `${a.date}T${a.timeUTC}`.localeCompare(`${b.date}T${b.timeUTC}`));
}

/**
 * Generates a Phase 1 NewsBlackoutEvaluator hook backed by live + manual dated events.
 */
export function createCalendarNewsBlackoutHook(
  getEvents: () => EconomicNewsEvent[]
): NewsBlackoutEvaluator {
  return (trade) => {
    const events = getEvents();
    if (!events || events.length === 0) return null;
    const tradeDate = trade.date;
    const timeUTC = trade.timeUTC;
    const pair = trade.pair;
    if (!tradeDate || !timeUTC || !pair) return null;

    const currencies = pair.split('/').map((s) => s.trim().toUpperCase()).filter(Boolean);
    const result = checkNewsBlackout(timeUTC, currencies, events, tradeDate);
    return result.isBlackout
      ? `News blackout active: ${result.reason || 'High-impact scheduled event'}`
      : null;
  };
}
