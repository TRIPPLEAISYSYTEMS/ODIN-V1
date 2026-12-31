import type {
  BrokerOrderRecord,
  CostAssumptionProfile,
  CostAssumptionTier,
  CurrencyConversionRecord,
  ExecutionFill,
  JournalAuditEntry,
  LegacyClassification,
  QuoteEvent,
  RawBrokerEvent,
  RecordedExecutionCosts,
  ReconciledPnLBreakdown,
  ResultClassification,
  SimulationOrderInput,
  SimulationResult,
} from '../types/execution';
import type { Trade } from '../types/trade';
import { formatTimestampMicros, normalizeIsoMicros, nowMicrosIso } from './timestamps';

export const EMPTY_UNKNOWN_COSTS: RecordedExecutionCosts = {
  commission: { status: 'UNKNOWN', source: 'UNKNOWN' },
  otherFees: { status: 'UNKNOWN', source: 'UNKNOWN' },
  spread: { status: 'UNKNOWN', includedInFillPrice: false, source: 'UNKNOWN' },
  slippage: { status: 'UNKNOWN', includedInFillPrice: false, source: 'UNKNOWN' },
  financingSwap: { status: 'UNKNOWN', source: 'UNKNOWN' },
};

/**
 * Half-away-from-zero decimal rounding with `-0` normalized to `0`.
 */
export function roundCurrency(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** Math.max(0, Math.min(8, Math.trunc(decimals)));
  const scaled = value * factor;
  const rounded = scaled >= 0 ? Math.floor(scaled + 0.5 + 1e-12) : Math.ceil(scaled - 0.5 - 1e-12);
  const result = rounded / factor;
  return Object.is(result, -0) ? 0 : result;
}

export interface ParsedUtcTimestamp {
  isoMicros: string;
  epochMs: number;
  epochMicros: bigint;
}

/**
 * Strict ISO-8601 UTC / offset timestamp parser preserving millisecond and
 * microsecond precision. Rejects ambiguous non-ISO or invalid dates cleanly.
 */
export function parseUtcIsoStrict(raw?: string | null): ParsedUtcTimestamp | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Enforce explicit ISO-8601 date + time + timezone (`Z` or `±HH:MM` / `±HHMM`)
  const m = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/i
  );
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour > 23 || min > 59 || sec > 59
  ) {
    return null;
  }

  // Validate calendar day (rejects e.g. 2026-02-30)
  const checkDate = new Date(Date.UTC(year, month - 1, day, hour, min, sec));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  const isoMicros = normalizeIsoMicros(trimmed, '');
  if (!isoMicros) return null;

  const secPart = isoMicros.slice(0, 19) + 'Z';
  const secMs = Date.parse(secPart);
  if (!Number.isFinite(secMs)) return null;

  const microFrac = isoMicros.slice(20, 26);
  const microBig = BigInt(microFrac);
  const epochMicros = BigInt(Math.trunc(secMs / 1000)) * 1_000_000n + microBig;
  const epochMs = secMs + Math.floor(Number(microFrac) / 1000);

  return { isoMicros, epochMs, epochMicros };
}

export function normalizeExecutionTimestamp(raw?: string | null): string | undefined {
  const parsed = parseUtcIsoStrict(raw);
  return parsed ? parsed.isoMicros : undefined;
}

export function inferPipSize(instrument: string): number {
  const s = (instrument || '').toUpperCase();
  if (s.includes('JPY')) return 0.01;
  if (s.includes('XAU')) return 0.1;
  if (s.includes('XAG')) return 0.01;
  if (s.includes('US30') || s.includes('NAS') || s.includes('SPX') || s.includes('BTC')) return 1;
  if (s.includes('ETH') || s.includes('SOL')) return 0.1;
  return 0.0001;
}

export function inferContractMultiplier(instrument: string): number {
  const s = (instrument || '').toUpperCase();
  if (s.includes('XAU')) return 100;
  if (s.includes('XAG')) return 5_000;
  if (s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) return 1;
  if (s.includes('/')) return 100_000; // Standard FX lot
  return 1;
}

export function inferQuoteCurrency(instrument: string): string {
  const s = (instrument || '').toUpperCase().trim();
  const slashIdx = s.indexOf('/');
  if (slashIdx !== -1 && slashIdx < s.length - 1) {
    return s.slice(slashIdx + 1).trim();
  }
  return 'USD';
}

/**
 * Default configurable Low / Base / High estimated cost profiles.
 * Explicitly labeled ESTIMATED — never recorded as actual broker charges.
 */
export function getDefaultCostProfiles(): CostAssumptionProfile[] {
  return [
    {
      id: 'profile-fx-major-default',
      label: 'FX Major Default (Estimated)',
      broker: '*',
      instrument: '*',
      currency: 'USD',
      commissionPerUnit: { low: 4.0, base: 7.0, high: 10.0 }, // round-turn per lot
      spreadPips: { low: 0.2, base: 0.8, high: 1.8 },
      slippagePips: { low: 0.0, base: 0.3, high: 1.2 },
      swapPerNightPerUnit: { low: 0.0, base: 3.5, high: 9.0 },
    },
    {
      id: 'profile-gold-default',
      label: 'XAU/USD Default (Estimated)',
      broker: '*',
      instrument: 'XAU/USD',
      currency: 'USD',
      commissionPerUnit: { low: 4.0, base: 7.0, high: 12.0 },
      spreadPips: { low: 1.0, base: 2.5, high: 5.0 },
      slippagePips: { low: 0.5, base: 1.5, high: 4.0 },
      swapPerNightPerUnit: { low: 0.0, base: 8.0, high: 20.0 },
      pipSize: 0.1,
    },
    {
      id: 'profile-jpy-default',
      label: 'USD/JPY Default (Estimated)',
      broker: '*',
      instrument: 'USD/JPY',
      currency: 'USD',
      commissionPerUnit: { low: 4.0, base: 7.0, high: 10.0 },
      spreadPips: { low: 0.2, base: 0.9, high: 2.0 },
      slippagePips: { low: 0.0, base: 0.4, high: 1.5 },
      swapPerNightPerUnit: { low: 0.0, base: 4.0, high: 10.0 },
      pipSize: 0.01,
    },
  ];
}

export function resolveCostProfile(
  profiles: CostAssumptionProfile[],
  broker: string | undefined,
  instrument: string
): CostAssumptionProfile | undefined {
  const b = (broker || '').trim().toUpperCase();
  const inst = (instrument || '').trim().toUpperCase();
  if (!profiles.length) return undefined;

  return (
    profiles.find((p) => p.broker.toUpperCase() === b && p.instrument.toUpperCase() === inst) ||
    profiles.find((p) => p.broker.toUpperCase() === b && p.instrument === '*') ||
    profiles.find((p) => p.broker === '*' && p.instrument.toUpperCase() === inst) ||
    profiles.find((p) => p.broker === '*' && p.instrument === '*')
  );
}

/**
 * Append-only, idempotent deduplication for raw broker events.
 * Existing events are NEVER mutated or replaced.
 */
export function dedupeRawBrokerEvents(
  existing: RawBrokerEvent[],
  incoming: RawBrokerEvent[]
): { events: RawBrokerEvent[]; addedCount: number; duplicateCount: number } {
  const seenKeys = new Set<string>();
  const out: RawBrokerEvent[] = [];

  for (const ev of existing) {
    const key = ev.dedupeKey || (ev.brokerExecutionId ? `exec:${ev.brokerExecutionId}` : `id:${ev.eventId}`);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      out.push(ev);
    }
  }

  let addedCount = 0;
  let duplicateCount = 0;
  for (const ev of incoming) {
    const key = ev.dedupeKey || (ev.brokerExecutionId ? `exec:${ev.brokerExecutionId}` : `id:${ev.eventId}`);
    if (seenKeys.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(key);
    out.push({
      ...ev,
      dedupeKey: key,
      ingestedAt: normalizeExecutionTimestamp(ev.ingestedAt) || nowMicrosIso(),
      ...(ev.eventTimestamp ? { eventTimestamp: normalizeExecutionTimestamp(ev.eventTimestamp) || ev.eventTimestamp } : {}),
    });
    addedCount += 1;
  }

  return { events: out, addedCount, duplicateCount };
}

/**
 * Append-only audit log helper for corrections (never overwrites prior entries).
 */
export function appendAuditEntry(
  existing: JournalAuditEntry[] | undefined,
  entry: Omit<JournalAuditEntry, 'auditId' | 'createdAt'> & { auditId?: string; createdAt?: string }
): JournalAuditEntry[] {
  const nextEntry: JournalAuditEntry = {
    auditId: entry.auditId || `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    tradeId: entry.tradeId,
    action: entry.action,
    ...(entry.field !== undefined ? { field: entry.field } : {}),
    ...(entry.previousValue !== undefined ? { previousValue: entry.previousValue } : {}),
    ...(entry.newValue !== undefined ? { newValue: entry.newValue } : {}),
    reason: entry.reason,
    actor: entry.actor,
    createdAt: normalizeExecutionTimestamp(entry.createdAt) || nowMicrosIso(),
  };
  return [...(existing || []), nextEntry];
}

function getEntryFillPrice(side: 'BUY' | 'SELL', quote: QuoteEvent): number {
  return side === 'BUY' ? quote.ask : quote.bid;
}

function getExitFillPrice(side: 'BUY' | 'SELL', quote: QuoteEvent): number {
  return side === 'BUY' ? quote.bid : quote.ask;
}

function didEntryTrigger(
  orderType: SimulationOrderInput['orderType'],
  side: 'BUY' | 'SELL',
  requestedEntry: number,
  quote: QuoteEvent
): boolean {
  const price = getEntryFillPrice(side, quote);
  if (orderType === 'MARKET') return true;
  if (orderType === 'LIMIT') {
    return side === 'BUY' ? price <= requestedEntry : price >= requestedEntry;
  }
  if (orderType === 'STOP' || orderType === 'STOP_LIMIT') {
    return side === 'BUY' ? price >= requestedEntry : price <= requestedEntry;
  }
  return false;
}

function didStopTrigger(side: 'BUY' | 'SELL', stopLoss: number, quote: QuoteEvent): boolean {
  const exitPrice = getExitFillPrice(side, quote);
  return side === 'BUY' ? exitPrice <= stopLoss : exitPrice >= stopLoss;
}

function didTargetTrigger(side: 'BUY' | 'SELL', takeProfit: number, quote: QuoteEvent): boolean {
  const exitPrice = getExitFillPrice(side, quote);
  return side === 'BUY' ? exitPrice >= takeProfit : exitPrice <= takeProfit;
}

function sumQuantities(fills: ExecutionFill[]): number {
  return roundCurrency(
    fills.reduce((acc, f) => acc + (Number.isFinite(f.quantity) ? f.quantity : 0), 0),
    8
  );
}

function weightedAveragePrice(fills: ExecutionFill[]): number | null {
  const totalQty = fills.reduce((acc, f) => acc + (Number.isFinite(f.quantity) && f.quantity > 0 ? f.quantity : 0), 0);
  if (totalQty <= 0) return null;
  const weighted = fills.reduce((acc, f) => acc + f.price * f.quantity, 0);
  return weighted / totalQty;
}

/**
 * Evaluates order entry & exit lifecycle strictly respecting:
 * 1. External price touches do NOT prove a broker fill (remains UNVERIFIED/UNFILLED unless brokerConfirmedFills exist OR simulateFillsFromQuotes is explicitly true).
 * 2. Stops/targets NEVER activate before a confirmed entry fill.
 * 3. Quote sides: BUY entry=ask, exit=bid; SELL entry=bid, exit=ask.
 * 4. Partial fills apply stops/targets ONLY to filled quantity.
 * 5. Simultaneous stop + target hit within the same timestamp resolution yields AMBIGUOUS.
 */
export function evaluateOrderAndExitSimulation(input: SimulationOrderInput): SimulationResult {
  const warnings: string[] = [];
  const effectiveQty =
    typeof input.uniformReplayQuantity === 'number' && input.uniformReplayQuantity > 0
      ? input.uniformReplayQuantity
      : input.requestedQuantity;
  const usingUniformReplay =
    typeof input.uniformReplayQuantity === 'number' && input.uniformReplayQuantity > 0;

  const cancelledParsed = parseUtcIsoStrict(input.orderCancelledAt);
  const expiredParsed = parseUtcIsoStrict(input.orderExpiredAt);

  // Deduplicate any supplied broker-confirmed fills by brokerExecutionId/id
  const confirmedInput = input.brokerConfirmedFills || [];
  const seenFillKeys = new Set<string>();
  const confirmedFills: ExecutionFill[] = [];
  for (const fill of confirmedInput) {
    const key = fill.brokerExecutionId ? `exec:${fill.brokerExecutionId}` : `id:${fill.id}`;
    if (seenFillKeys.has(key)) {
      warnings.push(`Duplicate execution fill ignored: ${key}`);
      continue;
    }
    seenFillKeys.add(key);
    confirmedFills.push(fill);
  }

  const confirmedEntryFills = confirmedFills
    .filter((f) => f.role === 'ENTRY' && f.provenance === 'BROKER_CONFIRMED')
    .sort((a, b) => {
      const pa = parseUtcIsoStrict(a.executedAt)?.epochMicros ?? 0n;
      const pb = parseUtcIsoStrict(b.executedAt)?.epochMicros ?? 0n;
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });

  const confirmedExitFills = confirmedFills
    .filter((f) => f.role === 'EXIT' && f.provenance === 'BROKER_CONFIRMED')
    .sort((a, b) => {
      const pa = parseUtcIsoStrict(a.executedAt)?.epochMicros ?? 0n;
      const pb = parseUtcIsoStrict(b.executedAt)?.epochMicros ?? 0n;
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });

  // Sort quotes chronologically preserving microsecond precision
  const sortedQuotes = (input.quotes || [])
    .map((q) => ({ q, parsed: parseUtcIsoStrict(q.timestamp) }))
    .filter((x): x is { q: QuoteEvent; parsed: ParsedUtcTimestamp } => x.parsed !== null && Number.isFinite(x.q.bid) && Number.isFinite(x.q.ask))
    .sort((a, b) => (a.parsed.epochMicros < b.parsed.epochMicros ? -1 : a.parsed.epochMicros > b.parsed.epochMicros ? 1 : 0));

  // Case A: Actual broker execution records exist
  if (confirmedEntryFills.length > 0 && !usingUniformReplay) {
    const entryQty = sumQuantities(confirmedEntryFills);
    const isCancelledOrExpired = Boolean(cancelledParsed || expiredParsed);
    const pendingRemainingQty = isCancelledOrExpired
      ? 0
      : Math.max(0, roundCurrency(input.requestedQuantity - entryQty, 8));

    // Only keep exit fills occurring at or after the earliest confirmed entry fill
    const firstEntryMicros = parseUtcIsoStrict(confirmedEntryFills[0].executedAt)?.epochMicros ?? 0n;
    const validExitFills = confirmedExitFills.filter((f) => {
      const exitMicros = parseUtcIsoStrict(f.executedAt)?.epochMicros;
      if (exitMicros === undefined) return false;
      if (exitMicros < firstEntryMicros) {
        warnings.push(`Ignored exit fill ${f.id} recorded before earliest entry fill.`);
        return false;
      }
      return true;
    });
    const validExitQty = Math.min(entryQty, sumQuantities(validExitFills));

    let state: SimulationResult['state'] = 'OPEN';
    let exitReason: SimulationResult['exitReason'] = 'STILL_OPEN';
    if (validExitQty >= entryQty && entryQty > 0) {
      state = 'CLOSED';
    } else if (entryQty < input.requestedQuantity && pendingRemainingQty > 0) {
      state = 'PARTIALLY_FILLED';
    } else if (validExitQty > 0 && validExitQty < entryQty) {
      state = 'PARTIALLY_FILLED';
    }

    if (cancelledParsed && entryQty === 0) {
      state = 'CANCELLED';
      exitReason = 'CANCELLED';
    } else if (expiredParsed && entryQty === 0) {
      state = 'EXPIRED';
      exitReason = 'EXPIRED';
    }

    return {
      state,
      resultKind: 'BROKER_CONFIRMED',
      provenance: 'BROKER_CONFIRMED',
      filledEntryQuantity: entryQty,
      filledExitQuantity: validExitQty,
      pendingRemainingQty,
      entryFills: confirmedEntryFills,
      exitFills: validExitFills,
      exitReason,
      isSimulated: false,
      isBrokerConfirmed: true,
      warnings,
    };
  }

  // Case B: NO confirmed broker fill AND NOT explicitly simulating fills from quotes
  // A price touching a limit order in an external data feed is NOT proof of a broker fill.
  if (!input.simulateFillsFromQuotes) {
    let touchedLimit = false;
    for (const { q, parsed } of sortedQuotes) {
      if (cancelledParsed && parsed.epochMicros > cancelledParsed.epochMicros) break;
      if (expiredParsed && parsed.epochMicros > expiredParsed.epochMicros) break;
      if (didEntryTrigger(input.orderType, input.side, input.requestedEntry, q)) {
        touchedLimit = true;
        break;
      }
    }

    if (cancelledParsed) {
      return {
        state: 'CANCELLED',
        resultKind: 'SIGNAL_PLANNED',
        provenance: 'UNVERIFIED',
        filledEntryQuantity: 0,
        filledExitQuantity: 0,
        pendingRemainingQty: 0,
        entryFills: [],
        exitFills: [],
        exitReason: 'CANCELLED',
        isSimulated: false,
        isBrokerConfirmed: false,
        warnings: touchedLimit
          ? ['Quote touched requested entry before cancellation, but no broker execution confirmed a fill.']
          : warnings,
      };
    }

    if (expiredParsed) {
      return {
        state: 'EXPIRED',
        resultKind: 'SIGNAL_PLANNED',
        provenance: 'UNVERIFIED',
        filledEntryQuantity: 0,
        filledExitQuantity: 0,
        pendingRemainingQty: 0,
        entryFills: [],
        exitFills: [],
        exitReason: 'EXPIRED',
        isSimulated: false,
        isBrokerConfirmed: false,
        warnings: touchedLimit
          ? ['Quote touched requested entry before expiry, but no broker execution confirmed a fill.']
          : warnings,
      };
    }

    return {
      state: touchedLimit ? 'UNVERIFIED' : 'UNFILLED',
      resultKind: 'SIGNAL_PLANNED',
      provenance: 'UNVERIFIED',
      filledEntryQuantity: 0,
      filledExitQuantity: 0,
      pendingRemainingQty: input.requestedQuantity,
      entryFills: [],
      exitFills: [],
      exitReason: 'NO_FILL',
      isSimulated: false,
      isBrokerConfirmed: false,
      warnings: touchedLimit
        ? ['External price feed touched requested entry price, but NO broker execution record confirms a fill. Status remains UNVERIFIED.']
        : ['No broker execution record confirms a fill. Stops and targets remain inactive.'],
    };
  }

  // Case C: Explicit historical quote replay / simulation mode
  const submittedParsed = parseUtcIsoStrict(input.orderSubmittedAt || input.signalCreatedAt);
  const simProvenance = usingUniformReplay ? 'SIMULATED' : 'QUOTE_REPLAY';
  const entryFills: ExecutionFill[] = [];
  const exitFills: ExecutionFill[] = [];

  if (usingUniformReplay) {
    warnings.push(`Hypothetical uniform replay quantity (${effectiveQty} ${input.quantityUnit}) used — marked SIMULATED.`);
  }

  let entryTimestampMicros: bigint | null = null;
  const exitSide: 'BUY' | 'SELL' = input.side === 'BUY' ? 'SELL' : 'BUY';

  for (const { q, parsed } of sortedQuotes) {
    if (submittedParsed && parsed.epochMicros < submittedParsed.epochMicros) continue;

    // 1. Entry phase — DO NOT evaluate stop/target before entry fills!
    if (entryTimestampMicros === null) {
      if (cancelledParsed && parsed.epochMicros >= cancelledParsed.epochMicros) {
        return {
          state: 'CANCELLED',
          resultKind: 'QUOTE_REPLAY',
          provenance: simProvenance,
          filledEntryQuantity: 0,
          filledExitQuantity: 0,
          pendingRemainingQty: 0,
          entryFills: [],
          exitFills: [],
          exitReason: 'CANCELLED',
          isSimulated: true,
          isBrokerConfirmed: false,
          warnings,
          ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
        };
      }
      if (expiredParsed && parsed.epochMicros >= expiredParsed.epochMicros) {
        return {
          state: 'EXPIRED',
          resultKind: 'QUOTE_REPLAY',
          provenance: simProvenance,
          filledEntryQuantity: 0,
          filledExitQuantity: 0,
          pendingRemainingQty: 0,
          entryFills: [],
          exitFills: [],
          exitReason: 'EXPIRED',
          isSimulated: true,
          isBrokerConfirmed: false,
          warnings,
          ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
        };
      }

      if (didEntryTrigger(input.orderType, input.side, input.requestedEntry, q)) {
        const fillPrice = getEntryFillPrice(input.side, q);
        entryTimestampMicros = parsed.epochMicros;
        entryFills.push({
          id: `sim-entry-${input.orderId}`,
          orderId: input.orderId,
          tradeId: input.tradeId,
          role: 'ENTRY',
          side: input.side,
          price: fillPrice,
          quantity: effectiveQty,
          unit: input.quantityUnit,
          executedAt: parsed.isoMicros,
          quoteBid: q.bid,
          quoteAsk: q.ask,
          referenceQuote: {
            price: fillPrice,
            side: input.side === 'BUY' ? 'ASK' : 'BID',
            timestamp: parsed.isoMicros,
            source: q.source || 'QUOTE_REPLAY',
          },
          provenance: simProvenance,
        });
      }
      // Continue to next quote so same-bar entry + exit aren't confused unless separate quote exists
      continue;
    }

    // 2. Active exit phase (ONLY after entry fill!)
    const hitStop = typeof input.stopLoss === 'number' && didStopTrigger(input.side, input.stopLoss, q);
    const hitTarget = typeof input.takeProfit === 'number' && didTargetTrigger(input.side, input.takeProfit, q);

    if (hitStop && hitTarget) {
      warnings.push(
        `Both stop (${input.stopLoss}) and target (${input.takeProfit}) were hit within the same timestamp (${parsed.isoMicros}${input.timestampResolution ? ` · resolution ${input.timestampResolution}` : ''}); outcome labeled AMBIGUOUS.`
      );
      return {
        state: 'AMBIGUOUS',
        resultKind: 'QUOTE_REPLAY',
        provenance: simProvenance,
        filledEntryQuantity: effectiveQty,
        filledExitQuantity: 0,
        pendingRemainingQty: 0,
        entryFills,
        exitFills: [],
        exitReason: 'AMBIGUOUS',
        isSimulated: true,
        isBrokerConfirmed: false,
        warnings,
        ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
      };
    }

    if (hitStop || hitTarget) {
      const exitPrice = getExitFillPrice(input.side, q);
      exitFills.push({
        id: `sim-exit-${input.orderId}`,
        orderId: input.orderId,
        tradeId: input.tradeId,
        role: 'EXIT',
        side: exitSide,
        price: exitPrice,
        quantity: effectiveQty,
        unit: input.quantityUnit,
        executedAt: parsed.isoMicros,
        quoteBid: q.bid,
        quoteAsk: q.ask,
        referenceQuote: {
          price: exitPrice,
          side: input.side === 'BUY' ? 'BID' : 'ASK',
          timestamp: parsed.isoMicros,
          source: q.source || 'QUOTE_REPLAY',
        },
        provenance: simProvenance,
      });

      return {
        state: 'CLOSED',
        resultKind: 'QUOTE_REPLAY',
        provenance: simProvenance,
        filledEntryQuantity: effectiveQty,
        filledExitQuantity: effectiveQty,
        pendingRemainingQty: 0,
        entryFills,
        exitFills,
        exitReason: hitStop ? 'SL_HIT' : 'TP_HIT',
        isSimulated: true,
        isBrokerConfirmed: false,
        warnings,
        ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
      };
    }
  }

  if (entryTimestampMicros === null) {
    return {
      state: 'UNFILLED',
      resultKind: 'QUOTE_REPLAY',
      provenance: simProvenance,
      filledEntryQuantity: 0,
      filledExitQuantity: 0,
      pendingRemainingQty: effectiveQty,
      entryFills: [],
      exitFills: [],
      exitReason: 'NO_FILL',
      isSimulated: true,
      isBrokerConfirmed: false,
      warnings,
      ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
    };
  }

  return {
    state: 'OPEN',
    resultKind: 'QUOTE_REPLAY',
    provenance: simProvenance,
    filledEntryQuantity: effectiveQty,
    filledExitQuantity: 0,
    pendingRemainingQty: 0,
    entryFills,
    exitFills: [],
    exitReason: 'STILL_OPEN',
    isSimulated: true,
    isBrokerConfirmed: false,
    warnings,
    ...(usingUniformReplay ? { uniformReplayQuantityUsed: effectiveQty } : {}),
  };
}

/**
 * Classifies an older/legacy journal row WITHOUT modifying it and WITHOUT
 * inferring missing fills, sizes, costs, or close times from Entry, UpdatedAt,
 * Status, RealizedR, or PnL_USD.
 */
export function classifyLegacyTradeRecord(trade: Trade): LegacyClassification {
  const missingFields: string[] = [];
  const warnings: string[] = [];

  const isScoutTest = trade.source === 'SCOUT_TEST';
  const isScoutActual = trade.source === 'SCOUT_ACTUAL';
  const originLabel = trade.execution?.originLabel
    ? trade.execution.originLabel
    : isScoutTest
      ? 'Test Demo · Scout Auto-Log'
      : isScoutActual
        ? 'Scout Auto-Log'
        : trade.isBacktest
          ? 'Backtest'
          : trade.source === 'AI_HYPOTHETICAL'
            ? 'AI Hypothetical'
            : 'Manual Journal';

  const recordUpdatedAt = trade.updatedAtMicros
    ? normalizeExecutionTimestamp(trade.updatedAtMicros) || trade.updatedAtMicros
    : Number.isFinite(trade.updatedAt)
      ? formatTimestampMicros(trade.updatedAt)
      : undefined;

  const signalCreatedAt = trade.execution?.timestamps?.signalCreatedAt
    ? trade.execution.timestamps.signalCreatedAt
    : trade.createdAtMicros
      ? normalizeExecutionTimestamp(trade.createdAtMicros) || trade.createdAtMicros
      : Number.isFinite(trade.createdAt)
        ? formatTimestampMicros(trade.createdAt)
        : undefined;

  const exec = trade.execution;
  if (!exec) {
    missingFields.push(
      'brokerOrderId',
      'entryFills',
      'exitFills',
      'filledQuantity',
      'commission',
      'spreadOrQuote',
      'slippage',
      'financingSwap',
      'executionTimestamps'
    );
    warnings.push(
      'Legacy journal row lacks broker execution, fill, size, and cost records. Values are shown as UNKNOWN and never inferred from planned Entry, UpdatedAt, Status, RealizedR, or PnL_USD.'
    );
    return {
      isLegacy: true,
      provenance: 'LEGACY_IMPORT',
      orderState: 'UNVERIFIED',
      originLabel,
      missingFields,
      recordUpdatedAt,
      signalCreatedAt,
      plannedStatus: trade.status,
      plannedPnLUSD: typeof trade.pnlUSD === 'number' ? trade.pnlUSD : undefined,
      warnings,
    };
  }

  if (!exec.orderId) missingFields.push('brokerOrderId');
  if (!exec.entryFills || exec.entryFills.length === 0) missingFields.push('entryFills');
  if (exec.state === 'CLOSED' && (!exec.exitFills || exec.exitFills.length === 0)) {
    missingFields.push('exitFills');
  }
  if (exec.costs.commission.status === 'UNKNOWN') missingFields.push('commission');
  if (exec.costs.spread.status === 'UNKNOWN') missingFields.push('spreadOrQuote');
  if (exec.costs.slippage.status === 'UNKNOWN') missingFields.push('slippage');
  if (exec.costs.financingSwap.status === 'UNKNOWN') missingFields.push('financingSwap');

  return {
    isLegacy: exec.provenance === 'LEGACY_IMPORT',
    provenance: exec.provenance,
    orderState: exec.state,
    originLabel,
    missingFields,
    recordUpdatedAt: exec.timestamps.recordUpdatedAt || recordUpdatedAt,
    signalCreatedAt: exec.timestamps.signalCreatedAt || signalCreatedAt,
    plannedStatus: trade.status,
    plannedPnLUSD: typeof trade.pnlUSD === 'number' ? trade.pnlUSD : undefined,
    warnings,
  };
}

export interface ReconcilePnLOptions {
  /** 'OFF' = actual recorded costs only; 'LOW' | 'BASE' | 'HIGH' = explicit ESTIMATED scenario */
  costAssumptionTier?: CostAssumptionTier;
  costProfiles?: CostAssumptionProfile[];
  /** Override account currency (defaults to execution.accountCurrency or 'USD') */
  accountCurrency?: string;
}

/**
 * Reconciles Gross P&L, Actual Fees, Recorded Spread/Slippage (without double-counting),
 * optional Estimated-Cost Scenario, and Net P&L for a trade or BrokerOrderRecord.
 */
export function reconcileTradePnL(
  trade: Trade,
  options: ReconcilePnLOptions = {}
): ReconciledPnLBreakdown {
  const tier: CostAssumptionTier = options.costAssumptionTier || 'OFF';
  const profiles = options.costProfiles || getDefaultCostProfiles();
  const classification = classifyLegacyTradeRecord(trade);
  const exec: BrokerOrderRecord | undefined = trade.execution;

  const accountCurrency = options.accountCurrency || exec?.accountCurrency || 'USD';
  const quoteCurrency = exec?.quoteCurrency || inferQuoteCurrency(exec?.instrument || trade.pair);
  const warnings = [...classification.warnings];

  // Legacy / unexecuted trade without structured fill records: NEVER infer fills/fees/P&L
  if (!exec || !exec.entryFills || exec.entryFills.length === 0) {
    return {
      resultKind: 'UNKNOWN',
      provenance: classification.provenance,
      orderState: classification.orderState,
      accountCurrency,
      quoteCurrency,
      originLabel: classification.originLabel,
      filledEntryQuantity: null,
      filledExitQuantity: null,
      matchedClosedQuantity: null,
      openQuantity: null,
      pendingQuantity: exec?.requestedQuantity ?? null,
      avgEntryFillPrice: null,
      avgExitFillPrice: null,
      contractMultiplier: exec?.contractMultiplier ?? null,
      grossPnL: { status: 'UNKNOWN', value: null, currency: accountCurrency },
      actualFees: {
        status: 'UNKNOWN',
        value: null,
        currency: accountCurrency,
        source: 'UNKNOWN',
        breakdown: { commission: null, otherFees: null, financingSwap: null },
      },
      recordedSpreadCost: {
        status: 'UNKNOWN',
        value: null,
        currency: accountCurrency,
        includedInFillPrice: false,
      },
      recordedSlippageCost: {
        status: 'UNKNOWN',
        value: null,
        currency: accountCurrency,
        includedInFillPrice: false,
      },
      estimatedCosts: {
        status: 'OFF',
        tier,
        value: null,
        currency: accountCurrency,
      },
      netPnL: {
        status: 'UNKNOWN',
        value: null,
        currency: accountCurrency,
        label: 'UNKNOWN (No confirmed fills)',
      },
      warnings,
      missingFields: classification.missingFields,
    };
  }

  const filledEntryQty = sumQuantities(exec.entryFills);
  const filledExitQty = sumQuantities(exec.exitFills);
  const matchedClosedQty = Math.min(filledEntryQty, filledExitQty);
  const openQty = Math.max(0, roundCurrency(filledEntryQty - matchedClosedQty, 8));
  const pendingQty =
    typeof exec.pendingRemainingQty === 'number'
      ? exec.pendingRemainingQty
      : typeof exec.requestedQuantity === 'number'
        ? Math.max(0, roundCurrency(exec.requestedQuantity - filledEntryQty, 8))
        : null;

  const avgEntryPrice = weightedAveragePrice(exec.entryFills);
  const avgExitPrice = exec.exitFills.length > 0 ? weightedAveragePrice(exec.exitFills) : null;
  const multiplier = exec.contractMultiplier ?? inferContractMultiplier(exec.instrument);

  const resultKind: ResultClassification =
    exec.provenance === 'BROKER_CONFIRMED'
      ? tier === 'OFF'
        ? 'BROKER_CONFIRMED'
        : 'ESTIMATED_SCENARIO'
      : exec.provenance === 'QUOTE_REPLAY' || exec.provenance === 'SIMULATED'
        ? 'QUOTE_REPLAY'
        : 'UNKNOWN';

  // Currency conversion check
  let conversionRate = 1;
  let conversion: CurrencyConversionRecord | undefined = exec.conversion;
  let missingConversion = false;
  if (quoteCurrency.toUpperCase() !== accountCurrency.toUpperCase()) {
    if (
      exec.conversion &&
      exec.conversion.fromCurrency.toUpperCase() === quoteCurrency.toUpperCase() &&
      exec.conversion.toCurrency.toUpperCase() === accountCurrency.toUpperCase() &&
      Number.isFinite(exec.conversion.rate) &&
      exec.conversion.rate > 0
    ) {
      conversionRate = exec.conversion.rate;
      conversion = exec.conversion;
    } else {
      missingConversion = true;
      warnings.push(
        `Missing documented conversion rate from ${quoteCurrency} to ${accountCurrency}. Gross P&L marked UNKNOWN.`
      );
    }
  }

  // Gross P&L strictly from actual entry & exit fill prices × matched closed filled quantity
  let grossStatus: 'KNOWN' | 'UNKNOWN' = 'UNKNOWN';
  let grossVal: number | null = null;
  if (
    !missingConversion &&
    matchedClosedQty > 0 &&
    avgEntryPrice !== null &&
    avgExitPrice !== null &&
    exec.state !== 'AMBIGUOUS'
  ) {
    const priceDiff = exec.side === 'BUY' ? avgExitPrice - avgEntryPrice : avgEntryPrice - avgExitPrice;
    grossVal = roundCurrency(priceDiff * matchedClosedQty * multiplier * conversionRate, 2);
    grossStatus = 'KNOWN';
  } else if (exec.state === 'AMBIGUOUS') {
    warnings.push('Trade exit is AMBIGUOUS (stop and target hit within same timestamp resolution). Gross P&L withheld.');
  }

  // Actual recorded fees (commission + otherFees + financingSwap) — NEVER invent missing actual charges
  const commKnown = exec.costs.commission.status === 'KNOWN' && typeof exec.costs.commission.amount === 'number';
  const otherKnown = exec.costs.otherFees.status === 'KNOWN' && typeof exec.costs.otherFees.amount === 'number';
  const swapKnown = exec.costs.financingSwap.status === 'KNOWN' && typeof exec.costs.financingSwap.amount === 'number';

  const fillCommSum = exec.entryFills.concat(exec.exitFills).reduce((sum, f) => {
    return sum + (f.commission && Number.isFinite(f.commission.amount) ? f.commission.amount : 0);
  }, 0);
  const hasFillComm = exec.entryFills.concat(exec.exitFills).some((f) => Boolean(f.commission));

  const commissionAmt = commKnown ? exec.costs.commission.amount! : hasFillComm ? roundCurrency(fillCommSum, 2) : null;
  const otherFeesAmt = otherKnown ? exec.costs.otherFees.amount! : null;
  const swapAmt = swapKnown ? exec.costs.financingSwap.amount! : null;

  const hasAnyActualFee = commissionAmt !== null || otherFeesAmt !== null || swapAmt !== null;
  const actualFeesComplete = commissionAmt !== null; // Commission is required to treat actual fees as fully known
  const actualFeesTotal = hasAnyActualFee
    ? roundCurrency((commissionAmt ?? 0) + (otherFeesAmt ?? 0) + (swapAmt ?? 0), 2)
    : null;

  // Spread & slippage transparency (ZERO double-counting when includedInFillPrice === true)
  const spreadIncluded = Boolean(exec.costs.spread.includedInFillPrice);
  const spreadAmt =
    exec.costs.spread.status === 'KNOWN' && typeof exec.costs.spread.spreadCostAmount === 'number'
      ? roundCurrency(exec.costs.spread.spreadCostAmount, 2)
      : null;

  const slippageIncluded = Boolean(exec.costs.slippage.includedInFillPrice);
  const slippageAmt =
    exec.costs.slippage.status === 'KNOWN' && typeof exec.costs.slippage.slippageCostAmount === 'number'
      ? roundCurrency(exec.costs.slippage.slippageCostAmount, 2)
      : null;

  if (spreadIncluded && spreadAmt !== null) {
    warnings.push('Spread is already included in fill prices — displayed for transparency and NOT subtracted again.');
  }
  if (slippageIncluded && slippageAmt !== null) {
    warnings.push('Slippage is already included in fill prices — displayed for transparency and NOT subtracted again.');
  }

  // Optional estimated-cost scenario (NEVER overwrites actualFees!)
  let estimatedCosts: ReconciledPnLBreakdown['estimatedCosts'] = {
    status: 'OFF',
    tier,
    value: null,
    currency: accountCurrency,
  };

  if (tier !== 'OFF') {
    const profile = resolveCostProfile(profiles, exec.brokerPlatform, exec.instrument);
    if (profile) {
      const tierKey = tier.toLowerCase() as 'low' | 'base' | 'high';
      const pipSize = profile.pipSize ?? inferPipSize(exec.instrument);
      const qtyForEstimate = matchedClosedQty > 0 ? matchedClosedQty : filledEntryQty;
      const nights = Math.max(0, exec.nightsHeld ?? 0);

      // Avoid double-counting spread/slippage if actual fill prices already include them
      const estComm = commissionAmt !== null ? 0 : roundCurrency(profile.commissionPerUnit[tierKey] * qtyForEstimate, 2);
      const estSpread = spreadIncluded
        ? 0
        : roundCurrency(profile.spreadPips[tierKey] * pipSize * qtyForEstimate * multiplier * conversionRate, 2);
      const estSlippage = slippageIncluded
        ? 0
        : roundCurrency(profile.slippagePips[tierKey] * pipSize * qtyForEstimate * multiplier * conversionRate, 2);
      const estSwap = swapAmt !== null ? 0 : roundCurrency(profile.swapPerNightPerUnit[tierKey] * qtyForEstimate * nights, 2);

      const estTotal = roundCurrency(estComm + estSpread + estSlippage + estSwap, 2);
      estimatedCosts = {
        status: 'ESTIMATED',
        tier,
        value: estTotal,
        currency: profile.currency || accountCurrency,
        profileId: profile.id,
        profileLabel: profile.label,
        breakdown: {
          commission: estComm,
          spread: estSpread,
          slippage: estSlippage,
          financingSwap: estSwap,
        },
      };
    } else {
      warnings.push(`No cost assumption profile matched ${exec.brokerPlatform || '*'} / ${exec.instrument}.`);
    }
  }

  // Subtract spread/slippage ONLY if recorded as explicit separate charge NOT already inside fill price
  const extraUnbundledSpread = !spreadIncluded && spreadAmt !== null ? spreadAmt : 0;
  const extraUnbundledSlippage = !slippageIncluded && slippageAmt !== null ? slippageAmt : 0;

  let netStatus: ReconciledPnLBreakdown['netPnL']['status'] = 'UNKNOWN';
  let netVal: number | null = null;
  let netLabel = 'UNKNOWN';

  if (grossStatus === 'KNOWN' && grossVal !== null) {
    if (tier !== 'OFF' && estimatedCosts.status === 'ESTIMATED' && estimatedCosts.value !== null) {
      netVal = roundCurrency(
        grossVal - (actualFeesTotal ?? 0) - extraUnbundledSpread - extraUnbundledSlippage - estimatedCosts.value,
        2
      );
      netStatus = 'ESTIMATED';
      netLabel = `ESTIMATED (${tier})`;
    } else if (actualFeesComplete && actualFeesTotal !== null) {
      netVal = roundCurrency(grossVal - actualFeesTotal - extraUnbundledSpread - extraUnbundledSlippage, 2);
      netStatus = exec.provenance === 'BROKER_CONFIRMED' ? 'KNOWN' : 'ESTIMATED';
      netLabel =
        exec.provenance === 'BROKER_CONFIRMED'
          ? 'BROKER CONFIRMED NET'
          : exec.provenance === 'QUOTE_REPLAY' || exec.provenance === 'SIMULATED'
            ? 'SIMULATED NET'
            : 'UNVERIFIED NET';
    } else {
      // Missing broker commission: keep net P&L UNKNOWN rather than pretending fees were 0
      netStatus = 'UNKNOWN';
      netVal = null;
      netLabel = 'UNKNOWN (Broker fees missing)';
      warnings.push('Actual broker commission is UNKNOWN. Enable an Estimated Cost profile to stress-test Net P&L.');
    }
  } else {
    netLabel =
      exec.state === 'AMBIGUOUS'
        ? 'AMBIGUOUS (Same-time SL/TP)'
        : exec.state === 'OPEN' || exec.state === 'PARTIALLY_FILLED'
          ? 'OPEN (Unrealized)'
          : 'UNKNOWN';
  }

  return {
    resultKind,
    provenance: exec.provenance,
    orderState: exec.state,
    accountCurrency,
    quoteCurrency,
    originLabel: classification.originLabel,
    filledEntryQuantity: filledEntryQty,
    filledExitQuantity: filledExitQty,
    matchedClosedQuantity: matchedClosedQty,
    openQuantity: openQty,
    pendingQuantity: pendingQty,
    avgEntryFillPrice: avgEntryPrice,
    avgExitFillPrice: avgExitPrice,
    contractMultiplier: multiplier,
    ...(conversion ? { conversion } : {}),
    grossPnL: { status: grossStatus, value: grossVal, currency: accountCurrency },
    actualFees: {
      status: hasAnyActualFee && actualFeesComplete ? 'KNOWN' : 'UNKNOWN',
      value: actualFeesTotal,
      currency: accountCurrency,
      source: exec.costs.commission.source,
      breakdown: {
        commission: commissionAmt,
        otherFees: otherFeesAmt,
        financingSwap: swapAmt,
      },
    },
    recordedSpreadCost: {
      status: exec.costs.spread.status,
      value: spreadAmt,
      currency: exec.costs.spread.currency || accountCurrency,
      includedInFillPrice: spreadIncluded,
      note: spreadIncluded ? 'Included in fill price (not double-counted)' : undefined,
    },
    recordedSlippageCost: {
      status: exec.costs.slippage.status,
      value: slippageAmt,
      currency: exec.costs.slippage.currency || accountCurrency,
      includedInFillPrice: slippageIncluded,
      note: slippageIncluded ? 'Included in fill price (not double-counted)' : undefined,
    },
    estimatedCosts,
    netPnL: { status: netStatus, value: netVal, currency: accountCurrency, label: netLabel },
    warnings,
    missingFields: classification.missingFields,
  };
}
