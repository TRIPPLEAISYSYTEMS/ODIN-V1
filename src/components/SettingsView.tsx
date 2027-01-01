import React, { useState } from 'react';
import { HelpCircle, LogIn, LogOut, Settings as SettingsIcon, User } from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { SettingsPanel } from './SettingsPanel';
import { UpdateNotesModal } from './UpdateNotesModal';
import { APP_VERSION } from '../lib/version';

export const SettingsView: React.FC = () => {
  const { user, userProfile, isSupabaseActive, signOutUser, openTutorial, setActiveTab } = useTrading();
  const [notesOpen, setNotesOpen] = useState(false);

  const avatarUrl =
    userProfile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '';
  const accountLabel = user?.email || (isSupabaseActive ? 'Sign In' : 'Cloud Sign-In');

  return (
    <div className="space-y-6">
      <div className="p-5 sm:p-6 rounded-3xl glass-tile border border-amber-400/25 flex flex-wrap items-center justify-between gap-4 shadow-[0_10px_40px_rgba(0,0,0,0.5)]">
        <div className="flex items-center gap-4 min-w-0">
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <SettingsIcon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-white uppercase tracking-wider">
                System Settings &amp; Configuration
              </h1>
              <button
                type="button"
                onClick={() => setNotesOpen(true)}
                title="View update notes"
                className="px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-[11px] font-mono font-bold text-amber-300 cursor-pointer transition-colors"
              >
                v{APP_VERSION}
              </button>
            </div>
            <p className="text-xs text-slate-400 font-mono mt-0.5">
              Profile, API Integrations, Accounts, Strategies, Themes, Sessions, Pairs, Risk &amp; Cloud Database
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openTutorial}
            aria-label="Open Quick Start Tutorial"
            title="Quick Start Guide"
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/15 hover:border-amber-400/50 text-xs font-mono font-semibold text-slate-200 hover:text-amber-200 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <HelpCircle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>Guide</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('login')}
            aria-label={user ? `Account profile (${user.email})` : 'Sign in with Google or Email'}
            title={
              user
                ? `Signed in as ${user.email}`
                : isSupabaseActive
                ? 'Sign in with Google or Email'
                : 'Open Account & Cloud Sign-In'
            }
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              user
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-white/[0.05] border-white/15 text-slate-200 hover:border-amber-400/50 hover:text-amber-200'
            }`}
          >
            {user && avatarUrl ? (
              <img
                src={avatarUrl}
                alt={`${user.email || 'Account'} profile avatar`}
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-full object-cover shrink-0"
              />
            ) : user ? (
              <User className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <LogIn className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <span className="max-w-[200px] truncate">{accountLabel}</span>
          </button>

          {user && (
            <button
              type="button"
              onClick={() => void signOutUser()}
              aria-label="Sign Out"
              title="Sign Out of ODIN Terminal"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-white/15 hover:border-rose-500/45 text-xs font-mono font-semibold text-slate-200 hover:text-rose-200 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      <div className="glass-tile rounded-3xl border border-white/10 overflow-hidden flex flex-col">
        <SettingsPanel mode="page" />
      </div>

      <UpdateNotesModal isOpen={notesOpen} onClose={() => setNotesOpen(false)} />
    </div>
  );
};
