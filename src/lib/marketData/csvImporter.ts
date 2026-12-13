import { Candle } from './qualityReport';
import { UserDataset, saveUserDatasetToIDB } from '../db';

export interface CsvImportOptions {
  datasetName: string;
  symbol: string;
  interval: string;
  timezoneOffsetHours: number; // e.g. 0 for UTC, +2 for EET (MT5)
}

export function parseCandleCsv(csvText: string, options: CsvImportOptions): UserDataset {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV file is empty or missing data rows.');
  }

  // Header detection
  const firstLine = lines[0].toLowerCase();
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';

  let hasHeader = false;
  if (
    firstLine.includes('date') ||
    firstLine.includes('time') ||
    firstLine.includes('open') ||
    firstLine.includes('close')
  ) {
    hasHeader = true;
  }

  const dataRows = hasHeader ? lines.slice(1) : lines;
  const parsedCandles: Candle[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i].split(delimiter).map((col) => col.trim().replace(/^"/, '').replace(/"$/, ''));
    if (row.length < 5) continue;

    let timestamp = 0;
    let open = 0;
    let high = 0;
    let low = 0;
    let close = 0;
    let volume = 100;

    // Standard MT5 / Dukascopy format: Date, Time, Open, High, Low, Close, Volume
    if (row.length >= 6 && row[0].match(/\d{4}[\.\-\/]\d{2}[\.\-\/]\d{2}/) && row[1].match(/\d{2}:\d{2}/)) {
      const dateStr = row[0].replace(/\./g, '-');
      const timeStr = row[1];
      const isoStr = `${dateStr}T${timeStr}:00Z`;
      timestamp = Date.parse(isoStr);
      
      // Adjust for user selected timezone offset
      if (!isNaN(timestamp)) {
        timestamp -= options.timezoneOffsetHours * 3600000;
      }

      open = parseFloat(row[2]);
      high = parseFloat(row[3]);
      low = parseFloat(row[4]);
      close = parseFloat(row[5]);
      if (row[6]) volume = parseFloat(row[6]) || 100;
    } else {
      // Single Date/Time column or Unix timestamp
      const dateVal = row[0];
      let parsedTs = Number(dateVal);
      if (isNaN(parsedTs) || parsedTs < 100000000) {
        parsedTs = Date.parse(dateVal);
      } else if (parsedTs < 10000000000) {
        parsedTs = parsedTs * 1000; // convert unix sec to ms
      }

      if (isNaN(parsedTs)) continue;
      timestamp = parsedTs - options.timezoneOffsetHours * 3600000;

      open = parseFloat(row[1]);
      high = parseFloat(row[2]);
      low = parseFloat(row[3]);
      close = parseFloat(row[4]);
      if (row[5]) volume = parseFloat(row[5]) || 100;
    }

    if (isNaN(timestamp) || isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close)) {
      continue;
    }

    parsedCandles.push({
      timestamp,
      open,
      high,
      low,
      close,
      volume: isNaN(volume) ? 100 : volume,
    });
  }

  if (parsedCandles.length === 0) {
    throw new Error('Failed to parse valid candles from CSV file. Please check row format.');
  }

  // Sort chronologically and deduplicate
  parsedCandles.sort((a, b) => a.timestamp - b.timestamp);

  const deduplicated: Candle[] = [];
  const seenTimestamps = new Set<number>();

  for (const c of parsedCandles) {
    if (!seenTimestamps.has(c.timestamp)) {
      seenTimestamps.add(c.timestamp);
      deduplicated.push(c);
    }
  }

  const dataset: UserDataset = {
    id: `ds-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    name: options.datasetName || `${options.symbol} ${options.interval}`,
    symbol: options.symbol.toUpperCase(),
    interval: options.interval,
    candleCount: deduplicated.length,
    startTimestamp: deduplicated[0].timestamp,
    endTimestamp: deduplicated[deduplicated.length - 1].timestamp,
    candles: deduplicated,
    createdAt: Date.now(),
  };

  saveUserDatasetToIDB(dataset);
  return dataset;
}
