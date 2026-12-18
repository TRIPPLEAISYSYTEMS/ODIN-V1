import React, { useState, useEffect } from 'react';
import { isLondonKillZone, checkNewsBlackout } from '../data/newsEvents';
import {
  formatClockInTimezone,
  formatSessionWindowInTimezone,
  formatUtcHHMMInTimezone,
  NAIROBI_TIMEZONE,
} from '../lib/tradingDay';
import { useTrading } from '../context/TradingContext';
import { Clock, AlertTriangle, ShieldCheck, CalendarOff } from 'lucide-react';

export const KillZoneBar: React.FC = () => {
  const { metrics, selectedPair, settings, calendarEvents, calendarConfigured, setActiveTab } = useTrading();
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const utcHours = String(currentTime.getUTCHours()).padStart(2, '0');
  const utcMins = String(currentTime.getUTCMinutes()).padStart(2, '0');
  const utcTimeStr = `${utcHours}:${utcMins}`;
  const utcDateStr = currentTime.toISOString().split('T')[0];

  const nairobiClock = formatClockInTimezone(currentTime, NAIROBI_TIMEZONE);
  const sessionWindowEAT = formatSessionWindowInTimezone(
    settings.sessionStartUTC,
    settings.sessionEndUTC,
    NAIROBI_TIMEZONE,
    currentTime
  );
  const rolloverHour = String(settings.rolloverHourUTC ?? 0).padStart(2, '0');
  const rolloverEAT = formatUtcHHMMInTimezone(`${rolloverHour}:00`, NAIROBI_TIMEZONE, currentTime);

  const killZoneStatus = isLondonKillZone(
    currentTime,
    settings.sessionStartUTC,
    settings.sessionEndUTC,
    settings.sessionName
  );

  const pairCurrencies = selectedPair.split('/');
  const hasCalendarSource = calendarConfigured || calendarEvents.length > 0;
  const blackoutCheck = hasCalendarSource
    ? checkNewsBlackout(utcTimeStr, pairCurrencies, calendarEvents, utcDateStr)
    : { isBlackout: false, activeEvents: [], reason: undefined };

  return (
    <div className="relative z-20 bg-black/25 backdrop-blur-2xl border-b border-white/10 px-3 sm:px-6 py-1.5 sm:py-2 text-[11px] sm:text-xs flex items-center justify-between gap-3 sm:gap-4 overflow-x-auto no-scrollbar whitespace-nowrap md:flex-wrap text-slate-400">
      {/* Time & Session Status */}
      <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
        <div
          className="flex items-center gap-1.5 font-mono text-slate-300 shrink-0"
          title="Africa/Nairobi (UTC+3)"
        >
          <Clock aria-hidden="true" className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Nairobi</span>
          <span className="font-semibold text-white tracking-wider tabular-nums">
            {nairobiClock.fullTimeStr}
          </span>
          <span className="text-slate-400">{nairobiClock.shortLabel}</span>
        </div>

        <span
          aria-label={`Session status: ${killZoneStatus.isActive ? 'Active' : 'Inactive'}`}
          className={`font-mono text-[11px] sm:text-xs font-bold tracking-wider px-2 py-0.5 rounded border shrink-0 ${
            killZoneStatus.isActive
              ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
              : 'text-slate-300 border-white/15 bg-white/[0.04]'
          }`}
        >
          {killZoneStatus.isActive ? 'ACTIVE' : 'INACTIVE'}
        </span>

        <span aria-hidden="true" className="text-slate-400">·</span>

        <div className="font-mono text-[11px] text-slate-300 shrink-0 tabular-nums">
          {sessionWindowEAT}
        </div>

        <span aria-hidden="true" className="text-slate-400">·</span>

        <div className="font-mono text-[11px] text-slate-300 shrink-0 tabular-nums">
          Rollover {rolloverEAT} {nairobiClock.shortLabel}
        </div>
      </div>

      {/* Daily Hard Gates & News Status */}
      <div className="flex items-center gap-4 sm:gap-5 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-slate-400">Today:</span>
          <span
            className={`font-mono tabular-nums ${
              metrics.todayTradesCount >= settings.maxDailyTrades ? 'text-rose-400 font-bold' : 'text-slate-300'
            }`}
          >
            {metrics.todayTradesCount}/{settings.maxDailyTrades} Trades
          </span>
          <span aria-hidden="true" className="text-slate-400">|</span>
          <span
            className={`font-mono tabular-nums ${
              metrics.todayLossCount >= settings.maxDailyLosses ? 'text-rose-400 font-bold' : 'text-slate-300'
            }`}
          >
            {metrics.todayLossCount}/{settings.maxDailyLosses} Losses
          </span>
        </div>

        <span aria-hidden="true" className="text-slate-400">·</span>

        {!hasCalendarSource ? (
          <button
            type="button"
            onClick={() => setActiveTab('news_ai')}
            title="Open live TradingView Economic Calendar in Market News Wire"
            className="flex items-center gap-1.5 text-slate-300 hover:text-amber-300 shrink-0 cursor-pointer transition-colors"
          >
            <CalendarOff aria-hidden="true" className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Calendar Not Configured ({selectedPair})</span>
          </button>
        ) : blackoutCheck.isBlackout ? (
          <div className="flex items-center gap-1.5 text-amber-300 font-medium bg-amber-500/15 px-2.5 py-1 rounded-xl border border-amber-500/30 backdrop-blur-md shrink-0">
            <AlertTriangle aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
            <span>Blackout Alert: {blackoutCheck.reason}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-slate-300 shrink-0">
            <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>News Gate Clear ({selectedPair})</span>
          </div>
        )}
      </div>
    </div>
  );
};
