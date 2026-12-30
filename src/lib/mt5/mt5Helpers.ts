import type { Mt5ConfigPublic, Mt5OrderSubmitInput } from '../../types/mt5';
import type { Trade } from '../../types/trade';

export const DEFAULT_MT5_MAGIC_NUMBER = 20261230;

export function normalizeMt5Symbol(
  pair: string,
  suffix = '',
  overrides?: Record<string, string>
): string {
  const raw = String(pair || '').trim();
  if (!raw) return '';

  const upperRaw = raw.toUpperCase();
  if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) {
      if (k.trim().toUpperCase() === upperRaw && String(v || '').trim()) {
        return String(v).trim();
      }
      if (k.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === upperRaw.replace(/[^A-Za-z0-9]/g, '') && String(v || '').trim()) {
        return String(v).trim();
      }
    }
  }

  const base = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const cleanSuffix = String(suffix || '').trim();
  if (!cleanSuffix) return base;
  return base.endsWith(cleanSuffix) ? base : `${base}${cleanSuffix}`;
}

export interface Mt5LotSizeInput {
  pair: string;
  accountBalance: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number;
  minLot?: number;
  maxLot?: number;
  lotStep?: number;
}

/**
 * Estimates standard MT5 lot size using contract pip/point values.
 * Note: For non-USD quote FX pairs (e.g. USD/JPY, USD/CAD), uses entry price approximation.
 */
export function calculateMt5LotSize(input: Mt5LotSizeInput): number {
  const {
    pair,
    accountBalance,
    riskPercent,
    entryPrice,
    stopLossPrice,
    minLot = 0.01,
    maxLot = 50,
    lotStep = 0.01,
  } = input;

  const slDistance = Math.abs(Number(entryPrice) - Number(stopLossPrice));
  if (
    !Number.isFinite(accountBalance) ||
    accountBalance <= 0 ||
    !Number.isFinite(riskPercent) ||
    riskPercent <= 0 ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(slDistance) ||
    slDistance <= 0
  ) {
    return minLot;
  }

  const riskUSD = accountBalance * (riskPercent / 100);
  const symbol = pair.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

  let lossPerStandardLot = 0;

  if (symbol.startsWith('XAU')) {
    // 1 standard lot = 100 troy oz -> $1 move = $100 per lot
    lossPerStandardLot = slDistance * 100;
  } else if (symbol.startsWith('XAG')) {
    // 1 standard lot = 5,000 oz -> $1 move = $5,000 per lot
    lossPerStandardLot = slDistance * 5000;
  } else if (
    symbol.includes('US30') ||
    symbol.includes('NAS100') ||
    symbol.includes('USTEC') ||
    symbol.includes('SPX500') ||
    symbol.includes('US500') ||
    symbol.includes('GER40') ||
    symbol.includes('DAX')
  ) {
    // Typical CFD contract size 1.0 -> $1 point move = $1 per lot
    lossPerStandardLot = slDistance * 1;
  } else if (symbol.endsWith('USD') && symbol.length === 6) {
    // Direct quote (EURUSD, GBPUSD, AUDUSD, NZDUSD): 100,000 units
    lossPerStandardLot = slDistance * 100_000;
  } else if (symbol.startsWith('USD') && symbol.length === 6) {
    // Indirect quote (USDJPY, USDCAD, USDCHF): convert quote currency back via entry price
    lossPerStandardLot = (slDistance * 100_000) / entryPrice;
  } else if (symbol.endsWith('JPY')) {
    // Rough cross-JPY approximation assuming ~150 USDJPY when live conversion isn't passed
    lossPerStandardLot = (slDistance * 100_000) / 150;
  } else {
    // Conservative standard FX contract fallback
    lossPerStandardLot = slDistance * 100_000;
  }

  if (!Number.isFinite(lossPerStandardLot) || lossPerStandardLot <= 0) {
    return minLot;
  }

  const rawLots = riskUSD / lossPerStandardLot;
  const safeStep = Number.isFinite(lotStep) && lotStep > 0 ? lotStep : 0.01;
  const stepped = Math.floor(rawLots / safeStep + 1e-9) * safeStep;
  const clamped = Math.min(maxLot, Math.max(minLot, stepped));
  const decimals = safeStep >= 1 ? 0 : Math.min(4, String(safeStep).split('.')[1]?.length || 2);
  return Number(clamped.toFixed(decimals));
}

/**
 * Generates an MT5-safe ASCII comment (max 31 chars, matching MT5 terminal limit).
 */
export function buildMt5TradeComment(tradeId: string): string {
  const clean = String(tradeId || '')
    .replace(/^tr-scout-test-/, '')
    .replace(/^tr-/, '')
    .replace(/[^A-Za-z0-9_-]/g, '');
  return `ODIN:${clean}`.slice(0, 31);
}

/**
 * Extracts the Scout tradeId snippet from an MT5 order comment (`ODIN:<shortId>`).
 */
export function matchTradeByMt5Comment<T extends Pick<Trade, 'id' | 'mt5Execution'>>(
  trades: T[],
  comment: string | undefined | null,
  ticket?: string | null,
  positionId?: string | null
): T | undefined {
  const cleanTicket = ticket ? String(ticket).trim() : '';
  const cleanPosId = positionId ? String(positionId).trim() : '';
  const cleanComment = String(comment || '').trim();

  for (const t of trades) {
    const exec = t.mt5Execution;
    if (cleanTicket && exec?.ticket && exec.ticket === cleanTicket) return t;
    if (cleanPosId && exec?.positionId && exec.positionId === cleanPosId) return t;
    if (cleanComment && exec?.comment && exec.comment === cleanComment) return t;
    if (cleanComment && buildMt5TradeComment(t.id) === cleanComment) return t;
  }
  return undefined;
}

export function validateMt5OrderGeometry(input: {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
}): { ok: boolean; error?: string } {
  const { direction, entryPrice, stopLossPrice, takeProfitPrice } = input;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return { ok: false, error: 'Entry price must be a positive number.' };
  }
  if (!Number.isFinite(stopLossPrice) || stopLossPrice <= 0) {
    return { ok: false, error: 'Stop loss price must be a positive number.' };
  }
  if (!Number.isFinite(takeProfitPrice) || takeProfitPrice <= 0) {
    return { ok: false, error: 'Take profit price must be a positive number.' };
  }
  if (direction === 'BUY') {
    if (stopLossPrice >= entryPrice) {
      return { ok: false, error: 'BUY order stop loss must be below entry price.' };
    }
    if (takeProfitPrice <= entryPrice) {
      return { ok: false, error: 'BUY order take profit must be above entry price.' };
    }
  } else {
    if (stopLossPrice <= entryPrice) {
      return { ok: false, error: 'SELL order stop loss must be above entry price.' };
    }
    if (takeProfitPrice >= entryPrice) {
      return { ok: false, error: 'SELL order take profit must be below entry price.' };
    }
  }
  return { ok: true };
}

export function buildMt5OrderSubmitInputFromTrade(
  trade: Trade,
  accountBalance?: number
): Mt5OrderSubmitInput {
  return {
    tradeId: trade.id,
    pair: trade.pair,
    direction: trade.direction,
    entryPrice: trade.entryPrice,
    stopLossPrice: trade.stopLossPrice,
    takeProfitPrice: trade.takeProfitPrice,
    riskPercent: trade.riskPercentage,
    accountBalance:
      typeof accountBalance === 'number' && Number.isFinite(accountBalance) && accountBalance > 0
        ? accountBalance
        : trade.accountEquity,
    comment: buildMt5TradeComment(trade.id),
  };
}

export interface Mt5EaTemplateOptions {
  baseUrl: string;
  symbolSuffix?: string;
  magicNumber?: number;
  pollIntervalSec?: number;
  maxSlippagePoints?: number;
}

/**
 * Generates a self-contained, compile-ready MQL5 Expert Advisor (`ODIN_Scout_Bridge.mq5`).
 * The Bridge Token input is intentionally left blank so credentials are never embedded in downloaded files.
 */
export function generateMt5BridgeEaSource(options: Mt5EaTemplateOptions): string {
  const safeBaseUrl = String(options.baseUrl || 'https://your-odin-server.example.com')
    .trim()
    .replace(/\/+$/, '')
    .replace(/"/g, '');
  const safeSuffix = String(options.symbolSuffix || '').trim().replace(/"/g, '');
  const magic =
    Number.isInteger(options.magicNumber) && (options.magicNumber as number) > 0
      ? options.magicNumber
      : DEFAULT_MT5_MAGIC_NUMBER;
  const pollSec =
    Number.isInteger(options.pollIntervalSec) && (options.pollIntervalSec as number) >= 2
      ? Math.min(120, options.pollIntervalSec as number)
      : 5;
  const slippage =
    Number.isInteger(options.maxSlippagePoints) && (options.maxSlippagePoints as number) >= 1
      ? Math.min(500, options.maxSlippagePoints as number)
      : 30;

  return `//+------------------------------------------------------------------+
//|                                            ODIN_Scout_Bridge.mq5 |
//|                     Self-Hosted ODIN Scout Lab -> MT5 Demo Bridge|
//|                                  DEMO ACCOUNTS ONLY (SAFEGUARDED)|
//+------------------------------------------------------------------+
#property copyright "ODIN Trading System"
#property version   "1.00"
#property strict

#include <Trade\\Trade.mqh>

//--- User Inputs (paste your Bridge Token privately inside MT5, never share it)
input string OdinBaseUrl       = "${safeBaseUrl}"; // ODIN server origin (add this URL to MT5 WebRequest allowlist)
input string BridgeToken       = "";              // Paste token generated in ODIN -> Scout Lab -> MT5 Demo
input int    PollIntervalSec   = ${pollSec};      // Poll interval in seconds (2-120)
input ulong  MagicNumber       = ${magic};        // Magic number identifying Scout Lab trades
input int    MaxSlippagePoints = ${slippage};     // Max deviation points for market orders
input string SymbolSuffix      = "${safeSuffix}"; // Optional broker symbol suffix (e.g. m, .pro, .raw)
input bool   EnableExecution   = true;            // Set false for read-only account/position sync

CTrade g_trade;
int    g_lastDealLookbackHours = 72;

//+------------------------------------------------------------------+
//| Helper: Enforce Demo-Only Safety Lock                            |
//+------------------------------------------------------------------+
bool IsDemoAccount()
{
   return (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
}

//+------------------------------------------------------------------+
//| Helper: Escape string for safe JSON output                       |
//+------------------------------------------------------------------+
string JsonEscape(string val)
{
   StringReplace(val, "\\\\", "\\\\\\\\");
   StringReplace(val, "\\"", "\\\\\\"");
   StringReplace(val, "\\r", " ");
   StringReplace(val, "\\n", " ");
   return val;
}

//+------------------------------------------------------------------+
//| Helper: Extract JSON string field from a flat JSON object slice  |
//+------------------------------------------------------------------+
string JsonGetString(const string json, const string key)
{
   string pattern = "\\"" + key + "\\":\\"";
   int start = StringFind(json, pattern);
   if(start < 0) return "";
   start += StringLen(pattern);
   int end = StringFind(json, "\\"", start);
   if(end < 0) return "";
   return StringSubstr(json, start, end - start);
}

//+------------------------------------------------------------------+
//| Helper: Extract JSON numeric field from a flat JSON object slice |
//+------------------------------------------------------------------+
double JsonGetDouble(const string json, const string key)
{
   string pattern = "\\"" + key + "\\":";
   int start = StringFind(json, pattern);
   if(start < 0) return 0.0;
   start += StringLen(pattern);
   int len = StringLen(json);
   int end = start;
   while(end < len)
   {
      ushort ch = StringGetCharacter(json, end);
      if((ch >= '0' && ch <= '9') || ch == '.' || ch == '-' || ch == '+' || ch == 'e' || ch == 'E')
         end++;
      else
         break;
   }
   if(end == start) return 0.0;
   return StringToDouble(StringSubstr(json, start, end - start));
}

//+------------------------------------------------------------------+
//| Helper: Resolve broker symbol with optional suffix               |
//+------------------------------------------------------------------+
string ResolveSymbol(const string rawSymbol)
{
   string sym = rawSymbol;
   if(SymbolSelect(sym, true)) return sym;
   if(StringLen(SymbolSuffix) > 0 && StringFind(sym, SymbolSuffix) < 0)
   {
      string withSuffix = sym + SymbolSuffix;
      if(SymbolSelect(withSuffix, true)) return withSuffix;
   }
   return sym;
}

//+------------------------------------------------------------------+
//| Helper: Pick valid filling mode for symbol                       |
//+------------------------------------------------------------------+
void ConfigureFillingMode(const string symbol)
{
   long filling = SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((filling & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK)
      g_trade.SetTypeFilling(ORDER_FILLING_FOK);
   else if((filling & SYMBOL_FILLING_IOC) == SYMBOL_FILLING_IOC)
      g_trade.SetTypeFilling(ORDER_FILLING_IOC);
   else
      g_trade.SetTypeFilling(ORDER_FILLING_RETURN);
}

//+------------------------------------------------------------------+
//| Helper: Check if a position/order with same comment exists       |
//+------------------------------------------------------------------+
bool HasMatchingComment(const string comment)
{
   if(StringLen(comment) == 0) return false;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket > 0 && PositionSelectByTicket(ticket))
      {
         if((ulong)PositionGetInteger(POSITION_MAGIC) == MagicNumber &&
            PositionGetString(POSITION_COMMENT) == comment)
            return true;
      }
   }
   return false;
}

//+------------------------------------------------------------------+
//| Helper: Normalize lot size to broker step/min/max                |
//+------------------------------------------------------------------+
double NormalizeLots(const string symbol, double rawLots)
{
   double minLot  = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double maxLot  = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double lotStep = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   if(lotStep <= 0.0) lotStep = 0.01;
   double lots = MathFloor(rawLots / lotStep) * lotStep;
   if(lots < minLot) lots = minLot;
   if(lots > maxLot) lots = maxLot;
   return NormalizeDouble(lots, 2);
}

//+------------------------------------------------------------------+
//| Build Account, Open Positions & Recent Closed Deals JSON         |
//+------------------------------------------------------------------+
string BuildReportJson(const string receiptsJson)
{
   string modeStr = IsDemoAccount() ? "DEMO" : "REAL";
   string accJson = StringFormat(
      "{\\"login\\":\\"%I64d\\",\\"broker\\":\\"%s\\",\\"server\\":\\"%s\\",\\"currency\\":\\"%s\\",\\"tradeMode\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"margin\\":%.2f,\\"freeMargin\\":%.2f,\\"leverage\\":%I64d,\\"tradeAllowed\\":%s}",
      AccountInfoInteger(ACCOUNT_LOGIN),
      JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
      JsonEscape(AccountInfoString(ACCOUNT_SERVER)),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)),
      modeStr,
      AccountInfoDouble(ACCOUNT_BALANCE),
      AccountInfoDouble(ACCOUNT_EQUITY),
      AccountInfoDouble(ACCOUNT_MARGIN),
      AccountInfoDouble(ACCOUNT_MARGIN_FREE),
      AccountInfoInteger(ACCOUNT_LEVERAGE),
      AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) ? "true" : "false"
   );

   string posJson = "[";
   bool firstPos = true;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !PositionSelectByTicket(ticket)) continue;
      if((ulong)PositionGetInteger(POSITION_MAGIC) != MagicNumber) continue;

      if(!firstPos) posJson += ",";
      firstPos = false;

      string dir = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      string sym = PositionGetString(POSITION_SYMBOL);
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      datetime ot = (datetime)PositionGetInteger(POSITION_TIME);

      posJson += StringFormat(
         "{\\"positionId\\":\\"%I64d\\",\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"direction\\":\\"%s\\",\\"volume\\":%.2f,\\"openPrice\\":%s,\\"currentPrice\\":%s,\\"stopLoss\\":%s,\\"takeProfit\\":%s,\\"profit\\":%.2f,\\"swap\\":%.2f,\\"commission\\":0,\\"comment\\":\\"%s\\",\\"magic\\":%I64u,\\"openTime\\":\\"%s\\"}",
         PositionGetInteger(POSITION_IDENTIFIER),
         ticket,
         JsonEscape(sym),
         dir,
         PositionGetDouble(POSITION_VOLUME),
         DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), digits),
         DoubleToString(PositionGetDouble(POSITION_PRICE_CURRENT), digits),
         DoubleToString(PositionGetDouble(POSITION_SL), digits),
         DoubleToString(PositionGetDouble(POSITION_TP), digits),
         PositionGetDouble(POSITION_PROFIT),
         PositionGetDouble(POSITION_SWAP),
         JsonEscape(PositionGetString(POSITION_COMMENT)),
         (ulong)PositionGetInteger(POSITION_MAGIC),
         TimeToString(ot, TIME_DATE|TIME_SECONDS)
      );
   }
   posJson += "]";

   string dealsJson = "[";
   bool firstDeal = true;
   datetime fromTime = TimeCurrent() - (g_lastDealLookbackHours * 3600);
   if(HistorySelect(fromTime, TimeCurrent() + 60))
   {
      int total = HistoryDealsTotal();
      int count = 0;
      for(int j = total - 1; j >= 0 && count < 50; j--)
      {
         ulong dTicket = HistoryDealGetTicket(j);
         if(dTicket == 0) continue;
         if((ulong)HistoryDealGetInteger(dTicket, DEAL_MAGIC) != MagicNumber) continue;
         long entry = HistoryDealGetInteger(dTicket, DEAL_ENTRY);
         if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY) continue;

         if(!firstDeal) dealsJson += ",";
         firstDeal = false;
         count++;

         string dSym = HistoryDealGetString(dTicket, DEAL_SYMBOL);
         int dDigits = (int)SymbolInfoInteger(dSym, SYMBOL_DIGITS);
         // Exit deal type is opposite of original position direction
         string dDir = (HistoryDealGetInteger(dTicket, DEAL_TYPE) == DEAL_TYPE_SELL) ? "BUY" : "SELL";
         datetime dt = (datetime)HistoryDealGetInteger(dTicket, DEAL_TIME);

         dealsJson += StringFormat(
            "{\\"dealId\\":\\"%I64u\\",\\"positionId\\":\\"%I64d\\",\\"orderId\\":\\"%I64d\\",\\"symbol\\":\\"%s\\",\\"direction\\":\\"%s\\",\\"volume\\":%.2f,\\"closePrice\\":%s,\\"profit\\":%.2f,\\"swap\\":%.2f,\\"commission\\":%.2f,\\"comment\\":\\"%s\\",\\"closeTime\\":\\"%s\\"}",
            dTicket,
            HistoryDealGetInteger(dTicket, DEAL_POSITION_ID),
            HistoryDealGetInteger(dTicket, DEAL_ORDER),
            JsonEscape(dSym),
            dDir,
            HistoryDealGetDouble(dTicket, DEAL_VOLUME),
            DoubleToString(HistoryDealGetDouble(dTicket, DEAL_PRICE), dDigits),
            HistoryDealGetDouble(dTicket, DEAL_PROFIT),
            HistoryDealGetDouble(dTicket, DEAL_SWAP),
            HistoryDealGetDouble(dTicket, DEAL_COMMISSION),
            JsonEscape(HistoryDealGetString(dTicket, DEAL_COMMENT)),
            TimeToString(dt, TIME_DATE|TIME_SECONDS)
         );
      }
   }
   dealsJson += "]";

   return "{\\"account\\":" + accJson + ",\\"positions\\":" + posJson + ",\\"deals\\":" + dealsJson + ",\\"receipts\\":" + receiptsJson + "}";
}

//+------------------------------------------------------------------+
//| Execute queued orders parsed from /api/mt5/ea/poll               |
//+------------------------------------------------------------------+
string ProcessOrdersFromPollResponse(const string resp)
{
   int ordersIdx = StringFind(resp, "\\"orders\\":[");
   if(ordersIdx < 0) return "[]";
   int arrStart = ordersIdx + StringLen("\\"orders\\":[");
   int arrEnd = StringFind(resp, "]", arrStart);
   if(arrEnd <= arrStart) return "[]";

   string arrBody = StringSubstr(resp, arrStart, arrEnd - arrStart);
   string receipts = "[";
   bool firstReceipt = true;

   int cursor = 0;
   while(cursor < StringLen(arrBody))
   {
      int objStart = StringFind(arrBody, "{", cursor);
      if(objStart < 0) break;
      int objEnd = StringFind(arrBody, "}", objStart);
      if(objEnd < 0) break;

      string obj = StringSubstr(arrBody, objStart, objEnd - objStart + 1);
      cursor = objEnd + 1;

      string orderId   = JsonGetString(obj, "id");
      string tradeId   = JsonGetString(obj, "tradeId");
      string rawSymbol = JsonGetString(obj, "symbol");
      string direction = JsonGetString(obj, "direction");
      string comment   = JsonGetString(obj, "comment");
      double volume    = JsonGetDouble(obj, "volume");
      double sl        = JsonGetDouble(obj, "stopLoss");
      double tp        = JsonGetDouble(obj, "takeProfit");

      if(StringLen(orderId) == 0 || StringLen(rawSymbol) == 0) continue;

      if(!firstReceipt) receipts += ",";
      firstReceipt = false;

      if(!EnableExecution)
      {
         receipts += StringFormat("{\\"id\\":\\"%s\\",\\"tradeId\\":\\"%s\\",\\"status\\":\\"FAILED\\",\\"error\\":\\"EnableExecution is false in EA inputs\\"}", JsonEscape(orderId), JsonEscape(tradeId));
         continue;
      }

      if(HasMatchingComment(comment))
      {
         receipts += StringFormat("{\\"id\\":\\"%s\\",\\"tradeId\\":\\"%s\\",\\"status\\":\\"EXECUTED\\",\\"error\\":\\"Already open with matching comment\\"}", JsonEscape(orderId), JsonEscape(tradeId));
         continue;
      }

      string symbol = ResolveSymbol(rawSymbol);
      if(!SymbolSelect(symbol, true))
      {
         receipts += StringFormat("{\\"id\\":\\"%s\\",\\"tradeId\\":\\"%s\\",\\"status\\":\\"FAILED\\",\\"error\\":\\"Symbol not found: %s\\"}", JsonEscape(orderId), JsonEscape(tradeId), JsonEscape(symbol));
         continue;
      }

      int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
      double normSl = NormalizeDouble(sl, digits);
      double normTp = NormalizeDouble(tp, digits);
      double normVol = NormalizeLots(symbol, volume);

      ConfigureFillingMode(symbol);
      g_trade.SetExpertMagicNumber(MagicNumber);
      g_trade.SetDeviationInPoints(MaxSlippagePoints);

      bool ok = false;
      if(direction == "BUY")
         ok = g_trade.Buy(normVol, symbol, 0.0, normSl, normTp, comment);
      else if(direction == "SELL")
         ok = g_trade.Sell(normVol, symbol, 0.0, normSl, normTp, comment);

      if(ok)
      {
         ulong resOrder = g_trade.ResultOrder();
         ulong resDeal  = g_trade.ResultDeal();
         double resPrice = g_trade.ResultPrice();
         Print("[ODIN] Executed ", direction, " ", symbol, " ", normVol, " lots | ticket=", resOrder);
         receipts += StringFormat(
            "{\\"id\\":\\"%s\\",\\"tradeId\\":\\"%s\\",\\"status\\":\\"EXECUTED\\",\\"orderId\\":\\"%I64u\\",\\"ticket\\":\\"%I64u\\",\\"positionId\\":\\"%I64u\\",\\"executedPrice\\":%s}",
            JsonEscape(orderId),
            JsonEscape(tradeId),
            resOrder,
            resDeal > 0 ? resDeal : resOrder,
            resOrder,
            DoubleToString(resPrice, digits)
         );
      }
      else
      {
         string errMsg = g_trade.ResultRetcodeDescription();
         Print("[ODIN] Execution failed for ", symbol, ": ", errMsg);
         receipts += StringFormat(
            "{\\"id\\":\\"%s\\",\\"tradeId\\":\\"%s\\",\\"status\\":\\"FAILED\\",\\"error\\":\\"%s\\"}",
            JsonEscape(orderId),
            JsonEscape(tradeId),
            JsonEscape(errMsg)
         );
      }
   }

   receipts += "]";
   return receipts;
}

//+------------------------------------------------------------------+
//| Poll ODIN & report account state                                 |
//+------------------------------------------------------------------+
void SyncWithOdin()
{
   if(StringLen(BridgeToken) < 16)
   {
      Comment("ODIN Scout Bridge: Paste your BridgeToken in EA Inputs.");
      return;
   }
   if(!IsDemoAccount())
   {
      Comment("ODIN Scout Bridge BLOCKED: Demo accounts only (ACCOUNT_TRADE_MODE_DEMO).");
      return;
   }

   string cleanBase = OdinBaseUrl;
   while(StringLen(cleanBase) > 0 && StringSubstr(cleanBase, StringLen(cleanBase) - 1, 1) == "/")
      cleanBase = StringSubstr(cleanBase, 0, StringLen(cleanBase) - 1);

   string headers = "Authorization: Bearer " + BridgeToken + "\\r\\n"
                  + "X-MT5-Trade-Mode: DEMO\\r\\n"
                  + "Content-Type: application/json\\r\\n";

   // 1. Poll pending Scout Lab orders
   char emptyBody[];
   char pollResult[];
   string pollHeaders;
   string pollUrl = cleanBase + "/api/mt5/ea/poll";
   int pollCode = WebRequest("GET", pollUrl, headers, 10000, emptyBody, pollResult, pollHeaders);
   string receiptsJson = "[]";

   if(pollCode == 200)
   {
      string respText = CharArrayToString(pollResult, 0, WHOLE_ARRAY, CP_UTF8);
      receiptsJson = ProcessOrdersFromPollResponse(respText);
      Comment("ODIN Scout Bridge: CONNECTED (DEMO) | Last sync: " + TimeToString(TimeLocal(), TIME_SECONDS));
   }
   else
   {
      Comment(StringFormat("ODIN Scout Bridge: Poll HTTP %d (verify URL allowlist & token)", pollCode));
      return;
   }

   // 2. Report live DEMO account info, positions, closed deals & execution receipts
   string bodyStr = BuildReportJson(receiptsJson);
   char postData[];
   StringToCharArray(bodyStr, postData, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(postData, MathMax(0, ArraySize(postData) - 1));

   char reportResult[];
   string reportHeaders;
   string reportUrl = cleanBase + "/api/mt5/ea/report";
   WebRequest("POST", reportUrl, headers, 10000, postData, reportResult, reportHeaders);
}

//+------------------------------------------------------------------+
//| Expert lifecycle                                                 |
//+------------------------------------------------------------------+
int OnInit()
{
   if(!IsDemoAccount())
   {
      Alert("ODIN Scout Bridge is locked to DEMO accounts only. Detaching.");
      return(INIT_FAILED);
   }
   int safeSec = MathMax(2, MathMin(120, PollIntervalSec));
   EventSetTimer(safeSec);
   SyncWithOdin();
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
}

void OnTimer()
{
   SyncWithOdin();
}
//+------------------------------------------------------------------+
`;
}

export function isMt5BridgeConnected(params: {
  mode: Mt5ConfigPublic['mode'];
  enabled: boolean;
  lastHeartbeatAt: number | null;
  nowMs?: number;
}): boolean {
  if (!params.enabled || params.mode === 'NONE') return false;
  if (!params.lastHeartbeatAt) return false;
  const now = params.nowMs ?? Date.now();
  // EA polls every ~5s, MetaApi sync updates heartbeat on test/sync/dispatch
  const maxStaleMs = params.mode === 'EA_BRIDGE' ? 45_000 : 15 * 60_000;
  return now - params.lastHeartbeatAt <= maxStaleMs;
}
