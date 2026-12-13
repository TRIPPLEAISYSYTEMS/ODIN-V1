import React, { useState, useEffect } from 'react';
import { isLondonKillZone, checkNewsBlackout } from '../data/newsEvents';
import { formatClockInTimezone } from '../lib/tradingDay';
import { useTrading } from '../context/TradingContext';
import { Clock, AlertTriangle, ShieldCheck, Zap, CalendarOff } from 'lucide-react';

export const KillZoneBar: React.FC = () => {
  const { metrics, selectedPair, settings, calendarEvents, calendarConfigured } = useTrading();
  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const utcHours = String(currentTime.getUTCHours()).padStart(2, '0');
  const utcMins = String(currentTime.getUTCMinutes()).padStart(2, '0');
  const utcSecs = String(currentTime.getUTCSeconds()).padStart(2, '0');
  const utcTimeStr = `${utcHours}:${utcMins}`;
  const utcDateStr = currentTime.toISOString().split('T')[0];

  const localClock = formatClockInTimezone(currentTime, settings.timezone || 'Africa/Nairobi');
  const rolloverHour = String(settings.rolloverHourUTC ?? 0).padStart(2, '0');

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
    <div className="relative z-20 bg-black/25 backdrop-blur-2xl border-b border-white/10 px-3 sm:px-6 py-2 text-xs flex items-center justify-between gap-4 overflow-x-auto scroll-strip whitespace-nowrap md:flex-wrap text-slate-400">
      {/* Time & Session Clocks */}
      <div className="flex items-center gap-3 sm:gap-4 shrink-0">
        <div className="flex items-center gap-1.5 font-mono text-slate-300 shrink-0">
          <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>UTC</span>
          <span className="font-semibold text-white tracking-wider tabular-nums">
            {utcHours}:{utcMins}:{utcSecs}
          </span>
        </div>

        <span className="text-slate-700">·</span>

        <div className="flex items-center gap-1.5 font-mono text-slate-300 shrink-0">
          <span>{localClock.timezoneLabel}</span>
          <span className="font-semibold text-slate-200 tracking-wider tabular-nums">
            {localClock.timeStr}
          </span>
        </div>

        <span className="text-slate-700">·</span>

        <div className="font-mono text-[11px] text-slate-400 shrink-0">
          Rollover {rolloverHour}:00 UTC
        </div>

        <span className="text-slate-700">·</span>

        {/* User Session Kill Zone Status */}
        <div className="flex items-center gap-1.5 font-mono text-xs shrink-0">
          <span
            className={`inline-block w-2 h-2 rounded-full ${
              killZoneStatus.isActive ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.8)]' : 'bg-slate-600'
            }`}
          />
          <span className="text-slate-300 font-semibold">{settings.sessionName}:</span>
          <span
            className={`font-bold tracking-wider ${
              killZoneStatus.isActive ? 'text-amber-400 drop-shadow-[0_0_8px_rgba(245,158,11,0.5)]' : 'text-slate-500'
            }`}
          >
            {killZoneStatus.isActive ? 'ACTIVE' : 'INACTIVE'}
          </span>
        </div>
      </div>

      {/* Daily Hard Gates & News Alerts */}
      <div className="flex items-center gap-4 sm:gap-5 shrink-0">
        {/* Daily Discipline Gates (§2) */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-slate-500">Today:</span>
          <span
            className={`font-mono tabular-nums ${
              metrics.todayTradesCount >= settings.maxDailyTrades ? 'text-rose-400 font-bold' : 'text-slate-300'
            }`}
          >
            {metrics.todayTradesCount}/{settings.maxDailyTrades} Trades
          </span>
          <span className="text-slate-700">|</span>
          <span
            className={`font-mono tabular-nums ${
              metrics.todayLossCount >= settings.maxDailyLosses ? 'text-rose-400 font-bold' : 'text-slate-300'
            }`}
          >
            {metrics.todayLossCount}/{settings.maxDailyLosses} Losses
          </span>
        </div>

        <span className="text-slate-700">·</span>

        {/* News Blackout Alert */}
        {!hasCalendarSource ? (
          <div className="flex items-center gap-1.5 text-slate-400 shrink-0">
            <CalendarOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Calendar Not Configured ({selectedPair})</span>
          </div>
        ) : blackoutCheck.isBlackout ? (
          <div className="flex items-center gap-1.5 text-amber-300 font-medium bg-amber-500/15 px-2.5 py-1 rounded-xl border border-amber-500/30 backdrop-blur-md shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Blackout Alert: {blackoutCheck.reason}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-slate-400 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>News Gate Clear ({selectedPair})</span>
          </div>
        )}

        {/* Standing System Reminder */}
        <div className="hidden xl:flex items-center gap-1.5 text-slate-400/90 italic font-mono text-[11px] shrink-0">
          <Zap className="w-3 h-3 text-amber-400" />
          <span>"A missed trade is not a lost trade"</span>
        </div>
      </div>
    </div>
  );
};
