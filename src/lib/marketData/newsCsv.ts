export type NewsImpactLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface HistoricalNewsEvent {
  timestamp: number;
  currency: string;
  impact: NewsImpactLevel;
  title?: string;
}

function normalizeImpact(raw: string): NewsImpactLevel {
  const upper = raw.trim().toUpperCase();
  if (upper.startsWith('H') || upper === '3' || upper === 'RED') return 'HIGH';
  if (upper.startsWith('M') || upper === '2' || upper === 'ORANGE') return 'MEDIUM';
  return 'LOW';
}

function parseUtcDateTime(dateStr: string, timeStr?: string): number {
  const cleanDate = dateStr.trim().replace(/\./g, '-').replace(/\//g, '-');
  if (!timeStr || !timeStr.trim()) {
    // Allow full ISO datetime in first column
    const parsedIso = Date.parse(cleanDate);
    return Number.isFinite(parsedIso) ? parsedIso : NaN;
  }
  const cleanTime = timeStr.trim();
  const normalizedTime = /^\d{2}:\d{2}$/.test(cleanTime) ? `${cleanTime}:00` : cleanTime;
  const iso = `${cleanDate}T${normalizedTime.replace(/Z$/i, '')}Z`;
  return Date.parse(iso);
}

/**
 * Parses a user-supplied historical macro news events CSV (columns: date, time, impact, currency, [title]).
 * No built-in calendar is shipped; callers supply their own CSV file.
 */
export function parseNewsEventsCsv(csvText: string): HistoricalNewsEvent[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('Historical news CSV is empty or missing data rows.');
  }

  const first = lines[0].toLowerCase();
  const delimiter = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  const headerCols = lines[0]
    .split(delimiter)
    .map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());

  const hasHeader =
    headerCols.some((h) => h.includes('date') || h.includes('time') || h.includes('currency') || h.includes('impact'));

  let idxDate = headerCols.findIndex((h) => h === 'date' || h === 'datetime' || h === 'timestamp');
  let idxTime = headerCols.findIndex((h) => h === 'time' || h === 'utc_time');
  let idxImpact = headerCols.findIndex((h) => h === 'impact' || h === 'severity');
  let idxCurrency = headerCols.findIndex((h) => h === 'currency' || h === 'ccy');
  let idxTitle = headerCols.findIndex((h) => h === 'title' || h === 'event' || h === 'name');

  if (!hasHeader || idxDate < 0 || idxImpact < 0 || idxCurrency < 0) {
    // Default column order: date, time, impact, currency[, title]
    idxDate = 0;
    idxTime = 1;
    idxImpact = 2;
    idxCurrency = 3;
    idxTitle = 4;
  }

  const rows = hasHeader ? lines.slice(1) : lines;
  const events: HistoricalNewsEvent[] = [];

  for (const rowLine of rows) {
    const cols = rowLine.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    const rawDate = cols[idxDate] ?? '';
    const rawTime = idxTime >= 0 ? cols[idxTime] : undefined;
    const rawImpact = cols[idxImpact] ?? '';
    const rawCurrency = cols[idxCurrency] ?? '';

    if (!rawDate || !rawCurrency) continue;
    const ts = parseUtcDateTime(rawDate, rawTime);
    if (!Number.isFinite(ts)) continue;

    const event: HistoricalNewsEvent = {
      timestamp: ts,
      currency: rawCurrency.toUpperCase(),
      impact: normalizeImpact(rawImpact),
    };
    if (idxTitle >= 0 && cols[idxTitle]) {
      event.title = cols[idxTitle];
    }
    events.push(event);
  }

  if (events.length === 0) {
    throw new Error('No valid historical news rows parsed from CSV. Expected columns: date, time, impact, currency.');
  }

  events.sort((a, b) => a.timestamp - b.timestamp);
  return events;
}
