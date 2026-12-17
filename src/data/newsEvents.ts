import { EconomicNewsEvent } from '../types/trade';
import { isTimeInSessionWindow, parseHHMMToMinutes } from '../lib/tradingDay';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Checks if a given date (YYYY-MM-DD) and time (HH:MM UTC) fall within any dated
 * news blackout window for the specified currencies.
 * Dateless events (missing `date`) are ignored so static placeholders never trigger false blackouts.
 * Standard high impact: 15 min before to 15 min after
 * Major releases (NFP, FOMC, CPI): 60 min before to 60 min after
 */
export function checkNewsBlackout(
  timeUTC: string,
  pairCurrencies: string[],
  newsEvents: EconomicNewsEvent[] = [],
  dateStr?: string,
  standardMinutes: number = 15,
  majorMinutes: number = 60
): { isBlackout: boolean; activeEvents: EconomicNewsEvent[]; reason?: string } {
  const targetMinutes = parseHHMMToMinutes(timeUTC);
  if (targetMinutes === null || newsEvents.length === 0) {
    return { isBlackout: false, activeEvents: [] };
  }

  const normalizedCurrencies = new Set(pairCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const activeEvents: EconomicNewsEvent[] = [];

  for (const event of newsEvents) {
    if (!event.date || !ISO_DATE_REGEX.test(event.date)) continue;
    if (dateStr && event.date !== dateStr) continue;
    if (!normalizedCurrencies.has((event.currency || '').toUpperCase())) continue;

    const eventMinutes = parseHHMMToMinutes(event.timeUTC);
    if (eventMinutes === null) continue;

    const bufferMinutes = event.isMajor ? Math.max(0, majorMinutes) : Math.max(0, standardMinutes);
    const startMinutes = eventMinutes - bufferMinutes;
    const endMinutes = eventMinutes + bufferMinutes;

    if (targetMinutes >= startMinutes && targetMinutes <= endMinutes) {
      activeEvents.push(event);
    }
  }

  if (activeEvents.length > 0) {
    const primary = activeEvents[0];
    const buffer = primary.isMajor ? `${Math.max(0, majorMinutes)}-min` : `${Math.max(0, standardMinutes)}-min`;
    return {
      isBlackout: true,
      activeEvents,
      reason: `${primary.currency} ${primary.title} (${primary.date} ${primary.timeUTC} UTC) — ${buffer} buffer active`,
    };
  }

  return { isBlackout: false, activeEvents: [] };
}

/**
 * Check if current UTC time is inside the configured Trading Kill Zone (supports overnight midnight wrap)
 */
export function isLondonKillZone(
  currentUtcDate: Date = new Date(),
  startUTC: string = '06:00',
  endUTC: string = '09:00',
  sessionName: string = 'London Kill Zone'
): {
  isActive: boolean;
  minutesUntilOpen: number;
  minutesUntilClose: number;
  label: string;
} {
  const utcHours = currentUtcDate.getUTCHours();
  const utcMins = currentUtcDate.getUTCMinutes();
  const currentTotal = utcHours * 60 + utcMins;
  const hhmm = `${String(utcHours).padStart(2, '0')}:${String(utcMins).padStart(2, '0')}`;

  const [openH, openM] = (startUTC || '06:00').split(':').map(Number);
  const [closeH, closeM] = (endUTC || '09:00').split(':').map(Number);

  const openTotal = (isNaN(openH) ? 6 : openH) * 60 + (isNaN(openM) ? 0 : openM);
  const closeTotal = (isNaN(closeH) ? 9 : closeH) * 60 + (isNaN(closeM) ? 0 : closeM);

  const isActive = isTimeInSessionWindow(hhmm, startUTC || '06:00', endUTC || '09:00');

  let minutesUntilOpen = 0;
  let minutesUntilClose = 0;

  if (isActive) {
    if (openTotal <= closeTotal) {
      minutesUntilClose = closeTotal - currentTotal;
    } else {
      minutesUntilClose = currentTotal >= openTotal
        ? 24 * 60 - currentTotal + closeTotal
        : closeTotal - currentTotal;
    }
  } else {
    minutesUntilOpen = currentTotal < openTotal
      ? openTotal - currentTotal
      : 24 * 60 - currentTotal + openTotal;
  }

  return {
    isActive,
    minutesUntilOpen,
    minutesUntilClose,
    label: isActive
      ? `${sessionName} ACTIVE (Closes in ${Math.floor(minutesUntilClose / 60)}h ${minutesUntilClose % 60}m)`
      : `${sessionName} INACTIVE (Opens in ${Math.floor(minutesUntilOpen / 60)}h ${minutesUntilOpen % 60}m)`,
  };
}
