import React from 'react';
import { Database, Settings as SettingsIcon } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { SettingsPanel } from './SettingsPanel';

export const SettingsView: React.FC = () => {
  const { user, setActiveTab } = useTrading();

  return (
    <div className="space-y-6">
      <div className="p-5 sm:p-6 rounded-3xl glass-tile border border-amber-400/25 flex flex-wrap items-center justify-between gap-4 shadow-[0_10px_40px_rgba(0,0,0,0.5)]">
        <div className="flex items-center gap-4 min-w-0">
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <SettingsIcon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold text-white uppercase tracking-wider">
              System Settings &amp; Configuration
            </h1>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Profile, API Integrations, Accounts, Strategies, Themes, Sessions, Pairs, Risk &amp; Cloud Database
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('login')}
          aria-label={user ? `Cloud Database connected as ${user.email}` : 'Open Cloud Database Sync & Sign In'}
          title={user ? `Connected to Supabase (${user.email})` : 'Connect Supabase Cloud Database'}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
            user
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-white/[0.05] border-white/15 text-slate-200 hover:border-amber-400/50 hover:text-amber-200'
          }`}
        >
          <Database className={`w-4 h-4 shrink-0 ${user ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span>{user ? 'Cloud DB Active' : 'Cloud DB Sync'}</span>
        </button>
      </div>

      <div className="glass-tile rounded-3xl border border-white/10 overflow-hidden flex flex-col">
        <SettingsPanel mode="page" />
      </div>
    </div>
  );
};
