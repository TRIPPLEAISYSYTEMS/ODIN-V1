export type AssetClass = 'forex' | 'metal' | 'index' | 'crypto' | 'commodity' | 'other';

export interface Instrument {
  symbol: string;               // e.g. "EUR/USD"
  displayName: string;          // e.g. "Euro / US Dollar"
  assetClass: AssetClass;
  pipSize: number;              // e.g. 0.0001 for EUR/USD, 0.01 for USD/JPY, 0.1 for XAU/USD
  decimals: number;             // e.g. 5 for EUR/USD, 3 for USD/JPY, 2 for XAU/USD
  contractSize: number;         // e.g. 100,000 for Forex, 100 for Gold
  quoteCurrency: string;        // e.g. "USD", "JPY"
  defaultSpreadPips: number;    // e.g. 1.0
  commissionPerLotUSD: number;  // e.g. 7.0
  minLot: number;               // e.g. 0.01
  maxLot: number;               // e.g. 100.0
  stepLot: number;              // e.g. 0.01
  providerSymbol?: string;      // e.g. "EUR/USD" or "EUR_USD" for OANDA
  enabled: boolean;
  archived: boolean;
  sortOrder: number;
}

export const DEFAULT_INSTRUMENTS: Instrument[] = [
  {
    symbol: 'EUR/USD',
    displayName: 'Euro / US Dollar',
    assetClass: 'forex',
    pipSize: 0.0001,
    decimals: 5,
    contractSize: 100000,
    quoteCurrency: 'USD',
    defaultSpreadPips: 0.8,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    providerSymbol: 'EUR/USD',
    enabled: true,
    archived: false,
    sortOrder: 1,
  },
  {
    symbol: 'GBP/USD',
    displayName: 'British Pound / US Dollar',
    assetClass: 'forex',
    pipSize: 0.0001,
    decimals: 5,
    contractSize: 100000,
    quoteCurrency: 'USD',
    defaultSpreadPips: 1.2,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    providerSymbol: 'GBP/USD',
    enabled: true,
    archived: false,
    sortOrder: 2,
  },
  {
    symbol: 'USD/JPY',
    displayName: 'US Dollar / Japanese Yen',
    assetClass: 'forex',
    pipSize: 0.01,
    decimals: 3,
    contractSize: 100000,
    quoteCurrency: 'JPY',
    defaultSpreadPips: 0.9,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    providerSymbol: 'USD/JPY',
    enabled: true,
    archived: false,
    sortOrder: 3,
  },
  {
    symbol: 'USD/CAD',
    displayName: 'US Dollar / Canadian Dollar',
    assetClass: 'forex',
    pipSize: 0.0001,
    decimals: 5,
    contractSize: 100000,
    quoteCurrency: 'CAD',
    defaultSpreadPips: 1.5,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    providerSymbol: 'USD/CAD',
    enabled: true,
    archived: false,
    sortOrder: 4,
  },
  {
    symbol: 'AUD/USD',
    displayName: 'Australian Dollar / US Dollar',
    assetClass: 'forex',
    pipSize: 0.0001,
    decimals: 5,
    contractSize: 100000,
    quoteCurrency: 'USD',
    defaultSpreadPips: 1.1,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    providerSymbol: 'AUD/USD',
    enabled: true,
    archived: false,
    sortOrder: 5,
  },
  {
    symbol: 'XAU/USD',
    displayName: 'Gold / US Dollar',
    assetClass: 'metal',
    pipSize: 0.1,
    decimals: 2,
    contractSize: 100,
    quoteCurrency: 'USD',
    defaultSpreadPips: 2.5,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 50.0,
    stepLot: 0.01,
    providerSymbol: 'XAU/USD',
    enabled: true,
    archived: false,
    sortOrder: 6,
  },
  {
    symbol: 'XAG/USD',
    displayName: 'Silver / US Dollar',
    assetClass: 'metal',
    pipSize: 0.01,
    decimals: 3,
    contractSize: 5000,
    quoteCurrency: 'USD',
    defaultSpreadPips: 3.0,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 50.0,
    stepLot: 0.01,
    providerSymbol: 'XAG/USD',
    enabled: true,
    archived: false,
    sortOrder: 7,
  },
];

export function getDefaultTemplateByAssetClass(assetClass: AssetClass, symbol: string): Instrument {
  const isJpy = symbol.toUpperCase().includes('JPY');
  if (assetClass === 'forex') {
    return {
      symbol: symbol.toUpperCase(),
      displayName: symbol.toUpperCase(),
      assetClass: 'forex',
      pipSize: isJpy ? 0.01 : 0.0001,
      decimals: isJpy ? 3 : 5,
      contractSize: 100000,
      quoteCurrency: symbol.split('/')[1] || 'USD',
      defaultSpreadPips: 1.0,
      commissionPerLotUSD: 7.0,
      minLot: 0.01,
      maxLot: 100.0,
      stepLot: 0.01,
      enabled: true,
      archived: false,
      sortOrder: 100,
    };
  }
  if (assetClass === 'metal') {
    return {
      symbol: symbol.toUpperCase(),
      displayName: symbol.toUpperCase(),
      assetClass: 'metal',
      pipSize: 0.1,
      decimals: 2,
      contractSize: 100,
      quoteCurrency: 'USD',
      defaultSpreadPips: 2.0,
      commissionPerLotUSD: 7.0,
      minLot: 0.01,
      maxLot: 50.0,
      stepLot: 0.01,
      enabled: true,
      archived: false,
      sortOrder: 100,
    };
  }
  if (assetClass === 'crypto') {
    return {
      symbol: symbol.toUpperCase(),
      displayName: symbol.toUpperCase(),
      assetClass: 'crypto',
      pipSize: 1.0,
      decimals: 2,
      contractSize: 1,
      quoteCurrency: 'USD',
      defaultSpreadPips: 10.0,
      commissionPerLotUSD: 5.0,
      minLot: 0.01,
      maxLot: 100.0,
      stepLot: 0.01,
      enabled: true,
      archived: false,
      sortOrder: 100,
    };
  }
  return {
    symbol: symbol.toUpperCase(),
    displayName: symbol.toUpperCase(),
    assetClass: assetClass,
    pipSize: 0.01,
    decimals: 2,
    contractSize: 100,
    quoteCurrency: 'USD',
    defaultSpreadPips: 1.0,
    commissionPerLotUSD: 7.0,
    minLot: 0.01,
    maxLot: 100.0,
    stepLot: 0.01,
    enabled: true,
    archived: false,
    sortOrder: 100,
  };
}
