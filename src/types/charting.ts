export type GridMode = '1' | '2' | '4' | '6' | '8' | '9' | '12' | '16';

export type ExtendedTimeframe = 
  | '1s' | '5s' | '15s' | '30s'
  | '1m' | '3m' | '5m' | '15m' | '30m'
  | '1h' | '4h' | '1D' | '1W';

export type IndicatorType = 
  | 'SMA' 
  | 'EMA' 
  | 'WMA' 
  | 'VWAP' 
  | 'RSI' 
  | 'MACD' 
  | 'STOCH' 
  | 'BB' 
  | 'SUPERTREND' 
  | 'VOLUME_PROFILE' 
  | 'SMC_SWINGS'
  | 'SMC_MSS'
  | 'SMC_FVG' 
  | 'SMC_OB' 
  | 'SMC_LIQUIDITY';

export interface IndicatorParamConfig {
  period?: number;
  fastPeriod?: number;
  slowPeriod?: number;
  signalPeriod?: number;
  stdDev?: number;
  multiplier?: number;
  source?: 'close' | 'open' | 'high' | 'low';
  color?: string;
  color2?: string;
  lineWidth?: number;
}

export interface ActiveIndicator {
  id: string;
  type: IndicatorType;
  name: string;
  category: 'Trend' | 'Momentum' | 'Volatility' | 'Volume' | 'SMC / ICT' | 'Institutional';
  color: string;
  visible: boolean;
  isSubPane: boolean; // whether rendered in a separate bottom sub-chart pane or over price
  params: IndicatorParamConfig;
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

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: 'ABOVE' | 'BELOW' | 'TOUCHES' | 'CROSS_UP' | 'CROSS_DOWN';
  indicatorName?: string;
  message: string;
  createdAt: number;
  isTriggered: boolean;
  triggerTime?: number;
  webhookUrl?: string;
  isPersistent: boolean;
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
}

export interface ChartPaneConfig {
  id: string;
  pair: string;
  timeframe: ExtendedTimeframe;
  indicators: ActiveIndicator[];
  showVolumeProfile: boolean;
  barReplay: BarReplayConfig;
}

export interface GridSyncSettings {
  syncSymbol: boolean;
  syncTimeframe: boolean;
  syncCrosshair: boolean;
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
