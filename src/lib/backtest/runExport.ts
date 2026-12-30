import { BacktestTrade } from './engine';
import { formatMicrosIso } from '../time/microseconds';

function escapeCsvCell(value: string | number | boolean | undefined | null): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBacktestTradesToCsv(trades: BacktestTrade[]): string {
  const headers = [
    'id',
    'positionId',
    'symbol',
    'direction',
    'entryTimeUTC',
    'exitTimeUTC',
    'entryPrice',
    'exitPrice',
    'initialStopPrice',
    'stopLossPrice',
    'takeProfitPrice',
    'lots',
    'riskUSD',
    'grossPnlUSD',
    'costsUSD',
    'netPnlUSD',
    'realizedR',
    'maeR',
    'mfeR',
    'barsHeld',
    'exitReason',
    'sameBarAmbiguity',
    'ruleTriggers',
  ];

  const rows = trades.map((t) =>
    [
      t.id,
      t.positionId || t.id,
      t.symbol,
      t.direction,
      formatMicrosIso(t.entryTime),
      formatMicrosIso(t.exitTime),
      t.entryPrice,
      t.exitPrice,
      t.initialStopPrice ?? t.stopLossPrice,
      t.stopLossPrice,
      t.takeProfitPrice,
      t.lots,
      t.riskUSD,
      t.grossPnlUSD,
      t.costsUSD,
      t.netPnlUSD,
      t.realizedR,
      t.maeR,
      t.mfeR,
      t.barsHeld,
      t.exitReason,
      t.sameBarAmbiguity,
      Array.isArray(t.ruleTriggers) ? t.ruleTriggers.join('; ') : '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function exportBacktestRunToJson(payload: unknown): string {
  return JSON.stringify(payload, null, 2);
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
