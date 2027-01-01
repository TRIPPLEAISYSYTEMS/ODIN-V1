import type { Direction, HTFBias, POIType, Timeframe, ZoneType } from './trade';

export type SupplyDemandType = 'SUPPLY' | 'DEMAND';
export type SupplyDemandPattern = 'DBR' | 'RBR' | 'RBD' | 'DBD';
export type ZoneFreshnessStatus = 'FRESH' | 'TAPPED' | 'MITIGATED';

export interface SupplyDemandZone {
  id: string;
  type: SupplyDemandType;
  pattern: SupplyDemandPattern;
  baseStartIndex: number;
  baseEndIndex: number;
  confirmationBarIndex: number;
  top: number; // Upper boundary of base zone
  bottom: number; // Lower boundary of base zone
  proximal: number; // Nearest edge to current price (DEMAND: top, SUPPLY: bottom)
  distal: number; // Invalidation edge (DEMAND: bottom, SUPPLY: top)
  midpoint: number;
  impulseAtrRatio: number;
  status: ZoneFreshnessStatus;
  firstTapBarIndex?: number;
  mitigatedBarIndex?: number;
}

export type ScoutTimeframePreset = '4h/15m' | '1h/5m' | '15m/1m';
export type ScoutStrictness = 'STANDARD' | 'STRICT';
export type ScoutAutoInterval = 'OFF' | '1m' | '5m' | '15m';
export type ScoutTriggerEvent = 'FORMATION' | 'FIRST_TAP';
export type ScoutGateResult = 'PASSED' | 'BLOCKED_SESSION' | 'BLOCKED_COOLDOWN';
export type ScoutAlertUserState = 'NEW' | 'REVIEWED' | 'DISMISSED';

export type ScoutDetectorFamily =
  | 'fvg'
  | 'supplyDemand'
  | 'mss'
  | 'liquiditySweep'
  | 'orderBlock'
  | 'patterns';

export interface ScoutDetectorToggles {
  fvg: boolean;
  supplyDemand: boolean;
  mss: boolean;
  liquiditySweep: boolean;
  orderBlock: boolean;
  patterns: boolean;
}

export interface ScoutDetectorConfig {
  selectedPairs: string[];
  timeframePreset: ScoutTimeframePreset;
  detectors: ScoutDetectorToggles;
  strictness: ScoutStrictness;
  minFvgAtr: number;
  minImpulseAtr: number;
  killZoneOnly: boolean;
  cooldownMinutes: number;
  autoScanInterval: ScoutAutoInterval;
  recencyBars: number;
  autoLogAllToLab?: boolean;
}

export const DEFAULT_SCOUT_DETECTOR_CONFIG: ScoutDetectorConfig = {
  selectedPairs: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'],
  timeframePreset: '1h/5m',
  detectors: {
    fvg: true,
    supplyDemand: true,
    mss: true,
    liquiditySweep: true,
    orderBlock: true,
    patterns: true,
  },
  strictness: 'STANDARD',
  minFvgAtr: 0.2,
  minImpulseAtr: 1.2,
  killZoneOnly: true,
  cooldownMinutes: 30,
  autoScanInterval: 'OFF',
  recencyBars: 18,
  autoLogAllToLab: true,
};

export interface ScoutEvidenceItem {
  id: string;
  family: ScoutDetectorFamily;
  timeframeRole: 'HTF' | 'LTF';
  timeframe: Timeframe;
  direction: 'BULLISH' | 'BEARISH';
  label: string;
  detail: string;
  priceTop: number;
  priceBottom: number;
  confirmationBarIndex: number;
  timestamp: number;
  triggerEvent: ScoutTriggerEvent;
  freshness?: ZoneFreshnessStatus;
}

export interface ScoutAiBrief {
  summary: string;
  confluenceStrength: 'HIGH' | 'MODERATE' | 'CAUTIOUS';
  keyRisks: string[];
  entryConfirmationPlan: string;
  invalidationNote: string;
  generatedAt: number;
  provider?: string;
}

export interface ScoutTradeGeometry {
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  projectedRR: number;
  invalidationNote: string;
  zoneType: ZoneType;
  primaryPoiType: POIType;
  htfBias: HTFBias;
  direction: Direction;
}

export interface ScoutSwingAnchor {
  type: 'HIGH' | 'LOW';
  price: number;
  timestamp: number;
}

export type ScoutFibZone = 'DISCOUNT' | 'EQUILIBRIUM' | 'PREMIUM';

export interface ScoutFibLevel {
  ratio: number;
  label: string;
  price: number;
  isGoldenZone?: boolean;
  zone?: ScoutFibZone;
}

export interface ScoutIndicatorSignal {
  key: string;
  label: string;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  valueText: string;
  summary: string;
}

export interface ScoutAlert {
  id: string;
  pair: string;
  direction: 'BULLISH' | 'BEARISH';
  htfTimeframe: Timeframe;
  ltfTimeframe: Timeframe;
  triggerEvent: ScoutTriggerEvent;
  primaryLabel: string;
  primaryFamily: ScoutDetectorFamily;
  zoneStatus: ZoneFreshnessStatus;
  zoneTop: number;
  zoneBottom: number;
  currentPrice: number;
  htfEvidence: ScoutEvidenceItem[];
  ltfEvidence: ScoutEvidenceItem[];
  confluenceCount: number;
  geometry: ScoutTradeGeometry;
  sessionLabel: string;
  gateResult: ScoutGateResult;
  gateReason?: string;
  dataSource: 'LIVE' | 'CACHED' | 'RESAMPLED';
  detectedAt: number;
  barTimestamp: number;
  windowStartTs: number;
  windowEndTs: number;
  userState: ScoutAlertUserState;
  aiBrief?: ScoutAiBrief;
  swingHigh?: ScoutSwingAnchor;
  swingLow?: ScoutSwingAnchor;
  fibLevels?: ScoutFibLevel[];
  htfSwingHigh?: ScoutSwingAnchor;
  htfSwingLow?: ScoutSwingAnchor;
  htfFibLevels?: ScoutFibLevel[];
  ltfSwingHigh?: ScoutSwingAnchor;
  ltfSwingLow?: ScoutSwingAnchor;
  strategyId?: string;
  strategyName?: string;
  strategyIndicatorKeys?: string[];
  indicatorSignals?: ScoutIndicatorSignal[];
  overlays: ScoutChartOverlay[];
}

export interface ScoutChartCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type ScoutOverlayCategory =
  | 'BOS'
  | 'MSS'
  | 'OB'
  | 'FVG'
  | 'IFVG'
  | 'SUPPLY_DEMAND'
  | 'LIQUIDITY'
  | 'PLAN'
  | 'SWING'
  | 'HTF_ZONE';

export type ScoutChartOverlay =
  | {
      kind: 'zone';
      id: string;
      label: string;
      color: string;
      top: number;
      bottom: number;
      startTs: number;
      endTs: number;
      status?: ZoneFreshnessStatus;
      category?: ScoutOverlayCategory;
    }
  | {
      kind: 'line';
      id: string;
      label: string;
      color: string;
      price: number;
      startTs?: number;
      endTs?: number;
      dashed?: boolean;
      category?: ScoutOverlayCategory;
    }
  | {
      kind: 'marker';
      id: string;
      label: string;
      color: string;
      price: number;
      timestamp: number;
      position: 'above' | 'below';
      category?: ScoutOverlayCategory;
    }
  | {
      kind: 'fib';
      id: string;
      label: string;
      swingHigh: ScoutSwingAnchor;
      swingLow: ScoutSwingAnchor;
      direction: 'BULLISH' | 'BEARISH';
      levels: ScoutFibLevel[];
    };

export interface ScoutChartFocus {
  alertId: string;
  pair: string;
  timeframe: Timeframe;
  htfTimeframe?: Timeframe;
  direction: 'BULLISH' | 'BEARISH';
  primaryLabel: string;
  windowStartTs: number;
  windowEndTs: number;
  swingHigh?: ScoutSwingAnchor;
  swingLow?: ScoutSwingAnchor;
  fibLevels?: ScoutFibLevel[];
  htfSwingHigh?: ScoutSwingAnchor;
  htfSwingLow?: ScoutSwingAnchor;
  htfFibLevels?: ScoutFibLevel[];
  ltfSwingHigh?: ScoutSwingAnchor;
  ltfSwingLow?: ScoutSwingAnchor;
  candles?: ScoutChartCandle[];
  htfCandles?: ScoutChartCandle[];
  overlays: ScoutChartOverlay[];
  createdAt: number;
  source?: 'SCOUT' | 'BACKTEST';
  tradeId?: string;
  entryTime?: number;
  exitTime?: number;
  exitPrice?: number;
  entryZone?: ScoutFibZone;
  strategyId?: string;
  strategyName?: string;
  strategyIndicatorKeys?: string[];
  indicatorSignals?: ScoutIndicatorSignal[];
}

export type ScoutCooldownMap = Record<string, number>;

export interface ScoutPairScanStatus {
  pair: string;
  ok: boolean;
  dataSource?: 'LIVE' | 'CACHED' | 'RESAMPLED';
  htfBars: number;
  ltfBars: number;
  alertsFound: number;
  error?: string;
}

export interface ScoutScanSummary {
  scannedAt: number;
  pairsScanned: number;
  pairsWithData: number;
  pairStatuses: ScoutPairScanStatus[];
  newAlertsCount: number;
  blockedBySession: number;
  blockedByCooldown: number;
}

export interface ScoutLabBatchSummarySnapshot {
  batchNumber: number;
  label?: string;
  total: number;
  wins: number;
  losses: number;
  breakevens: number;
  netR: number;
  netPnlUSD: number;
  endedAt: number;
}

export interface ScoutLabBatchInfo {
  batchNumber: number;
  label?: string;
  startedAt: number;
  previousBatchSummary?: ScoutLabBatchSummarySnapshot;
}
