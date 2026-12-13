import React from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { SettingsPanel } from './SettingsPanel';

export const SettingsView: React.FC = () => {
  const { settings } = useTrading();

  return (
    <div className="space-y-6">
      <div className="p-6 sm:p-8 rounded-3xl glass-tile border border-amber-400/30 flex flex-wrap items-center justify-between gap-6 shadow-[0_10px_40px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-4">
          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <SettingsIcon className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-white uppercase tracking-wider">
              ODIN System Settings & Configuration Hub
            </h1>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Unified control center: Profile, Multi-Account, Strategies, Themes, Sessions, Timezone, Rollover & Risk
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-500/15 via-black/80 to-amber-500/15 border border-amber-400/50 backdrop-blur-2xl">
          <div className="text-left font-mono">
            <span className="block text-xs font-black text-amber-300 uppercase">{settings.username || 'TRADER'}</span>
            <span className="block text-[9px] text-amber-400/80">{settings.title || 'INSTITUTIONAL TRADER'}</span>
          </div>
        </div>
      </div>

      <div className="glass-tile rounded-3xl border border-white/10 overflow-hidden flex flex-col">
        <SettingsPanel mode="page" />
      </div>
    </div>
  );
};
