import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import * as supabaseMod from '../lib/supabase';
import { OdinSigil } from './OdinSigil';
import {
  X,
  Mail,
  Lock,
  User,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Database,
  ExternalLink,
  ArrowRight,
  LogOut,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

interface SupabaseAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SupabaseAuthModal: React.FC<SupabaseAuthModalProps> = ({ isOpen, onClose }) => {
  const { user, userProfile, isCloudSyncing, syncLocalTradesToSupabase, trades } = useTrading();
  const isSupabaseConfigured = Boolean(supabaseMod.isSupabaseConfigured);
  const supabase = supabaseMod.supabase;

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        'Supabase cloud auth is not configured yet. Add your Supabase URL and anon key in Settings → Integrations & Secrets or configure the server runtime.'
      );
      return;
    }

    setIsLoading(true);
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const getAuthCallbackUrlFn = Object.prototype.hasOwnProperty.call(supabaseMod, 'getAuthCallbackUrl')
      ? (supabaseMod as Record<string, any>).getAuthCallbackUrl
      : undefined;
    const callbackUrl =
      typeof getAuthCallbackUrlFn === 'function'
        ? getAuthCallbackUrlFn()
        : currentOrigin
          ? `${currentOrigin}/`
          : undefined;

    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName || email.split('@')[0] },
            emailRedirectTo: callbackUrl || undefined,
          },
        });
        if (error) throw error;

        if (data?.session) {
          setSuccessMessage('Account created and signed in successfully! Connecting to PostgreSQL...');
          setTimeout(() => {
            onClose();
          }, 1200);
        } else {
          setSuccessMessage(
            'Account created! A confirmation email has been sent. To sign in immediately without waiting for emails, disable "Confirm email" in Supabase (Authentication -> Providers -> Email).'
          );
          setMode('signin');
        }
      } else if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            throw new Error(
              'Email not confirmed yet. To sign in immediately: Go to Supabase Dashboard -> Authentication -> Providers -> Email, and uncheck "Confirm email" (or go to Authentication -> Users, click your email and select "Confirm user").'
            );
          }
          throw error;
        }
        setSuccessMessage('Signed in successfully! Connecting to PostgreSQL...');
        setTimeout(() => {
          onClose();
        }, 1200);
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: callbackUrl || undefined,
        });
        if (error) throw error;
        setSuccessMessage(`Password reset link sent to your email with redirect to ${currentOrigin || 'this app'}.`);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    setIsLoading(true);
    try {
      await supabase.auth.signOut();
      setSuccessMessage('Signed out. Application reverted to local offline storage.');
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err: any) {
      setErrorMessage(err.message || 'Error signing out');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTriggerSync = async () => {
    setSyncStatusMsg(null);
    const count = await syncLocalTradesToSupabase();
    setSyncStatusMsg(`Successfully synchronized ${count} trade(s) to your Supabase PostgreSQL database!`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Supabase Cloud Database Authentication"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
    >
      <div className="relative w-full max-w-md glass-tile rounded-3xl p-6 sm:p-8 space-y-6 border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.85)] animate-in fade-in zoom-in-95">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Cloud Sync Modal"
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="space-y-1.5 text-center">
          <div className="flex justify-center mb-2">
            <OdinSigil size="md" className="border border-amber-400/40" />
          </div>
          <h2 className="text-lg font-bold text-white tracking-wide uppercase flex items-center justify-center gap-2">
            <Database className="w-4 h-4 text-amber-400" />
            <span>Supabase Cloud Database</span>
          </h2>
          <p className="text-xs text-slate-400">
            Persistent PostgreSQL cloud storage with Row Level Security (RLS)
          </p>
        </div>

        {/* Configuration Notice if not set up */}
        {!isSupabaseConfigured && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>Supabase Credentials Required</span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">
              To connect your live PostgreSQL database, configure your Supabase URL &amp; public anon key in{' '}
              <strong className="text-amber-300">Settings &rarr; Integrations &amp; Secrets</strong> or set server runtime config (<code className="text-amber-300 font-mono">SUPABASE_URL</code>, <code className="text-amber-300 font-mono">SUPABASE_ANON_KEY</code>).
            </p>
            <p className="text-[10px] text-slate-400">
              The migration script is ready at <code className="text-amber-300 font-mono">/supabase/migrations/20261025_initial_schema.sql</code>. Run it in your Supabase SQL editor to create all tables and RLS policies.
            </p>
          </div>
        )}

        {/* Logged in state */}
        {user ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Authenticated Trader</span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  RLS Active
                </span>
              </div>
              <div className="text-[11px] text-slate-300 font-mono">
                <div>Email: <strong className="text-white">{user.email}</strong></div>
                <div>User ID: <span className="text-slate-400 text-[10px]">{user.id}</span></div>
              </div>
            </div>

            {/* Cloud Sync Status & Action */}
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-300 font-medium">
                <span>Active Cloud Trades:</span>
                <strong className="text-amber-400 font-mono">{trades.length} setups</strong>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Your trades and performance analytics are synchronized to PostgreSQL and protected by Row Level Security.
              </p>

              <button
                onClick={handleTriggerSync}
                disabled={isCloudSyncing}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 mt-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`} />
                <span>Sync Local Seed Data to Cloud</span>
              </button>

              {syncStatusMsg && (
                <div className="text-[11px] text-emerald-400 flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{syncStatusMsg}</span>
                </div>
              )}
            </div>

            <button
              onClick={handleSignOut}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 border border-white/10 hover:border-rose-500/40 text-xs font-semibold transition-all cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out (Revert to Local Storage)</span>
            </button>
          </div>
        ) : (
          /* Sign In / Sign Up Form */
          <form onSubmit={handleAuth} className="space-y-4">
            {/* Tab switch */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-black/40 border border-white/10 text-xs font-semibold">
              <button
                type="button"
                onClick={() => { setMode('signin'); setErrorMessage(null); }}
                className={`py-1.5 rounded-lg transition-all cursor-pointer ${
                  mode === 'signin' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setErrorMessage(null); }}
                className={`py-1.5 rounded-lg transition-all cursor-pointer ${
                  mode === 'signup' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            {/* Email link / Site URL advice */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200/90 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Notice: Email Confirmation Links</span>
              </div>
              <p className="text-[10px] text-slate-300 leading-relaxed">
                By default, Supabase sends confirmation links to <code className="text-amber-300 font-mono">localhost:3000</code>. To log in smoothly:
              </p>
              <div className="text-[10px] text-slate-300 space-y-1 pt-0.5">
                <div>
                  <strong className="text-white">Option A (Fastest)</strong>: In Supabase Dashboard &rarr; <em>Authentication &rarr; Providers &rarr; Email</em>, toggle <strong className="text-amber-300">"Confirm email" OFF</strong>. You can then sign in directly with password!
                </div>
                <div>
                  <strong className="text-white">Option B</strong>: In Supabase Dashboard &rarr; <em>Authentication &rarr; URL Configuration</em>, change <strong>Site URL</strong> to your live app URL.
                </div>
              </div>
            </div>

            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="leading-snug">{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-snug">{successMessage}</span>
              </div>
            )}

            {mode === 'signup' && (
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-300 font-mono">Trader Display Name</label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. OdinTrader"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-300 font-mono">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="trader@institutional.com"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-slate-300 font-mono">Password</label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => setMode('forgot')}
                      className="text-[10px] text-amber-400/80 hover:text-amber-300 underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || !isSupabaseConfigured}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all cursor-pointer active:scale-95"
            >
              {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {mode === 'signin' ? 'Sign In to PostgreSQL' : mode === 'signup' ? 'Create Trader Account' : 'Send Reset Link'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
