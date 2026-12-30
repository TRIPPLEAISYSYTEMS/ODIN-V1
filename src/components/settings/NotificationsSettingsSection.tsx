import React from 'react';
import { Bell, Radar, Volume2 } from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
  NotificationCategory,
  NotificationPreferences,
  NotificationSoundTone,
  ScoutNotificationEvent,
  ScoutNotificationMinGrade,
  ScoutNotificationPreferences,
} from '../../types/trade';
import { playNotificationChime } from '../../lib/soundAlert';

const SOUND_TONE_OPTIONS: Array<{ value: NotificationSoundTone; label: string }> = [
  { value: 'chime', label: 'Chime (Classic)' },
  { value: 'soft', label: 'Soft (Subtle)' },
  { value: 'pulse', label: 'Pulse (Crisp)' },
  { value: 'radar', label: 'Radar (Scout Ping)' },
  { value: 'urgent', label: 'Urgent (High Alert)' },
];

const QUICK_DURATION_PRESETS = [3, 5, 10, 15];

const MIN_GRADE_OPTIONS: Array<{ value: ScoutNotificationMinGrade; label: string }> = [
  { value: 'ANY', label: 'Any Setup Grade' },
  { value: 'C', label: 'C and above' },
  { value: 'B', label: 'B and above' },
  { value: 'A', label: 'A and above' },
  { value: 'A+', label: 'A+ only' },
];

export interface NotificationsSettingsSectionProps {
  prefs: NotificationPreferences;
  browserPushPermission: string;
  onChange: (next: NotificationPreferences) => void;
  onRequestBrowserPermission: () => Promise<void>;
  onTriggerTest?: (options?: {
    category?: NotificationCategory;
    scoutEvent?: ScoutNotificationEvent;
    prefsOverride?: NotificationPreferences;
  }) => void;
}

export const NotificationsSettingsSection: React.FC<NotificationsSettingsSectionProps> = ({
  prefs,
  browserPushPermission,
  onChange,
  onRequestBrowserPermission,
  onTriggerTest,
}) => {
  const popupEnabled = prefs.popupEnabled ?? DEFAULT_NOTIFICATION_PREFERENCES.popupEnabled ?? true;
  const popupDurationSec = prefs.popupDurationSec ?? DEFAULT_NOTIFICATION_PREFERENCES.popupDurationSec ?? 3;
  const criticalDurationSec =
    prefs.criticalDurationSec ?? DEFAULT_NOTIFICATION_PREFERENCES.criticalDurationSec ?? 3;
  const maxVisibleToasts = prefs.maxVisibleToasts ?? DEFAULT_NOTIFICATION_PREFERENCES.maxVisibleToasts ?? 3;
  const soundTone: NotificationSoundTone =
    prefs.soundTone ?? DEFAULT_NOTIFICATION_PREFERENCES.soundTone ?? 'chime';
  const soundVolume = prefs.soundVolume ?? DEFAULT_NOTIFICATION_PREFERENCES.soundVolume ?? 60;

  const scout: ScoutNotificationPreferences = {
    ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
    ...(prefs.scout || {}),
  };

  const updateScout = (patch: Partial<ScoutNotificationPreferences>) => {
    onChange({
      ...prefs,
      scout: {
        ...scout,
        ...patch,
      },
    });
  };

  const clampSec = (val: string, fallback: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : fallback;
  };

  const clampVol = (val: string) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 60;
  };

  return (
    <div className="space-y-5" data-testid="notifications-settings-section">
      {/* Header Banner */}
      <section
        aria-label="Notifications Configuration"
        className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/35 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
              Real-Time Execution, Sound &amp; Scout Alerts
            </div>
            <h3 className="text-sm font-bold text-white mt-0.5 flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>Unified Notification Center</span>
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onTriggerTest?.({
                  category: 'SESSION',
                  prefsOverride: prefs,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Send Test Notification</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onTriggerTest?.({
                  category: 'SCOUT',
                  scoutEvent: 'NEW_SETUP',
                  prefsOverride: prefs,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-100 font-bold text-xs cursor-pointer"
            >
              <Radar className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Scout Alert</span>
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Customize popup display duration (defaults to 3 seconds), sound tones and volume, browser push alerts, and dedicated Scout setup/outcome rules. All notification records and CSV exports include UTC timestamps to the microsecond.
        </p>
      </section>

      {/* Master Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
          <div>
            <span className="font-semibold text-white block">Enable Notifications</span>
            <span className="text-[11px] text-slate-400">Master bell &amp; alert switch</span>
          </div>
          <input
            type="checkbox"
            aria-label="Enable notifications"
            checked={prefs.enabled}
            onChange={(e) => onChange({ ...prefs, enabled: e.target.checked })}
            className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
          <div>
            <span className="font-semibold text-white block">Show Popup Toasts</span>
            <span className="text-[11px] text-slate-400">Floating banners on screen</span>
          </div>
          <input
            type="checkbox"
            aria-label="Show popup toasts"
            checked={popupEnabled}
            onChange={(e) => onChange({ ...prefs, popupEnabled: e.target.checked })}
            className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
          <div>
            <span className="font-semibold text-white block">Sound Chimes</span>
            <span className="text-[11px] text-slate-400">Play audio tone on alert</span>
          </div>
          <input
            type="checkbox"
            aria-label="Enable notification sound chimes"
            checked={prefs.soundChime}
            onChange={(e) => onChange({ ...prefs, soundChime: e.target.checked })}
            className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
          <div>
            <span className="font-semibold text-white block">
              Browser Push ({browserPushPermission})
            </span>
            <span className="text-[11px] text-slate-400">OS banner when tab hidden</span>
          </div>
          <input
            type="checkbox"
            aria-label="Enable browser push notifications"
            checked={prefs.browserPush}
            onChange={async (e) => {
              const checked = e.target.checked;
              if (checked) await onRequestBrowserPermission();
              onChange({ ...prefs, browserPush: checked });
            }}
            className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
          />
        </label>
      </div>

      {/* Popup Duration & Global Sound */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
          <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
            Popup Duration &amp; Stack
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="notif-popup-duration" className="text-slate-200 font-semibold">
                Auto-Dismiss Duration (seconds)
              </label>
              <span className="font-mono text-amber-300 font-bold">{popupDurationSec}s</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                id="notif-popup-duration"
                type="range"
                min={1}
                max={30}
                step={1}
                aria-label="Popup auto-dismiss duration seconds"
                value={popupDurationSec}
                onChange={(e) =>
                  onChange({ ...prefs, popupDurationSec: clampSec(e.target.value, 3) })
                }
                className="flex-1 accent-amber-400 cursor-pointer"
              />
              <input
                type="number"
                min={1}
                max={30}
                value={popupDurationSec}
                onChange={(e) =>
                  onChange({ ...prefs, popupDurationSec: clampSec(e.target.value, 3) })
                }
                className="w-16 bg-black/60 border border-white/15 rounded-lg px-2 py-1 text-center font-mono text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {QUICK_DURATION_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChange({ ...prefs, popupDurationSec: sec })}
                  className={`px-2.5 py-0.5 rounded-lg border text-[10px] font-mono cursor-pointer ${
                    popupDurationSec === sec
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 font-bold'
                      : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {sec}s{sec === 3 ? ' default' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold block">
                Critical Alert Duration (s)
              </span>
              <input
                type="number"
                min={1}
                max={30}
                aria-label="Critical alert duration seconds"
                value={criticalDurationSec}
                onChange={(e) =>
                  onChange({ ...prefs, criticalDurationSec: clampSec(e.target.value, 3) })
                }
                className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 font-mono text-white"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-300 font-semibold block">
                Max Visible Popups
              </span>
              <input
                type="number"
                min={1}
                max={6}
                aria-label="Max visible popup notifications"
                value={maxVisibleToasts}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  onChange({
                    ...prefs,
                    maxVisibleToasts: Number.isFinite(n)
                      ? Math.min(6, Math.max(1, Math.round(n)))
                      : 3,
                  });
                }}
                className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 font-mono text-white"
              />
            </label>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
          <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px] flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span>Global Sound Settings</span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="notif-sound-tone" className="text-slate-200 font-semibold block">
              Notification Sound Tone
            </label>
            <div className="flex items-center gap-2">
              <select
                id="notif-sound-tone"
                aria-label="Global notification sound tone"
                value={soundTone}
                onChange={(e) =>
                  onChange({ ...prefs, soundTone: e.target.value as NotificationSoundTone })
                }
                className="flex-1 bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-slate-100"
              >
                {SOUND_TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => playNotificationChime('info', { tone: soundTone, volume: soundVolume })}
                className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                Preview
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="notif-sound-volume" className="text-slate-200 font-semibold">
                Volume
              </label>
              <span className="font-mono text-amber-300 font-bold">{soundVolume}%</span>
            </div>
            <input
              id="notif-sound-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              aria-label="Global notification sound volume"
              value={soundVolume}
              onChange={(e) => onChange({ ...prefs, soundVolume: clampVol(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Dedicated Scout Notifications Controls */}
      <div className="p-4 rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/25 space-y-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px] flex items-center gap-1.5">
              <Radar className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Scout Notifications (Customizable)</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Fine-tune Scout setup alerts, Research Lab batch auto-logs, trade outcomes, sound, and popup timing independently.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-emerald-200">
            <input
              type="checkbox"
              aria-label="Enable Scout notifications"
              checked={scout.enabled}
              onChange={(e) => updateScout({ enabled: e.target.checked })}
              className="w-4 h-4 accent-emerald-400 rounded cursor-pointer"
            />
            <span>{scout.enabled ? 'Enabled' : 'Muted'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {(
            [
              { key: 'newSetups', label: 'New Scout Setups', desc: 'Radar & confluence triggers' },
              { key: 'batchAutoLog', label: 'Lab Auto-Log Summary', desc: 'Batch auto-log confirmations' },
              { key: 'outcomes', label: 'Lab Trade Outcomes', desc: 'TP / SL / BE auto-close alerts' },
              { key: 'popupEnabled', label: 'Scout Popup Banner', desc: 'Show floating toast for Scout' },
              { key: 'soundEnabled', label: 'Scout Sound Alert', desc: 'Play dedicated Scout chime' },
              { key: 'browserPush', label: 'Scout Browser Push', desc: 'Desktop alert for Scout events' },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex items-start justify-between gap-3 p-3 rounded-xl bg-black/35 border border-white/10 cursor-pointer"
            >
              <div>
                <span className="font-semibold text-white block">{item.label}</span>
                <span className="text-[11px] text-slate-400">{item.desc}</span>
              </div>
              <input
                type="checkbox"
                aria-label={item.label}
                checked={Boolean(scout[item.key])}
                onChange={async (e) => {
                  const checked = e.target.checked;
                  if (item.key === 'browserPush' && checked) {
                    await onRequestBrowserPermission();
                  }
                  updateScout({ [item.key]: checked });
                }}
                className="mt-0.5 w-4 h-4 accent-emerald-400 rounded cursor-pointer shrink-0"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <label className="space-y-1">
            <span className="text-[11px] text-slate-300 font-semibold block">
              Scout Popup Duration
            </span>
            <select
              aria-label="Scout popup duration"
              value={scout.popupDurationSec === null ? 'inherit' : String(scout.popupDurationSec)}
              onChange={(e) => {
                const v = e.target.value;
                updateScout({
                  popupDurationSec: v === 'inherit' ? null : clampSec(v, popupDurationSec),
                });
              }}
              className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="inherit">Use global ({popupDurationSec}s)</option>
              {[1, 2, 3, 5, 8, 10, 15, 30].map((s) => (
                <option key={s} value={String(s)}>
                  {s} second{s === 1 ? '' : 's'}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <label htmlFor="scout-sound-tone" className="text-[11px] text-slate-300 font-semibold block">
              Scout Sound Tone
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="scout-sound-tone"
                aria-label="Scout sound tone"
                value={scout.soundTone}
                onChange={(e) =>
                  updateScout({ soundTone: e.target.value as NotificationSoundTone })
                }
                className="flex-1 min-w-0 bg-black/60 border border-white/15 rounded-xl px-2 py-1.5 text-xs text-slate-100"
              >
                {SOUND_TONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  playNotificationChime('info', {
                    tone: scout.soundTone,
                    volume: scout.soundVolume,
                  })
                }
                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-100 font-semibold text-xs cursor-pointer shrink-0"
              >
                Play
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="scout-sound-vol" className="text-[11px] text-slate-300 font-semibold">
                Scout Volume
              </label>
              <span className="font-mono text-emerald-300 font-bold">{scout.soundVolume}%</span>
            </div>
            <input
              id="scout-sound-vol"
              type="range"
              min={0}
              max={100}
              step={5}
              aria-label="Scout sound volume"
              value={scout.soundVolume}
              onChange={(e) => updateScout({ soundVolume: clampVol(e.target.value) })}
              className="w-full accent-emerald-400 cursor-pointer mt-1.5"
            />
          </div>

          <label className="space-y-1">
            <span className="text-[11px] text-slate-300 font-semibold block">
              Minimum Setup Grade
            </span>
            <select
              aria-label="Minimum Scout setup grade for alerts"
              value={scout.minGrade}
              onChange={(e) =>
                updateScout({ minGrade: e.target.value as ScoutNotificationMinGrade })
              }
              className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-slate-100"
            >
              {MIN_GRADE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Alert Categories */}
      <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3 text-xs">
        <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
          Alert Categories
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              {
                key: 'tradeMilestones',
                label: 'Trade Lifecycle & Outcomes',
                desc: 'TP/SL/BE hits, +1R/+2R checkpoints & auto-close logs',
              },
              {
                key: 'riskLimits',
                label: 'Hard Gates & Prop Drawdown',
                desc: 'Daily loss cap warnings, trade cap & prop evaluation breaches',
              },
              {
                key: 'killZone',
                label: 'Kill Zone Openings',
                desc: 'Alerts when London or New York execution windows go active',
              },
              {
                key: 'newsBlackout',
                label: 'High-Impact News Blackouts',
                desc: 'Warnings before scheduled NFP/CPI/central bank volatility windows',
              },
              {
                key: 'priceAlerts',
                label: 'Price & Chart Alerts',
                desc: 'Live price cross & trendline triggers from Alert Center',
              },
              {
                key: 'coachTilt',
                label: 'AI Coach Tilt & Checklist Warnings',
                desc: 'Immediate alerts on FOMO/Revenge mindset or skipped checklist rules',
              },
              {
                key: 'scoutAlerts',
                label: 'Scout Agent Setup Alerts',
                desc: 'Kill-zone and cooldown-gated HTF/LTF confluence detections',
              },
            ] as const
          ).map((cat) => (
            <label
              key={cat.key}
              className="flex items-start justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer"
            >
              <div>
                <span className="font-semibold text-white block">{cat.label}</span>
                <span className="text-[11px] text-slate-400">{cat.desc}</span>
              </div>
              <input
                type="checkbox"
                checked={Boolean(prefs.categories[cat.key] ?? cat.key === 'scoutAlerts')}
                onChange={(e) =>
                  onChange({
                    ...prefs,
                    categories: {
                      ...prefs.categories,
                      [cat.key]: e.target.checked,
                    },
                  })
                }
                className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
};
