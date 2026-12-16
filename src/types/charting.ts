export type GridMode = '1' | '2' | '4' | '6' | '8' | '9' | '12' | '16';

export type ExtendedTimeframe =
  | '1s'
  | '5s'
  | '15s'
  | '30s'
  | '1m'
  | '3m'
  | '5m'
  | '10m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '1D'
  | '1W'
  | '1M'
  | (string & {});

export type ChartType =
  | 'Candles'
  | 'Hollow Candles'
  | 'Bars'
  | 'Line'
  | 'Line with Markers'
  | 'Step Line'
  | 'Area'
  | 'HLC Area'
  | 'Baseline'
  | 'Columns'
  | 'High-Low'
  | 'Volume Candles'
  | 'Heikin Ashi'
  | 'Renko'
  | 'Line Break'
  | 'Kagi'
  | 'Point & Figure'
  | 'Range'
  | 'Session Volume Profile'
  | 'Volume Footprint'
  | 'TPO';

export const CHART_TYPES_METADATA: Array<{
  type: ChartType;
  label: string;
  category: 'Standard' | 'Price-Based' | 'Order Flow';
}> = [
  { type: 'Candles', label: 'Candles', category: 'Standard' },
  { type: 'Hollow Candles', label: 'Hollow Candles', category: 'Standard' },
  { type: 'Bars', label: 'OHLC Bars', category: 'Standard' },
  { type: 'Line', label: 'Line', category: 'Standard' },
  { type: 'Line with Markers', label: 'Line with Markers', category: 'Standard' },
  { type: 'Step Line', label: 'Step Line', category: 'Standard' },
  { type: 'Area', label: 'Area', category: 'Standard' },
  { type: 'HLC Area', label: 'HLC Area', category: 'Standard' },
  { type: 'Baseline', label: 'Baseline', category: 'Standard' },
  { type: 'Columns', label: 'Columns', category: 'Standard' },
  { type: 'High-Low', label: 'High-Low', category: 'Standard' },
  { type: 'Volume Candles', label: 'Volume Candles', category: 'Standard' },
  { type: 'Heikin Ashi', label: 'Heikin Ashi', category: 'Price-Based' },
  { type: 'Renko', label: 'Renko', category: 'Price-Based' },
  { type: 'Line Break', label: 'Line Break', category: 'Price-Based' },
  { type: 'Kagi', label: 'Kagi', category: 'Price-Based' },
  { type: 'Point & Figure', label: 'Point & Figure', category: 'Price-Based' },
  { type: 'Range', label: 'Range Bars', category: 'Price-Based' },
  { type: 'Session Volume Profile', label: 'Session Volume Profile', category: 'Order Flow' },
  { type: 'Volume Footprint', label: 'Volume Footprint', category: 'Order Flow' },
  { type: 'TPO', label: 'Time Price Opportunity (TPO)', category: 'Order Flow' },
];

export type IndicatorType =
  | 'SMA'
  | 'EMA'
  | 'WMA'
  | 'VWAP'
  | 'ANCHORED_VWAP'
  | 'RSI'
  | 'MACD'
  | 'STOCH'
  | 'BB'
  | 'SUPERTREND'
  | 'ATR'
  | 'DONCHIAN'
  | 'KELTNER'
  | 'ADX'
  | 'CCI'
  | 'OBV'
  | 'MFI'
  | 'ICHIMOKU'
  | 'PSAR'
  | 'PIVOTS'
  | 'VOLUME_PROFILE'
  | 'FRVP'
  | 'SESSION_VP'
  | 'SMC_SWINGS'
  | 'SMC_MSS'
  | 'SMC_FVG'
  | 'SMC_OB'
  | 'SMC_LIQUIDITY'
  | 'CHART_PATTERNS'
  | 'CANDLE_PATTERNS'
  | 'CUSTOM_SCRIPT';

export interface IndicatorParamConfig {
  period?: number;
  fastPeriod?: number;
  slowPeriod?: number;
  signalPeriod?: number;
  stdDev?: number;
  multiplier?: number;
  step?: number;
  maxStep?: number;
  source?: string; // 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4' | 'volume' | `ind:${id}:${outputKey}`
  color?: string;
  color2?: string;
  lineWidth?: number;
  anchorTimestamp?: number;
  rangeStartTimestamp?: number;
  rangeEndTimestamp?: number;
  scriptId?: string;
  scriptFormula?: string;
  showLabels?: boolean;
}

export interface ActiveIndicator {
  id: string;
  type: IndicatorType;
  name: string;
  category: 'Trend' | 'Momentum' | 'Volatility' | 'Volume' | 'SMC / ICT' | 'Institutional' | 'Patterns' | 'Custom';
  color: string;
  visible: boolean;
  isSubPane: boolean; // whether rendered in a separate bottom sub-chart pane or over price
  source?: string; // optional top-level alias for indicator-on-indicator stacking
  locked?: boolean;
  folderId?: string;
  params: IndicatorParamConfig;
}

export interface CustomScriptDefinition {
  id: string;
  name: string;
  description: string;
  formula: string;
  isSubPane: boolean;
  color: string;
  defaultPeriod: number;
  createdAt: number;
  updatedAt: number;
}

export interface Candle {
  timestamp: number;
  formattedTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  [key: string]: any; // computed indicator values
}

export interface VolumeProfileBucket {
  priceMin: number;
  priceMax: number;
  priceMid: number;
  buyVolume: number;
  sellVolume: number;
  totalVolume: number;
  isPOC: boolean; // Point of Control
  isVAH: boolean; // Value Area High
  isVAL: boolean; // Value Area Low
}

export type DrawingToolType =
  | 'CURSOR'
  | 'TRENDLINE'
  | 'RAY'
  | 'EXTENDED_LINE'
  | 'HORIZONTAL_LINE'
  | 'HORIZONTAL_RAY'
  | 'VERTICAL_LINE'
  | 'PARALLEL_CHANNEL'
  | 'PITCHFORK'
  | 'FIB_RETRACEMENT'
  | 'FIB_EXTENSION'
  | 'FIB_FAN'
  | 'FIB_ARC'
  | 'GANN_BOX'
  | 'GANN_FAN'
  | 'ELLIOTT_WAVE'
  | 'HARMONIC_XABCD'
  | 'BRUSH'
  | 'HIGHLIGHTER'
  | 'RECTANGLE'
  | 'CIRCLE'
  | 'TRIANGLE'
  | 'TEXT'
  | 'CALLOUT'
  | 'PRICE_RANGE'
  | 'DATE_RANGE'
  | 'LONG_POSITION'
  | 'SHORT_POSITION'
  | 'FRVP_BOX'
  | 'ANCHORED_VWAP';

export interface DrawingPoint {
  index?: number;
  timestamp: number;
  price: number;
}

export interface DrawingObject {
  id: string;
  tool: DrawingToolType;
  name: string;
  folderId?: string;
  points: DrawingPoint[];
  color: string;
  fillColor?: string;
  lineWidth: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  text?: string;
  visible: boolean;
  locked: boolean;
  createdAt: number;
  extra?: {
    stopPrice?: number;
    targetPrice?: number;
    quantity?: number;
    levels?: number[];
    waveLabels?: string[];
  };
}

export interface ObjectTreeGroup {
  id: string;
  name: string;
  expanded: boolean;
  visible: boolean;
  locked: boolean;
}

export type AlertConditionType =
  | 'ABOVE'
  | 'BELOW'
  | 'TOUCHES'
  | 'CROSS_UP'
  | 'CROSS_DOWN'
  | 'ENTERS_CHANNEL'
  | 'EXITS_CHANNEL'
  | 'PCT_MOVE_UP'
  | 'PCT_MOVE_DOWN'
  | 'INDICATOR_CROSS_UP'
  | 'INDICATOR_CROSS_DOWN'
  | 'DRAWING_CROSS';

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: AlertConditionType;
  indicatorName?: string;
  indicatorPeriod?: number;
  indicatorField?: string;
  indicatorThreshold?: number;
  upperPrice?: number;
  lowerPrice?: number;
  pctChange?: number;
  pctMove?: number;
  drawingId?: string;
  drawingPoints?: Array<{ timestamp: number; price: number }>;
  message: string;
  createdAt: number;
  expiresAt?: number;
  neverExpires?: boolean;
  cooldownSeconds?: number;
  lastTriggeredAt?: number;
  isTriggered: boolean;
  triggerTime?: number;
  webhookUrl?: string;
  isPersistent: boolean;
  notifyBrowser?: boolean;
  notifyInApp?: boolean;
}

export interface WebhookExecutionLog {
  id: string;
  alertId: string;
  symbol: string;
  price: number;
  timestamp: number;
  url: string;
  payload: Record<string, any>;
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  statusCode?: number;
  responseSnippet?: string;
  signature?: string;
  attempts?: number;
}

export interface WebhookConfig {
  defaultWebhookUrl: string;
  isEnabled: boolean;
  secretToken?: string;
  retryCount: number;
  history: WebhookExecutionLog[];
}

export interface BarReplayConfig {
  active: boolean;
  currentBarIndex: number;
  speedMs: number;
  isPlaying: boolean;
  startTimestamp?: number;
}

export interface ChartPaneConfig {
  id: string;
  pair: string;
  timeframe: ExtendedTimeframe;
  chartType?: ChartType;
  formulaExpression?: string;
  extendedHours?: boolean;
  compareSymbols?: string[];
  indicators: ActiveIndicator[];
  drawings?: DrawingObject[];
  objectGroups?: ObjectTreeGroup[];
  showVolumeProfile: boolean;
  barReplay: BarReplayConfig;
}

export interface GridSyncSettings {
  syncSymbol: boolean;
  syncTimeframe: boolean;
  syncCrosshair: boolean;
  syncDateRange?: boolean;
}

export interface ChartLayout {
  id: string;
  name: string;
  gridMode: GridMode;
  syncSettings: GridSyncSettings;
  panes: ChartPaneConfig[];
  createdAt: number;
  updatedAt: number;
}

export type PaperOrderType = 'MARKET' | 'LIMIT' | 'STOP';
export type PaperOrderSide = 'BUY' | 'SELL';
export type PaperOrderStatus = 'WORKING' | 'FILLED' | 'CANCELLED';

export interface PaperOrder {
  id: string;
  symbol: string;
  side: PaperOrderSide;
  type: PaperOrderType;
  quantity: number; // lots / units
  limitPrice?: number;
  stopPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  status: PaperOrderStatus;
  filledPrice?: number;
  createdAt: number;
  filledAt?: number;
  note?: string;
}

export interface PaperPosition {
  id: string;
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  entryPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  openedAt: number;
  closedAt?: number;
  exitPrice?: number;
  realizedPnlUSD?: number;
  status: 'OPEN' | 'CLOSED';
}

export interface PaperAccountState {
  balanceUSD: number;
  startingBalanceUSD: number;
  orders: PaperOrder[];
  positions: PaperPosition[];
  updatedAt: number;
}
