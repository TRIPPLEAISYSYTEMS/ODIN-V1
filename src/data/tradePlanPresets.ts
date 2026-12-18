import type { TradePlanConfig } from '../types/trade';

export interface TradePlanPreset {
  id: 'general' | 'ict_smc' | 'trend_following' | 'breakout' | 'mean_reversion';
  name: string;
  description: string;
  config: TradePlanConfig;
}

export const GENERAL_TRADE_PLAN_PRESET: TradePlanConfig = {
  planTitle: 'General Execution Plan',
  thesis:
    'Rules-based trade execution built around your own edge: confirm higher-timeframe context, wait for your defined entry trigger, size risk consistently, and log every setup objectively (analytical journal only — not financial advice).',
  minTargetRR: 2.0,
  minRiskPercent: 0.5,
  maxRiskPercent: 1.0,
  banRevengeTrading: true,
  enforcePlanInvariance: true,
  standardNewsBlackoutMin: 15,
  majorNewsBlackoutMin: 60,
  entryRules: [
    'Higher-timeframe market context aligns with the planned trade direction',
    'Price is reacting from a valid predefined level, zone, or signal',
    'Volume, momentum, or secondary indicator confluence confirms the setup',
    'Entry trigger confirmed according to your active strategy rules',
    'Stop-loss is placed at a clear technical invalidation point',
    'Setup falls within your preferred trading session window',
    'No high-impact news blackout active for either currency in pair',
    'Projected Risk-to-Reward (RR) meets minimum plan target',
  ],
};

export const TRADE_PLAN_PRESETS: TradePlanPreset[] = [
  {
    id: 'general',
    name: 'General (Strategy-Neutral)',
    description: 'Clean rules-based template adaptable to any trading style or market.',
    config: GENERAL_TRADE_PLAN_PRESET,
  },
  {
    id: 'ict_smc',
    name: 'ICT / SMC Preset',
    description: 'HTF bias, POI (OB / FVG / Breaker), liquidity sweeps, and LTF MSS rules.',
    config: {
      planTitle: 'Quantitative ICT / SMC Spec',
      thesis:
        'High-probability reversal entries at structured Points of Interest (POI) with HTF bias confluence, liquidity sweeps, and Market Structure Shifts (MSS). Daily risk gates help limit emotional overtrading and enforce daily drawdown caps (educational journal only — not financial advice).',
      minTargetRR: 2.0,
      minRiskPercent: 0.5,
      maxRiskPercent: 1.0,
      banRevengeTrading: true,
      enforcePlanInvariance: true,
      standardNewsBlackoutMin: 15,
      majorNewsBlackoutMin: 60,
      entryRules: [
        'Market is not ranging, and not in a pullback against 4H HTF bias',
        'Entry POI is a valid FVG / IFVG / Order Block / Flip Zone (Breaker)',
        'POI is confirmed by S.Z / D.Z confluence and above-average volume',
        'A liquidity sweep has occurred at/near the POI (prior highs/lows)',
        'Market Structure Shift (MSS) confirmed on LTF (1m / 5m)',
        'Setup falls within active Kill Zone window',
        'No high-impact news blackout active for either currency in pair',
        'Resulting structural Risk-to-Reward (RR) meets minimum plan target',
      ],
    },
  },
  {
    id: 'trend_following',
    name: 'Trend Following Preset',
    description: 'Momentum continuation entries on moving-average or structure pullbacks.',
    config: {
      planTitle: 'Trend Continuation Plan',
      thesis:
        'Capture sustained directional moves by trading pullbacks in established trends with clear swing structure and defined invalidation levels.',
      minTargetRR: 2.0,
      minRiskPercent: 0.5,
      maxRiskPercent: 1.0,
      banRevengeTrading: true,
      enforcePlanInvariance: true,
      standardNewsBlackoutMin: 15,
      majorNewsBlackoutMin: 60,
      entryRules: [
        'Higher-timeframe trend displays clear HH/HL or LH/LL structure',
        'Price aligns above/below key moving average filter',
        'Pullback reaches dynamic support/resistance or prior breakout zone',
        'Momentum continuation candle confirms buyers/sellers stepping in',
        'Stop-loss placed behind the recent pullback swing extreme',
        'Projected Risk-to-Reward meets minimum 1:2 target',
      ],
    },
  },
  {
    id: 'breakout',
    name: 'Breakout / Momentum Preset',
    description: 'Session range or consolidation breakout entries with volume confirmation.',
    config: {
      planTitle: 'Range Breakout & Retest Plan',
      thesis:
        'Participate in volatility expansion after clean candle closes beyond key consolidation boundaries backed by momentum or retest confirmation.',
      minTargetRR: 2.5,
      minRiskPercent: 0.5,
      maxRiskPercent: 1.0,
      banRevengeTrading: true,
      enforcePlanInvariance: true,
      standardNewsBlackoutMin: 15,
      majorNewsBlackoutMin: 60,
      entryRules: [
        'Clear consolidation range or session high/low is defined beforehand',
        'Decisive candle close occurs outside the range boundary',
        'Volume or volatility expansion confirms genuine breakout momentum',
        'Retest holds broken boundary as new support or resistance (if applicable)',
        'No imminent high-impact news event invalidating risk parameters',
        'Projected Risk-to-Reward meets minimum 1:2.5 target',
      ],
    },
  },
  {
    id: 'mean_reversion',
    name: 'Mean Reversion Preset',
    description: 'Fade overextended moves at range extremes back toward equilibrium.',
    config: {
      planTitle: 'Mean Reversion Plan',
      thesis:
        'Identify statistically stretched moves into outer range extremes with exhaustion signals and target return to equilibrium.',
      minTargetRR: 1.5,
      minRiskPercent: 0.5,
      maxRiskPercent: 1.0,
      banRevengeTrading: true,
      enforcePlanInvariance: true,
      standardNewsBlackoutMin: 15,
      majorNewsBlackoutMin: 60,
      entryRules: [
        'Market is range-bound or clearly overextended away from mean',
        'Price tags outer volatility band or major multi-touch extreme',
        'Momentum exhaustion or oscillator divergence confirmed',
        'Reversal candle closes back inside the range boundary',
        'Target set conservatively at midpoint / equilibrium level',
      ],
    },
  },
];
