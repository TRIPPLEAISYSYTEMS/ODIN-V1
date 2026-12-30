import type { ScoutTimeframePreset } from '../../types/scout';
import { DEFAULT_MT5_MAGIC_NUMBER } from './mt5Helpers';

export interface ScoutMt5BotConfig {
  pairs: string[];
  symbolSuffix: string;
  timeframePreset: ScoutTimeframePreset;
  riskPercent: number;
  targetRR: number;
  minConfluences: number;
  minFvgAtr: number;
  minImpulseAtr: number;
  recencyBars: number;
  cooldownMinutes: number;
  maxOpenPositions: number;
  maxPositionsPerSymbol: number;
  maxDailyTrades: number;
  maxSpreadPoints: number;
  maxSlippagePoints: number;
  moveToBEAtR: number;
  useFvg: boolean;
  useOrderBlock: boolean;
  useMss: boolean;
  useLiquiditySweep: boolean;
  requireDiscountPremium: boolean;
  requireKillZone: boolean;
  drawMarkups: boolean;
  saveCsvLog: boolean;
  demoOnlyLock: boolean;
  magicNumber: number;
  allowMultiSymbol: boolean;
}

export const DEFAULT_SCOUT_MT5_BOT_CONFIG: ScoutMt5BotConfig = {
  pairs: ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD'],
  symbolSuffix: '',
  timeframePreset: '1h/5m',
  riskPercent: 1.0,
  targetRR: 2.0,
  minConfluences: 2,
  minFvgAtr: 0.2,
  minImpulseAtr: 1.15,
  recencyBars: 18,
  cooldownMinutes: 60,
  maxOpenPositions: 5,
  maxPositionsPerSymbol: 1,
  maxDailyTrades: 6,
  maxSpreadPoints: 35,
  maxSlippagePoints: 30,
  moveToBEAtR: 0,
  useFvg: true,
  useOrderBlock: true,
  useMss: true,
  useLiquiditySweep: true,
  requireDiscountPremium: true,
  requireKillZone: false,
  drawMarkups: true,
  saveCsvLog: true,
  demoOnlyLock: true,
  magicNumber: DEFAULT_MT5_MAGIC_NUMBER,
  allowMultiSymbol: true,
};

function resolveMt5TimeframeEnums(preset: ScoutTimeframePreset): {
  htfEnum: string;
  ltfEnum: string;
  label: string;
} {
  switch (preset) {
    case '4h/15m':
      return { htfEnum: 'PERIOD_H4', ltfEnum: 'PERIOD_M15', label: 'H4 -> M15' };
    case '15m/1m':
      return { htfEnum: 'PERIOD_M15', ltfEnum: 'PERIOD_M1', label: 'M15 -> M1' };
    case '1h/5m':
    default:
      return { htfEnum: 'PERIOD_H1', ltfEnum: 'PERIOD_M5', label: 'H1 -> M5' };
  }
}

function cleanSymbolList(pairs: string[]): string {
  const cleaned = pairs
    .map((p) => String(p || '').replace(/[^A-Za-z0-9._-]/g, '').toUpperCase())
    .filter(Boolean);
  return cleaned.length > 0 ? Array.from(new Set(cleaned)).join(',') : 'EURUSD,GBPUSD,USDJPY,XAUUSD';
}

function sanitizeMqlString(val: string): string {
  return String(val || '').replace(/[\r\n"]/g, '').trim();
}

function boolLiteral(val: boolean): string {
  return val ? 'true' : 'false';
}

/**
 * Generates a 100% standalone, compile-ready MQL5 Expert Advisor (`ODIN_Scout_Bot.mq5`)
 * that mirrors ODIN's real ICT/SMC Scout engine directly inside MetaTrader 5.
 * Works offline from ODIN with zero external API keys, tokens, or WebRequest setup.
 */
export function generateStandaloneScoutMt5Bot(
  partial?: Partial<ScoutMt5BotConfig>
): string {
  const cfg: ScoutMt5BotConfig = { ...DEFAULT_SCOUT_MT5_BOT_CONFIG, ...(partial || {}) };
  const tf = resolveMt5TimeframeEnums(cfg.timeframePreset);
  const symbolCsv = cleanSymbolList(cfg.pairs);
  const suffix = sanitizeMqlString(cfg.symbolSuffix);
  const riskPct = Math.min(10, Math.max(0.05, Number(cfg.riskPercent) || 1.0)).toFixed(2);
  const targetRR = Math.min(10, Math.max(1.0, Number(cfg.targetRR) || 2.0)).toFixed(2);
  const minFvgAtr = Math.min(3, Math.max(0.05, Number(cfg.minFvgAtr) || 0.2)).toFixed(2);
  const minImpulseAtr = Math.min(5, Math.max(0.3, Number(cfg.minImpulseAtr) || 1.15)).toFixed(2);
  const minConf = Math.min(6, Math.max(1, Math.round(Number(cfg.minConfluences) || 2)));
  const recency = Math.min(60, Math.max(4, Math.round(Number(cfg.recencyBars) || 18)));
  const cooldownMin = Math.min(1440, Math.max(1, Math.round(Number(cfg.cooldownMinutes) || 60)));
  const maxOpen = Math.min(50, Math.max(1, Math.round(Number(cfg.maxOpenPositions) || 5)));
  const maxPerSym = Math.min(10, Math.max(1, Math.round(Number(cfg.maxPositionsPerSymbol) || 1)));
  const maxDaily = Math.min(100, Math.max(1, Math.round(Number(cfg.maxDailyTrades) || 6)));
  const maxSpread = Math.min(500, Math.max(1, Math.round(Number(cfg.maxSpreadPoints) || 35)));
  const slippage = Math.min(500, Math.max(1, Math.round(Number(cfg.maxSlippagePoints) || 30)));
  const moveBE = Math.min(5, Math.max(0, Number(cfg.moveToBEAtR) || 0)).toFixed(2);
  const magic =
    Number.isInteger(cfg.magicNumber) && cfg.magicNumber > 0
      ? cfg.magicNumber
      : DEFAULT_MT5_MAGIC_NUMBER;

  return `//+------------------------------------------------------------------+
//|                                               ODIN_Scout_Bot.mq5 |
//|           Standalone MT5 ICT/SMC Auto-Trading Bot (ODIN Scout)   |
//|   Runs 100% inside MT5 — Zero API keys, zero bridge required.    |
//|   Preset: ${tf.label}                                            |
//+------------------------------------------------------------------+
#property copyright "ODIN Trading System"
#property version   "1.00"
#property strict

#include <Trade\\Trade.mqh>

//--- Safety & Mode
input bool           DemoOnlyLock         = ${boolLiteral(cfg.demoOnlyLock)};     // Block live/real accounts (STRONGLY RECOMMENDED)
input ulong          MagicNumber          = ${magic};                             // Unique ID for Scout Bot trades
input bool           ScanMultipleSymbols  = ${boolLiteral(cfg.allowMultiSymbol)}; // True = scan WatchlistPairs; False = current chart only
input string         WatchlistPairs       = "${symbolCsv}";                       // Comma-separated base symbols
input string         SymbolSuffix         = "${suffix}";                          // Optional broker suffix (e.g. m, .pro, .raw)

//--- Timeframes (${tf.label})
input ENUM_TIMEFRAMES HtfTimeframe        = ${tf.htfEnum};                        // Higher Timeframe (bias & range)
input ENUM_TIMEFRAMES LtfTimeframe        = ${tf.ltfEnum};                        // Lower Timeframe (entry triggers)

//--- Risk & Execution
input double         RiskPercent          = ${riskPct};                           // Risk % per trade (calculated from live broker tick value)
input double         TargetRR             = ${targetRR};                          // Take-Profit Risk:Reward target
input int            MaxOpenPositions     = ${maxOpen};                           // Max simultaneous open bot positions
input int            MaxPerSymbol         = ${maxPerSym};                         // Max open positions per pair
input int            MaxDailyTrades       = ${maxDaily};                          // Max new trades per UTC day
input int            CooldownMinutes      = ${cooldownMin};                       // Cooldown per pair after opening a trade
input int            MaxSpreadPoints      = ${maxSpread};                         // Skip trade if spread exceeds points
input int            MaxSlippagePoints    = ${slippage};                          // Max execution deviation points
input double         MoveToBEAtR          = ${moveBE};                            // Move SL to Entry at +X R (0 = disabled)

//--- Scout ICT / SMC Detectors
input int            MinConfluences       = ${minConf};                           // Minimum aligned signals required to trade
input double         MinFvgAtr            = ${minFvgAtr};                         // Minimum FVG gap height (x ATR14)
input double         MinImpulseAtr        = ${minImpulseAtr};                     // Minimum Order Block displacement (x ATR14)
input int            RecencyBars          = ${recency};                           // How recent LTF trigger must be (closed bars)
input bool           UseFVG               = ${boolLiteral(cfg.useFvg)};           // Enable Fair Value Gap detector
input bool           UseOrderBlock        = ${boolLiteral(cfg.useOrderBlock)};    // Enable Order Block detector
input bool           UseMSS               = ${boolLiteral(cfg.useMss)};           // Enable Market Structure Shift detector
input bool           UseLiquiditySweep    = ${boolLiteral(cfg.useLiquiditySweep)};// Enable Liquidity Sweep detector
input bool           RequireDiscountPrem  = ${boolLiteral(cfg.requireDiscountPremium)}; // Buy in Discount (<=50%), Sell in Premium (>=50%)
input bool           RequireKillZone      = ${boolLiteral(cfg.requireKillZone)};  // Restrict to London (06-09 UTC) & NY (12-16 UTC)

//--- Visuals & Logging
input bool           DrawMarkupsOnChart   = ${boolLiteral(cfg.drawMarkups)};      // Draw SH/SL, 0/0.5/1 Fib box & active POI on chart
input bool           SaveCsvTradeLog      = ${boolLiteral(cfg.saveCsvLog)};       // Log every trade to MQL5/Files/ODIN_Scout_Bot_Trades.csv

//--- Internal Structs
struct SignalInfo
{
   bool     found;
   int      dir;          // +1 = BUY, -1 = SELL
   double   zoneTop;
   double   zoneBottom;
   string   poiLabel;
   int      barShift;     // closed bar shift where detected (1 = latest closed)
   datetime barTime;
   int      confluences;
   string   summary;
};

struct SymbolState
{
   string   symbol;
   datetime lastLtfBarTime;
   datetime lastTradeTime;
};

CTrade      g_trade;
SymbolState g_symbols[];
int         g_dailyTradeCount = 0;
int         g_lastUtcDay      = -1;
ulong       g_anchorMicros    = 0;
datetime    g_anchorGmt       = 0;
const string CSV_FILE_NAME    = "ODIN_Scout_Bot_Trades.csv";
const string OBJ_PREFIX       = "ODIN_SCB_";

//+------------------------------------------------------------------+
//| Format UTC timestamp with microsecond precision                  |
//+------------------------------------------------------------------+
string FormatUtcMicros()
{
   datetime nowGmt = TimeGMT();
   ulong nowMicros = GetMicrosecondCount();
   if(g_anchorGmt == 0)
   {
      g_anchorGmt    = nowGmt;
      g_anchorMicros = nowMicros;
   }
   ulong elapsedMicros = (nowMicros >= g_anchorMicros) ? (nowMicros - g_anchorMicros) : 0;
   datetime calcSec    = g_anchorGmt + (datetime)(elapsedMicros / 1000000);
   long fracMicros     = (long)(elapsedMicros % 1000000);
   // Resync anchor if wall clock drifted > 1s from monotonic elapsed time
   if(MathAbs((double)(nowGmt - calcSec)) > 1.0)
   {
      g_anchorGmt    = nowGmt;
      g_anchorMicros = nowMicros;
      calcSec        = nowGmt;
      fracMicros     = 0;
   }
   return StringFormat("%s.%06dZ", TimeToString(calcSec, TIME_DATE | TIME_SECONDS), (int)fracMicros);
}

//+------------------------------------------------------------------+
//| Check Demo Account Lock                                          |
//+------------------------------------------------------------------+
bool IsAllowedAccount()
{
   if(!DemoOnlyLock) return true;
   return (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
}

//+------------------------------------------------------------------+
//| Resolve symbol with broker suffix                                |
//+------------------------------------------------------------------+
string ResolveBrokerSymbol(string baseSym)
{
   StringTrimLeft(baseSym);
   StringTrimRight(baseSym);
   if(StringLen(baseSym) == 0) return "";
   if(SymbolSelect(baseSym, true)) return baseSym;
   if(StringLen(SymbolSuffix) > 0 && StringFind(baseSym, SymbolSuffix) < 0)
   {
      string cand = baseSym + SymbolSuffix;
      if(SymbolSelect(cand, true)) return cand;
   }
   return "";
}

//+------------------------------------------------------------------+
//| Initialize symbol watchlist                                      |
//+------------------------------------------------------------------+
void InitSymbols()
{
   ArrayResize(g_symbols, 0);
   if(!ScanMultipleSymbols)
   {
      ArrayResize(g_symbols, 1);
      g_symbols[0].symbol = _Symbol;
      g_symbols[0].lastLtfBarTime = 0;
      g_symbols[0].lastTradeTime = 0;
      return;
   }

   string parts[];
   int n = StringSplit(WatchlistPairs, ',', parts);
   for(int i = 0; i < n; i++)
   {
      string resolved = ResolveBrokerSymbol(parts[i]);
      if(StringLen(resolved) == 0) continue;

      bool exists = false;
      for(int j = 0; j < ArraySize(g_symbols); j++)
         if(g_symbols[j].symbol == resolved) { exists = true; break; }
      if(exists) continue;

      int idx = ArraySize(g_symbols);
      ArrayResize(g_symbols, idx + 1);
      g_symbols[idx].symbol = resolved;
      g_symbols[idx].lastLtfBarTime = 0;
      g_symbols[idx].lastTradeTime = 0;
   }

   if(ArraySize(g_symbols) == 0)
   {
      ArrayResize(g_symbols, 1);
      g_symbols[0].symbol = _Symbol;
      g_symbols[0].lastLtfBarTime = 0;
      g_symbols[0].lastTradeTime = 0;
   }
}

//+------------------------------------------------------------------+
//| Check Kill Zone (UTC): London 06-09 or NY 12-16                  |
//+------------------------------------------------------------------+
bool IsInKillZoneUtc()
{
   if(!RequireKillZone) return true;
   MqlDateTime dt;
   TimeGMT(dt);
   int h = dt.hour;
   return ((h >= 6 && h < 9) || (h >= 12 && h < 16));
}

//+------------------------------------------------------------------+
//| Reset daily counter on new UTC day                               |
//+------------------------------------------------------------------+
void RefreshUtcDayCounter()
{
   MqlDateTime dt;
   TimeGMT(dt);
   int key = dt.year * 1000 + dt.day_of_year;
   if(key != g_lastUtcDay)
   {
      g_lastUtcDay = key;
      g_dailyTradeCount = 0;
   }
}

//+------------------------------------------------------------------+
//| Select valid filling mode for symbol                             |
//+------------------------------------------------------------------+
void SetSymbolFilling(const string sym)
{
   long filling = SymbolInfoInteger(sym, SYMBOL_FILLING_MODE);
   if((filling & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK)
      g_trade.SetTypeFilling(ORDER_FILLING_FOK);
   else if((filling & SYMBOL_FILLING_IOC) == SYMBOL_FILLING_IOC)
      g_trade.SetTypeFilling(ORDER_FILLING_IOC);
   else
      g_trade.SetTypeFilling(ORDER_FILLING_RETURN);
}

//+------------------------------------------------------------------+
//| Calculate ATR(period) on closed bars                             |
//+------------------------------------------------------------------+
double GetAtr(const string sym, const ENUM_TIMEFRAMES tf, const int period = 14)
{
   int h = iATR(sym, tf, period);
   if(h == INVALID_HANDLE) return 0.0;
   double buf[];
   ArraySetAsSeries(buf, true);
   double val = 0.0;
   if(CopyBuffer(h, 0, 1, 1, buf) == 1) val = buf[0];
   IndicatorRelease(h);
   return val;
}

//+------------------------------------------------------------------+
//| Calculate EMA(50) slope bias on HTF closed bars (+1/-1/0)        |
//+------------------------------------------------------------------+
int GetHtfTrendBias(const string sym, double &outEma)
{
   outEma = 0.0;
   int h = iMA(sym, HtfTimeframe, 50, 0, MODE_EMA, PRICE_CLOSE);
   if(h == INVALID_HANDLE) return 0;
   double emaBuf[];
   ArraySetAsSeries(emaBuf, true);
   if(CopyBuffer(h, 0, 1, 5, emaBuf) < 5)
   {
      IndicatorRelease(h);
      return 0;
   }
   IndicatorRelease(h);

   double close1 = iClose(sym, HtfTimeframe, 1);
   double ema1   = emaBuf[0];
   double ema4   = emaBuf[3];
   outEma = ema1;

   if(close1 > ema1 && ema1 >= ema4) return 1;
   if(close1 < ema1 && ema1 <= ema4) return -1;
   return 0;
}

//+------------------------------------------------------------------+
//| Fractal swing high/low check (left=2, right=2) on copied rates   |
//+------------------------------------------------------------------+
bool IsSwingHigh(const MqlRates &rates[], const int idx, const int total)
{
   if(idx < 2 || idx + 2 >= total) return false;
   double h = rates[idx].high;
   return (h > rates[idx - 1].high && h > rates[idx - 2].high &&
           h >= rates[idx + 1].high && h >= rates[idx + 2].high);
}

bool IsSwingLow(const MqlRates &rates[], const int idx, const int total)
{
   if(idx < 2 || idx + 2 >= total) return false;
   double l = rates[idx].low;
   return (l < rates[idx - 1].low && l < rates[idx - 2].low &&
           l <= rates[idx + 1].low && l <= rates[idx + 2].low);
}

//+------------------------------------------------------------------+
//| Detect HTF MSS on closed bars (+1 bull, -1 bear, 0 none)         |
//+------------------------------------------------------------------+
int DetectMss(const MqlRates &rates[], const int total, const int maxShift)
{
   double lastSwHigh = 0.0;
   double lastSwLow  = 0.0;
   int lastMssDir = 0;

   // Series array: index 0 is newest closed bar (shift 1). Walk oldest -> newest.
   for(int i = total - 3; i >= 0; i--)
   {
      if(IsSwingHigh(rates, i, total)) lastSwHigh = rates[i].high;
      if(IsSwingLow(rates, i, total))  lastSwLow  = rates[i].low;

      if(i <= maxShift)
      {
         if(lastSwHigh > 0.0 && rates[i].close > lastSwHigh && rates[i + 1].close <= lastSwHigh)
            lastMssDir = 1;
         else if(lastSwLow > 0.0 && rates[i].close < lastSwLow && rates[i + 1].close >= lastSwLow)
            lastMssDir = -1;
      }
   }
   return lastMssDir;
}

//+------------------------------------------------------------------+
//| Detect fresh Fair Value Gap (3-candle imbalance >= MinFvgAtr*ATR)|
//+------------------------------------------------------------------+
bool DetectRecentFvg(const MqlRates &rates[], const int total, const int dir, const double atr,
                     double &outTop, double &outBottom, int &outShift, datetime &outTime)
{
   if(atr <= 0.0) return false;
   double minGap = atr * MinFvgAtr;
   int limit = MathMin(RecencyBars, total - 4);

   for(int i = 0; i < limit; i++)
   {
      // Series: i = candle 3 (newest), i+1 = displacement candle, i+2 = candle 1 (oldest)
      if(dir == 1 && rates[i].low > rates[i + 2].high)
      {
         double gap = rates[i].low - rates[i + 2].high;
         if(gap >= minGap)
         {
            // Verify not fully mitigated below distal edge by newer closed bars
            bool mitigated = false;
            for(int k = i - 1; k >= 0; k--)
               if(rates[k].close < rates[i + 2].high) { mitigated = true; break; }
            if(!mitigated)
            {
               outTop = rates[i].low;
               outBottom = rates[i + 2].high;
               outShift = i + 1;
               outTime = rates[i].time;
               return true;
            }
         }
      }
      else if(dir == -1 && rates[i].high < rates[i + 2].low)
      {
         double gap = rates[i + 2].low - rates[i].high;
         if(gap >= minGap)
         {
            bool mitigated = false;
            for(int k = i - 1; k >= 0; k--)
               if(rates[k].close > rates[i + 2].low) { mitigated = true; break; }
            if(!mitigated)
            {
               outTop = rates[i + 2].low;
               outBottom = rates[i].high;
               outShift = i + 1;
               outTime = rates[i].time;
               return true;
            }
         }
      }
   }
   return false;
}

//+------------------------------------------------------------------+
//| Detect fresh Order Block (opposing candle before displacement)   |
//+------------------------------------------------------------------+
bool DetectRecentOrderBlock(const MqlRates &rates[], const int total, const int dir, const double atr,
                            double &outTop, double &outBottom, int &outShift, datetime &outTime)
{
   if(atr <= 0.0) return false;
   double minImp = atr * MinImpulseAtr;
   int limit = MathMin(RecencyBars, total - 4);

   for(int i = 1; i < limit; i++)
   {
      double dispBody = MathAbs(rates[i - 1].close - rates[i - 1].open);
      if(dir == 1)
      {
         // Bearish candle followed by strong bullish displacement
         bool isOpposing = (rates[i].close < rates[i].open);
         bool isBullImp  = (rates[i - 1].close > rates[i - 1].open && dispBody >= minImp && rates[i - 1].close > rates[i].high);
         if(isOpposing && isBullImp)
         {
            bool mitigated = false;
            for(int k = i - 2; k >= 0; k--)
               if(rates[k].close < rates[i].low) { mitigated = true; break; }
            if(!mitigated)
            {
               outTop = rates[i].high;
               outBottom = rates[i].low;
               outShift = i + 1;
               outTime = rates[i].time;
               return true;
            }
         }
      }
      else if(dir == -1)
      {
         // Bullish candle followed by strong bearish displacement
         bool isOpposing = (rates[i].close > rates[i].open);
         bool isBearImp  = (rates[i - 1].close < rates[i - 1].open && dispBody >= minImp && rates[i - 1].close < rates[i].low);
         if(isOpposing && isBearImp)
         {
            bool mitigated = false;
            for(int k = i - 2; k >= 0; k--)
               if(rates[k].close > rates[i].high) { mitigated = true; break; }
            if(!mitigated)
            {
               outTop = rates[i].high;
               outBottom = rates[i].low;
               outShift = i + 1;
               outTime = rates[i].time;
               return true;
            }
         }
      }
   }
   return false;
}

//+------------------------------------------------------------------+
//| Detect causal Liquidity Sweep (wick beyond prior swing + reclaim)|
//+------------------------------------------------------------------+
bool DetectRecentSweep(const MqlRates &rates[], const int total, const int dir,
                       double &outLevel, int &outShift, datetime &outTime)
{
   int limit = MathMin(RecencyBars, total - 8);
   double lastHigh = 0.0;
   double lastLow  = 0.0;

   for(int i = total - 3; i >= 0; i--)
   {
      if(IsSwingHigh(rates, i, total)) lastHigh = rates[i].high;
      if(IsSwingLow(rates, i, total))  lastLow  = rates[i].low;

      if(i < limit)
      {
         if(dir == 1 && lastLow > 0.0 && rates[i].low < lastLow && rates[i].close > lastLow)
         {
            outLevel = lastLow;
            outShift = i + 1;
            outTime = rates[i].time;
            return true;
         }
         if(dir == -1 && lastHigh > 0.0 && rates[i].high > lastHigh && rates[i].close < lastHigh)
         {
            outLevel = lastHigh;
            outShift = i + 1;
            outTime = rates[i].time;
            return true;
         }
      }
   }
   return false;
}

//+------------------------------------------------------------------+
//| Compute 60-bar Swing High / Low equilibrium                      |
//+------------------------------------------------------------------+
void GetRangeEquilibrium(const MqlRates &rates[], const int total,
                         double &outHigh, datetime &outHighTime,
                         double &outLow, datetime &outLowTime, double &outEq)
{
   int win = MathMin(60, total);
   outHigh = rates[0].high;
   outLow  = rates[0].low;
   outHighTime = rates[0].time;
   outLowTime  = rates[0].time;

   for(int i = 1; i < win; i++)
   {
      if(rates[i].high > outHigh) { outHigh = rates[i].high; outHighTime = rates[i].time; }
      if(rates[i].low  < outLow)  { outLow  = rates[i].low;  outLowTime  = rates[i].time; }
   }
   outEq = (outHigh + outLow) * 0.5;
}

//+------------------------------------------------------------------+
//| Draw ODIN-style Swing High/Low, 0/0.5/1 Fib Box & POI on chart   |
//+------------------------------------------------------------------+
void DrawScoutMarkups(const string sym, const SignalInfo &sig,
                      const double swHigh, const datetime swHighTime,
                      const double swLow, const datetime swLowTime,
                      const double eq)
{
   if(!DrawMarkupsOnChart || sym != _Symbol) return;
   ObjectsDeleteAll(0, OBJ_PREFIX);

   datetime tLeft  = MathMin(swHighTime, swLowTime);
   datetime tRight = iTime(sym, LtfTimeframe, 0) + PeriodSeconds(LtfTimeframe) * 12;

   // Diagonal dashed grey trendline connecting Swing High <-> Swing Low
   ObjectCreate(0, OBJ_PREFIX + "FIB_TL", OBJ_TREND, 0, swHighTime, swHigh, swLowTime, swLow);
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_TL", OBJPROP_COLOR, clrSilver);
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_TL", OBJPROP_STYLE, STYLE_DOT);
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_TL", OBJPROP_RAY_RIGHT, false);

   // Subtle translucent green box bounded to [tLeft, tRight]
   ObjectCreate(0, OBJ_PREFIX + "FIB_BOX", OBJ_RECTANGLE, 0, tLeft, swHigh, tRight, swLow);
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_BOX", OBJPROP_COLOR, C'34,197,94');
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_BOX", OBJPROP_FILL, true);
   ObjectSetInteger(0, OBJ_PREFIX + "FIB_BOX", OBJPROP_BACK, true);

   // Solid 0, 0.5, 1 horizontal levels bounded to [tLeft, tRight]
   string names[3]  = { "LVL_1", "LVL_05", "LVL_0" };
   double prices[3] = { swHigh, eq, swLow };
   color  colors[3] = { clrSilver, C'34,197,94', clrSilver };
   for(int i = 0; i < 3; i++)
   {
      string n = OBJ_PREFIX + names[i];
      ObjectCreate(0, n, OBJ_TREND, 0, tLeft, prices[i], tRight, prices[i]);
      ObjectSetInteger(0, n, OBJPROP_COLOR, colors[i]);
      ObjectSetInteger(0, n, OBJPROP_WIDTH, 1);
      ObjectSetInteger(0, n, OBJPROP_STYLE, STYLE_SOLID);
      ObjectSetInteger(0, n, OBJPROP_RAY_RIGHT, false);
   }

   // Active Entry POI Box (FVG / Order Block)
   if(sig.found && sig.zoneTop > sig.zoneBottom)
   {
      string pn = OBJ_PREFIX + "POI";
      ObjectCreate(0, pn, OBJ_RECTANGLE, 0, sig.barTime, sig.zoneTop, tRight, sig.zoneBottom);
      ObjectSetInteger(0, pn, OBJPROP_COLOR, sig.dir == 1 ? clrMediumSeaGreen : clrCrimson);
      ObjectSetInteger(0, pn, OBJPROP_FILL, true);
      ObjectSetInteger(0, pn, OBJPROP_BACK, true);
   }
   ChartRedraw(0);
}

//+------------------------------------------------------------------+
//| Exact Risk % Lot Size via live broker tick value/size            |
//+------------------------------------------------------------------+
double CalcRiskLots(const string sym, const double slDistance)
{
   double minLot  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double maxLot  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   double lotStep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(lotStep <= 0.0) lotStep = 0.01;
   if(slDistance <= 0.0) return minLot;

   double balance   = AccountInfoDouble(ACCOUNT_BALANCE);
   double riskMoney = balance * (RiskPercent / 100.0);
   double tickValue = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE);
   double tickSize  = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
   if(tickValue <= 0.0 || tickSize <= 0.0) return minLot;

   double lossPerLot = (slDistance / tickSize) * tickValue;
   if(lossPerLot <= 0.0) return minLot;

   double rawLots = riskMoney / lossPerLot;
   double lots = MathFloor((rawLots / lotStep) + 1e-9) * lotStep;
   if(lots < minLot) lots = minLot;
   if(lots > maxLot) lots = maxLot;
   return NormalizeDouble(lots, 2);
}

//+------------------------------------------------------------------+
//| Count open positions managed by this bot                         |
//+------------------------------------------------------------------+
int CountBotPositions(const string filterSym = "")
{
   int count = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !PositionSelectByTicket(ticket)) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;
      if(StringLen(filterSym) > 0 && PositionGetString(POSITION_SYMBOL) != filterSym) continue;
      count++;
   }
   return count;
}

//+------------------------------------------------------------------+
//| Append executed trade record to CSV log                          |
//+------------------------------------------------------------------+
void LogTradeCsv(const string sym, const string dirStr, const double lots,
                 const double entry, const double sl, const double tp,
                 const ulong ticket, const string summary)
{
   if(!SaveCsvTradeLog) return;
   bool exists = FileIsExist(CSV_FILE_NAME);
   int fh = FileOpen(CSV_FILE_NAME, FILE_READ | FILE_WRITE | FILE_CSV | FILE_ANSI, ',');
   if(fh == INVALID_HANDLE) return;
   if(!exists)
      FileWrite(fh, "TimeUTC_Micros", "Symbol", "Direction", "Lots", "Entry", "SL", "TP", "Ticket", "Confluences");
   else
      FileSeek(fh, 0, SEEK_END);

   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   FileWrite(fh,
             FormatUtcMicros(),
             sym,
             dirStr,
             DoubleToString(lots, 2),
             DoubleToString(entry, digits),
             DoubleToString(sl, digits),
             DoubleToString(tp, digits),
             IntegerToString(ticket),
             summary);
   FileClose(fh);
}

//+------------------------------------------------------------------+
//| Move open Scout positions to Breakeven at +MoveToBEAtR           |
//+------------------------------------------------------------------+
void ManageOpenPositions()
{
   if(MoveToBEAtR <= 0.0) return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !PositionSelectByTicket(ticket)) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;

      string sym   = PositionGetString(POSITION_SYMBOL);
      long   type  = PositionGetInteger(POSITION_TYPE);
      double open  = PositionGetDouble(POSITION_PRICE_OPEN);
      double sl    = PositionGetDouble(POSITION_SL);
      double tp    = PositionGetDouble(POSITION_TP);
      double cur   = PositionGetDouble(POSITION_PRICE_CURRENT);
      int    digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);

      double riskDist = MathAbs(open - sl);
      if(riskDist <= 0.0) continue;

      if(type == POSITION_TYPE_BUY && sl < open && cur >= open + riskDist * MoveToBEAtR)
      {
         g_trade.PositionModify(ticket, NormalizeDouble(open, digits), tp);
         Print("[ODIN Scout Bot] Moved BUY ", sym, " #", ticket, " to Breakeven");
      }
      else if(type == POSITION_TYPE_SELL && sl > open && cur <= open - riskDist * MoveToBEAtR)
      {
         g_trade.PositionModify(ticket, NormalizeDouble(open, digits), tp);
         Print("[ODIN Scout Bot] Moved SELL ", sym, " #", ticket, " to Breakeven");
      }
   }
}

//+------------------------------------------------------------------+
//| Evaluate one symbol using ODIN Scout ICT/SMC logic               |
//+------------------------------------------------------------------+
void EvaluateSymbol(SymbolState &st)
{
   string sym = st.symbol;
   datetime latestClosedTime = iTime(sym, LtfTimeframe, 1);
   if(latestClosedTime <= 0 || latestClosedTime == st.lastLtfBarTime) return;
   st.lastLtfBarTime = latestClosedTime;

   // Spread & risk limits
   long spread = SymbolInfoInteger(sym, SYMBOL_SPREAD);
   if(spread > MaxSpreadPoints) return;
   if(!IsInKillZoneUtc()) return;
   if(g_dailyTradeCount >= MaxDailyTrades) return;
   if(CountBotPositions() >= MaxOpenPositions) return;
   if(CountBotPositions(sym) >= MaxPerSymbol) return;
   if(st.lastTradeTime > 0 && (TimeCurrent() - st.lastTradeTime) < (CooldownMinutes * 60)) return;

   // Fetch closed HTF & LTF rates
   MqlRates htfRates[];
   MqlRates ltfRates[];
   ArraySetAsSeries(htfRates, true);
   ArraySetAsSeries(ltfRates, true);
   int htfCount = CopyRates(sym, HtfTimeframe, 1, 100, htfRates);
   int ltfCount = CopyRates(sym, LtfTimeframe, 1, 120, ltfRates);
   if(htfCount < 60 || ltfCount < 60) return;

   double htfEma = 0.0;
   int htfBias = GetHtfTrendBias(sym, htfEma);
   int htfMss  = UseMSS ? DetectMss(htfRates, htfCount, 12) : 0;

   // Determine directional bias (prefer EMA trend; fall back to HTF MSS)
   int targetDir = (htfBias != 0) ? htfBias : htfMss;
   if(targetDir == 0) return;

   double atr = GetAtr(sym, LtfTimeframe, 14);
   if(atr <= 0.0) return;

   double swHigh, swLow, eq;
   datetime swHighTime, swLowTime;
   GetRangeEquilibrium(ltfRates, ltfCount, swHigh, swHighTime, swLow, swLowTime, eq);

   double lastClose = ltfRates[0].close;
   bool inRightZone = (targetDir == 1) ? (lastClose <= eq) : (lastClose >= eq);
   if(RequireDiscountPrem && !inRightZone) return;

   // Collect LTF ICT/SMC confluences
   SignalInfo sig;
   sig.found = false;
   sig.dir = targetDir;
   sig.zoneTop = 0.0;
   sig.zoneBottom = 0.0;
   sig.poiLabel = "";
   sig.barShift = 1;
   sig.barTime = ltfRates[0].time;
   sig.confluences = 0;
   sig.summary = "";

   if(htfBias == targetDir) { sig.confluences++; sig.summary += "HTF_EMA+"; }
   if(UseMSS && htfMss == targetDir) { sig.confluences++; sig.summary += "HTF_MSS+"; }
   if(inRightZone) { sig.confluences++; sig.summary += (targetDir == 1 ? "DISCOUNT+" : "PREMIUM+"); }

   double zTop, zBot, swLvl;
   int zShift;
   datetime zTime;

   if(UseFVG && DetectRecentFvg(ltfRates, ltfCount, targetDir, atr, zTop, zBot, zShift, zTime))
   {
      sig.confluences++;
      sig.summary += "FVG+";
      sig.zoneTop = zTop;
      sig.zoneBottom = zBot;
      sig.poiLabel = "FVG";
      sig.barShift = zShift;
      sig.barTime = zTime;
      sig.found = true;
   }

   if(UseOrderBlock && DetectRecentOrderBlock(ltfRates, ltfCount, targetDir, atr, zTop, zBot, zShift, zTime))
   {
      sig.confluences++;
      sig.summary += "OB+";
      if(!sig.found)
      {
         sig.zoneTop = zTop;
         sig.zoneBottom = zBot;
         sig.poiLabel = "OB";
         sig.barShift = zShift;
         sig.barTime = zTime;
         sig.found = true;
      }
   }

   if(UseMSS && DetectMss(ltfRates, ltfCount, RecencyBars) == targetDir)
   {
      sig.confluences++;
      sig.summary += "LTF_MSS+";
   }

   if(UseLiquiditySweep && DetectRecentSweep(ltfRates, ltfCount, targetDir, swLvl, zShift, zTime))
   {
      sig.confluences++;
      sig.summary += "SWEEP+";
      if(!sig.found)
      {
         sig.zoneTop = lastClose + atr * 0.25;
         sig.zoneBottom = lastClose - atr * 0.25;
         sig.poiLabel = "SWEEP";
         sig.barShift = zShift;
         sig.barTime = zTime;
         sig.found = true;
      }
   }

   if(!sig.found || sig.confluences < MinConfluences) return;

   DrawScoutMarkups(sym, sig, swHigh, swHighTime, swLow, swLowTime, eq);

   // Build Scout Entry / SL / TP geometry (distal edge +/- 0.25 ATR, min risk 0.4 ATR)
   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   double entryPrice = (targetDir == 1)
      ? SymbolInfoDouble(sym, SYMBOL_ASK)
      : SymbolInfoDouble(sym, SYMBOL_BID);
   double buffer = atr * 0.25;
   double slPrice = (targetDir == 1)
      ? MathMin(sig.zoneBottom, entryPrice - atr * 0.6) - buffer
      : MathMax(sig.zoneTop, entryPrice + atr * 0.6) + buffer;

   double minRisk = atr * 0.4;
   double stopsLevel = SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(sym, SYMBOL_POINT);
   double risk = MathMax(MathAbs(entryPrice - slPrice), MathMax(minRisk, stopsLevel * 1.2));

   slPrice = NormalizeDouble(targetDir == 1 ? entryPrice - risk : entryPrice + risk, digits);
   double tpPrice = NormalizeDouble(targetDir == 1 ? entryPrice + risk * TargetRR : entryPrice - risk * TargetRR, digits);
   double lots = CalcRiskLots(sym, risk);

   string comment = StringSubstr("ODIN_SC:" + sig.poiLabel, 0, 31);
   SetSymbolFilling(sym);
   g_trade.SetExpertMagicNumber(MagicNumber);
   g_trade.SetDeviationInPoints(MaxSlippagePoints);

   if(!IsAllowedAccount())
   {
      Print("[ODIN Scout Bot] BLOCKED: DemoOnlyLock enabled.");
      return;
   }

   bool ok = (targetDir == 1)
      ? g_trade.Buy(lots, sym, 0.0, slPrice, tpPrice, comment)
      : g_trade.Sell(lots, sym, 0.0, slPrice, tpPrice, comment);

   if(ok)
   {
      ulong ticket = g_trade.ResultOrder();
      st.lastTradeTime = TimeCurrent();
      g_dailyTradeCount++;
      string dirStr = (targetDir == 1) ? "BUY" : "SELL";
      Print("[ODIN Scout Bot] OPENED ", dirStr, " ", sym, " ", lots, " lots | SL ", slPrice, " TP ", tpPrice, " | ", sig.summary);
      LogTradeCsv(sym, dirStr, lots, entryPrice, slPrice, tpPrice, ticket, sig.summary);
   }
   else
   {
      Print("[ODIN Scout Bot] Order failed on ", sym, ": ", g_trade.ResultRetcodeDescription());
   }
}

//+------------------------------------------------------------------+
//| Expert Lifecycle                                                 |
//+------------------------------------------------------------------+
int OnInit()
{
   if(!IsAllowedAccount())
   {
      Alert("ODIN Scout Bot: DemoOnlyLock blocked this non-DEMO account.");
      return(INIT_FAILED);
   }
   g_anchorGmt    = TimeGMT();
   g_anchorMicros = GetMicrosecondCount();
   InitSymbols();
   EventSetTimer(15);
   Comment(StringFormat("ODIN Scout Bot ACTIVE (%s) | Pairs: %d | Risk: %.2f%% | RR: 1:%.1f | %s",
                        "${tf.label}", ArraySize(g_symbols), RiskPercent, TargetRR,
                        DemoOnlyLock ? "DEMO LOCK ON" : "DEMO LOCK OFF"));
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}

void OnTick()
{
   if(!IsAllowedAccount()) return;
   RefreshUtcDayCounter();
   ManageOpenPositions();
   for(int i = 0; i < ArraySize(g_symbols); i++)
      EvaluateSymbol(g_symbols[i]);
}

void OnTimer()
{
   if(!IsAllowedAccount()) return;
   RefreshUtcDayCounter();
   ManageOpenPositions();
   for(int i = 0; i < ArraySize(g_symbols); i++)
      EvaluateSymbol(g_symbols[i]);
}
//+------------------------------------------------------------------+
`;
}
