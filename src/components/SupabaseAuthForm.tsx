import React, { useState, useEffect, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import * as supabaseMod from '../lib/supabase';
import { OdinSigil } from './OdinSigil';
import {
  Mail,
  Lock,
  User,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Database,
  ArrowRight,
  LogOut,
  RefreshCw,
  Eye,
  EyeOff,
  KeyRound,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { MINIMUM_USER_AGE } from '../lib/compliance/legalConfig';
import {
  readKeepMeLoggedInPreference,
  writeKeepMeLoggedInPreference,
} from '../lib/authSessionPrefs';

export interface SupabaseAuthFormProps {
  variant?: 'modal' | 'page';
  isActive?: boolean;
  onAuthComplete?: () => void;
  onNavigateSettings?: () => void;
  onOpenLoginPage?: () => void;
  onNavigateLegal?: (tab: 'privacy' | 'terms' | 'legal' | 'unsubscribe') => void;
  onGoogleSignInStart?: (origin: { x: number; y: number }) => void;
  onGoogleSignInCancel?: () => void;
  onBeforeGoogleRedirect?: () => Promise<void> | void;
}

type AuthMode = 'signin' | 'signup' | 'magic' | 'forgot';

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const SupabaseAuthForm: React.FC<SupabaseAuthFormProps> = ({
  variant = 'modal',
  isActive = true,
  onAuthComplete,
  onNavigateSettings,
  onOpenLoginPage,
  onNavigateLegal,
  onGoogleSignInStart,
  onGoogleSignInCancel,
  onBeforeGoogleRedirect,
}) => {
  const {
    user,
    userProfile,
    isCloudSyncing,
    syncLocalTradesToSupabase,
    trades,
    signOutUser,
    setActiveTab,
    isPasswordRecovery,
    clearPasswordRecovery,
    authErrorMessage,
    clearAuthErrorMessage,
    marketingOptIn,
    updateCommunicationPreferences,
    requestAccountAndDataDeletion,
    updateSettings,
  } = useTrading();

  const [, setSupabaseConfigRev] = useState(0);
  useEffect(() => {
    const subFn = Object.prototype.hasOwnProperty.call(supabaseMod, 'subscribeSupabaseConfig')
      ? (supabaseMod as Record<string, any>).subscribeSupabaseConfig
      : undefined;
    if (typeof subFn !== 'function') return;
    return subFn(() => setSupabaseConfigRev((r) => r + 1));
  }, []);

  const isSupabaseConfigured = Boolean(supabaseMod.isSupabaseConfigured);
  const supabase = supabaseMod.supabase;

  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Compliance checkboxes: always unchecked by default (no pre-checked boxes)
  const [ageAndTermsAccepted, setAgeAndTermsAccepted] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [keepLoggedIn, setKeepLoggedIn] = useState<boolean>(() => readKeepMeLoggedInPreference());

  const handleToggleKeepLoggedIn = (checked: boolean) => {
    setKeepLoggedIn(checked);
    writeKeepMeLoggedInPreference(checked);
    if (typeof updateSettings === 'function') {
      updateSettings({ keepMeLoggedIn: checked });
    }
  };

  const [otpSentToEmail, setOtpSentToEmail] = useState<string | null>(null);
  const [otpType, setOtpType] = useState<'email' | 'signup'>('email');
  const [otpCode, setOtpCode] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isUpdatingPrefs, setIsUpdatingPrefs] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [popupAuthFallbackUrl, setPopupAuthFallbackUrl] = useState<string | null>(null);

  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const messageHandlerRef = useRef<((event: MessageEvent) => void) | null>(null);

  const cleanupOAuthListeners = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (messageHandlerRef.current) {
      window.removeEventListener('message', messageHandlerRef.current);
      messageHandlerRef.current = null;
    }
    popupRef.current = null;
  };

  useEffect(() => {
    if (authErrorMessage) {
      setErrorMessage(authErrorMessage);
    }
  }, [authErrorMessage]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.id, userProfile?.avatar_url]);

  useEffect(() => {
    if (!isActive) {
      cleanupOAuthListeners();
      setIsGoogleLoading(false);
      return;
    }
    return () => {
      cleanupOAuthListeners();
    };
  }, [isActive]);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const getAuthCallbackUrlFn = Object.prototype.hasOwnProperty.call(supabaseMod, 'getAuthCallbackUrl')
    ? (supabaseMod as Record<string, any>).getAuthCallbackUrl
    : undefined;
  const getOAuthCallbackUrlFn = Object.prototype.hasOwnProperty.call(supabaseMod, 'getOAuthCallbackUrl')
    ? (supabaseMod as Record<string, any>).getOAuthCallbackUrl
    : undefined;
  const isEmbeddedIframeFn = Object.prototype.hasOwnProperty.call(supabaseMod, 'isEmbeddedIframe')
    ? (supabaseMod as Record<string, any>).isEmbeddedIframe
    : undefined;

  const emailCallbackUrl =
    typeof getAuthCallbackUrlFn === 'function'
      ? getAuthCallbackUrlFn()
      : currentOrigin
        ? `${currentOrigin}/`
        : undefined;

  const oauthCallbackUrl =
    typeof getOAuthCallbackUrlFn === 'function'
      ? getOAuthCallbackUrlFn()
      : currentOrigin
        ? `${currentOrigin}/auth-callback.html`
        : undefined;

  const clearFeedback = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setPopupAuthFallbackUrl(null);
    if (authErrorMessage) clearAuthErrorMessage();
  };

  const notifyComplete = (delayMs = 900) => {
    if (!onAuthComplete) return;
    setTimeout(() => {
      onAuthComplete();
    }, delayMs);
  };

  const handleCopyCallbackUrl = async () => {
    if (!oauthCallbackUrl) return;
    try {
      await navigator.clipboard?.writeText(oauthCallbackUrl);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 2000);
    } catch {}
  };

  const handleGoogleSignIn = async (event?: React.MouseEvent<HTMLButtonElement>) => {
    clearFeedback();

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        'Cloud authentication is not active yet. Configure SUPABASE_URL and SUPABASE_ANON_KEY in your app environment secrets to enable Google sign-in.'
      );
      return;
    }

    if (typeof supabase.auth.signInWithOAuth !== 'function') {
      setErrorMessage('Google OAuth is unavailable in the current client configuration.');
      return;
    }

    let origin = { x: 62, y: 34 };
    if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
      if (event && event.clientX > 0 && event.clientY > 0) {
        origin = {
          x: Math.max(10, Math.min(90, (event.clientX / window.innerWidth) * 100)),
          y: Math.max(10, Math.min(90, (event.clientY / window.innerHeight) * 100)),
        };
      } else if (event?.currentTarget?.getBoundingClientRect) {
        const rect = event.currentTarget.getBoundingClientRect();
        origin = {
          x: Math.max(10, Math.min(90, ((rect.left + rect.width / 2) / window.innerWidth) * 100)),
          y: Math.max(10, Math.min(90, ((rect.top + rect.height / 2) / window.innerHeight) * 100)),
        };
      }
    }

    writeKeepMeLoggedInPreference(keepLoggedIn);
    onGoogleSignInStart?.(origin);
    setIsGoogleLoading(true);
    cleanupOAuthListeners();

    const embedded = typeof isEmbeddedIframeFn === 'function' ? isEmbeddedIframeFn() : false;

    // Regular standalone browser / live site (!embedded): use standard full-page OAuth redirect (no popup window)
    if (!embedded) {
      try {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: emailCallbackUrl,
            skipBrowserRedirect: true,
            queryParams: {
              access_type: 'offline',
              prompt: 'select_account',
            },
          },
        });
        if (error) throw error;
        const authUrl = data?.url;
        if (!authUrl || !authUrl.startsWith('https://')) {
          throw new Error('Supabase did not return a valid HTTPS Google authorization URL.');
        }
        if (onBeforeGoogleRedirect) {
          await onBeforeGoogleRedirect();
        }
        if (typeof window !== 'undefined') {
          window.location.assign(authUrl);
          return;
        }
      } catch (err: any) {
        setIsGoogleLoading(false);
        onGoogleSignInCancel?.();
        setErrorMessage(err?.message || 'Unable to start Google sign-in.');
      }
      return;
    }

    // Embedded iframe preview fallback: Google blocks iframe rendering (X-Frame-Options: DENY),
    // so open OAuth in a dedicated popup/tab and return via auth-callback.html.
    const popup =
      typeof window !== 'undefined' && typeof window.open === 'function'
        ? window.open(
            'about:blank',
            'odin_supabase_google_oauth',
            'width=520,height=660,menubar=no,toolbar=no,location=yes,status=no,resizable=yes,scrollbars=yes'
          )
        : null;

    if (popup) {
      popupRef.current = popup;
    }

    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: oauthCallbackUrl || emailCallbackUrl,
          skipBrowserRedirect: true,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });

      if (error) throw error;

      const authUrl = data?.url;
      if (!authUrl || !authUrl.startsWith('https://')) {
        throw new Error('Supabase did not return a valid HTTPS Google authorization URL.');
      }

      if (!popup || popup.closed) {
        setPopupAuthFallbackUrl(authUrl);
        throw new Error(
          'Popup window was blocked by your browser. Tap "Open Google Sign-In in New Tab" below or allow popups for this site.'
        );
      }

      const handleMessage = async (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (popupRef.current && event.source && event.source !== popupRef.current) return;

        const payload = event.data;
        if (!payload || typeof payload !== 'object') return;

        if (payload.type === 'ODIN_SUPABASE_AUTH_ERROR') {
          cleanupOAuthListeners();
          setIsGoogleLoading(false);
          onGoogleSignInCancel?.();
          setErrorMessage(String(payload.error || 'Google authentication was cancelled or failed.'));
          return;
        }

        if (payload.type === 'ODIN_SUPABASE_AUTH_CODE' && typeof payload.code === 'string') {
          cleanupOAuthListeners();
          try {
            if (typeof supabase.auth.exchangeCodeForSession !== 'function') {
              throw new Error('PKCE session exchange is unavailable on this client.');
            }
            const flowOptions =
              typeof payload.flowId === 'string' && payload.flowId
                ? { flowId: payload.flowId }
                : undefined;
            const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(
              payload.code,
              flowOptions as any
            );
            if (exchangeError) throw exchangeError;

            setSuccessMessage('Signed in with Google successfully.');
            notifyComplete(900);
          } catch (exErr: any) {
            onGoogleSignInCancel?.();
            setErrorMessage(exErr?.message || 'Failed to complete Google sign-in.');
          } finally {
            setIsGoogleLoading(false);
          }
          return;
        }

        if (
          payload.type === 'ODIN_SUPABASE_AUTH_TOKENS' &&
          typeof payload.accessToken === 'string' &&
          typeof payload.refreshToken === 'string'
        ) {
          cleanupOAuthListeners();
          try {
            if (typeof supabase.auth.setSession !== 'function') {
              throw new Error('Session hydration is unavailable on this client.');
            }
            const { error: sessionError } = await supabase.auth.setSession({
              access_token: payload.accessToken,
              refresh_token: payload.refreshToken,
            });
            if (sessionError) throw sessionError;

            setSuccessMessage('Signed in with Google successfully.');
            notifyComplete(900);
          } catch (exErr: any) {
            onGoogleSignInCancel?.();
            setErrorMessage(exErr?.message || 'Failed to complete Google sign-in.');
          } finally {
            setIsGoogleLoading(false);
          }
        }
      };

      messageHandlerRef.current = handleMessage;
      window.addEventListener('message', handleMessage);

      popup.location.href = authUrl;
      try {
        popup.focus?.();
      } catch {}

      pollTimerRef.current = window.setInterval(async () => {
        if (!popupRef.current || popupRef.current.closed) {
          cleanupOAuthListeners();
          try {
            const { data: sessionData } = await supabase.auth.getSession();
            if (sessionData?.session?.user) {
              setIsGoogleLoading(false);
              setSuccessMessage('Signed in with Google successfully.');
              notifyComplete(800);
              return;
            }
          } catch {}
          setIsGoogleLoading(false);
          onGoogleSignInCancel?.();
        }
      }, 400);
    } catch (err: any) {
      if (popup && !popup.closed) {
        try {
          popup.close();
        } catch {}
      }
      cleanupOAuthListeners();
      setIsGoogleLoading(false);
      onGoogleSignInCancel?.();
      setErrorMessage(err?.message || 'Unable to start Google sign-in.');
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        'Cloud authentication is not active yet. Configure SUPABASE_URL and SUPABASE_ANON_KEY in your app environment secrets to sign in.'
      );
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMessage('Enter a valid email address.');
      return;
    }

    if (mode === 'signup' && !ageAndTermsAccepted) {
      setErrorMessage(
        `You must confirm that you are at least ${MINIMUM_USER_AGE} years old and agree to the Terms of Service and Privacy Policy.`
      );
      return;
    }

    writeKeepMeLoggedInPreference(keepLoggedIn);
    setIsLoading(true);
    try {
      if (mode === 'signup') {
        const nowIso = new Date().toISOString();
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              display_name: displayName.trim() || cleanEmail.split('@')[0],
              age_confirmed: true,
              age_confirmed_at: nowIso,
              marketing_opt_in: marketingConsent,
            },
            emailRedirectTo: emailCallbackUrl || undefined,
          },
        });
        if (error) throw error;

        if (data?.session) {
          setSuccessMessage('Account created and signed in successfully.');
          notifyComplete(1000);
        } else {
          setOtpSentToEmail(cleanEmail);
          setOtpType('signup');
          setOtpCode('');
          setSuccessMessage(
            'Verification email sent. Enter the 6-digit code from your email below or click the confirmation link.'
          );
        }
      } else if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setOtpSentToEmail(cleanEmail);
            setOtpType('signup');
            throw new Error(
              'Email not confirmed yet. Enter the confirmation code from your inbox or use Magic Link / Code.'
            );
          }
          throw error;
        }
        setSuccessMessage('Signed in successfully.');
        notifyComplete(900);
      } else if (mode === 'magic') {
        if (typeof supabase.auth.signInWithOtp !== 'function') {
          throw new Error('Passwordless email OTP is unavailable in this client.');
        }
        const { error } = await supabase.auth.signInWithOtp({
          email: cleanEmail,
          options: {
            emailRedirectTo: emailCallbackUrl || undefined,
            shouldCreateUser: true,
          },
        });
        if (error) throw error;
        setOtpSentToEmail(cleanEmail);
        setOtpType('email');
        setOtpCode('');
        setSuccessMessage(
          `Sign-in code and magic link sent to ${cleanEmail}. Enter the 6-digit code below or open the link.`
        );
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: emailCallbackUrl || undefined,
        });
        if (error) throw error;
        setSuccessMessage(`Password reset link sent to ${cleanEmail}.`);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!supabase || !otpSentToEmail) return;
    const token = otpCode.trim();
    if (!token) {
      setErrorMessage('Enter the verification code from your email.');
      return;
    }
    if (typeof supabase.auth.verifyOtp !== 'function') {
      setErrorMessage('OTP verification is unavailable in this client.');
      return;
    }

    writeKeepMeLoggedInPreference(keepLoggedIn);
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: otpSentToEmail,
        token,
        type: otpType,
      });
      if (error) throw error;
      setOtpSentToEmail(null);
      setOtpCode('');
      setSuccessMessage('Email verified and signed in successfully.');
      notifyComplete(900);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Invalid or expired verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!supabase) return;
    if (newPassword.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }
    setIsLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      clearPasswordRecovery();
      setSuccessMessage('Password updated successfully.');
      notifyComplete(1000);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to update password.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoading(true);
    clearFeedback();
    try {
      if (typeof signOutUser === 'function') {
        await signOutUser();
      } else if (supabase) {
        await supabase.auth.signOut();
      }
      setSuccessMessage('Signed out.');
      if (variant === 'modal') {
        notifyComplete(500);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error signing out');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTriggerSync = async () => {
    setSyncStatusMsg(null);
    const count = await syncLocalTradesToSupabase();
    setSyncStatusMsg(`Synchronized ${count} trade(s) to Supabase PostgreSQL.`);
  };

  void onNavigateSettings;

  const handleOpenLegal = (tab: 'privacy' | 'terms' | 'legal' | 'unsubscribe') => {
    if (onNavigateLegal) {
      onNavigateLegal(tab);
    } else {
      setActiveTab(tab);
    }
  };

  const handleToggleMarketingPref = async (nextOptIn: boolean) => {
    setIsUpdatingPrefs(true);
    clearFeedback();
    try {
      const res = await updateCommunicationPreferences(nextOptIn);
      if (res.ok) {
        setSuccessMessage(
          nextOptIn
            ? 'Email updates preference enabled.'
            : 'Unsubscribed from optional marketing communications.'
        );
      } else {
        setErrorMessage(res.message || 'Unable to update communication preferences.');
      }
    } finally {
      setIsUpdatingPrefs(false);
    }
  };

  const resolvedAvatarUrl =
    userProfile?.avatar_url ||
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    null;
  const resolvedName =
    userProfile?.display_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'Trader';
  const authProviderRaw =
    user?.app_metadata?.provider ||
    (Array.isArray(user?.identities) && user.identities[0]?.provider) ||
    'email';
  const authProviderLabel = authProviderRaw === 'google' ? 'Google OAuth' : 'Email Auth';
  const initials =
    resolvedName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p: string) => p[0]?.toUpperCase() || '')
      .join('') || 'OD';

  return (
    <div className="space-y-5">
      {/* Header block */}
      <div className={`space-y-1.5 ${variant === 'modal' ? 'text-center' : 'text-left'}`}>
        {variant === 'modal' && (
          <div className="flex justify-center mb-2">
            <OdinSigil size="md" className="border border-amber-400/40" />
          </div>
        )}
        <h2
          className={`font-bold text-white tracking-wide flex items-center gap-2 ${
            variant === 'modal' ? 'text-lg justify-center' : 'text-xl'
          }`}
        >
          <Database className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            {isPasswordRecovery
              ? 'Set New Password'
              : user
                ? 'Account & Cloud Sync'
                : 'Sign In to ODIN Cloud'}
          </span>
        </h2>
        <p className="text-xs text-slate-400">
          {isPasswordRecovery
            ? 'Choose a new password for your Supabase account'
            : 'Authenticate with Google or Email via Supabase'}
        </p>
      </div>

      {/* Global Error / Success Banners */}
      {errorMessage && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="leading-snug">{errorMessage}</span>
          </div>
          {popupAuthFallbackUrl && (
            <a
              href={popupAuthFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-lg bg-white text-slate-900 font-semibold text-xs hover:bg-slate-100 transition-colors"
            >
              <span>Open Google Sign-In in New Tab</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span className="leading-snug">{successMessage}</span>
        </div>
      )}

      {/* Password Recovery Flow */}
      {isPasswordRecovery && user ? (
        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="auth-new-password" className="text-xs font-medium text-slate-300">
              New Password (min 6 characters)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
              <input
                id="auth-new-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full pl-9 pr-10 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer"
          >
            {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Update Password</span>
          </button>
        </form>
      ) : user ? (
        /* Signed-In Account View */
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
            <div className="flex items-center gap-3">
              {resolvedAvatarUrl && !avatarLoadError ? (
                <img
                  src={resolvedAvatarUrl}
                  alt={`${resolvedName} profile avatar`}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarLoadError(true)}
                  className="w-10 h-10 rounded-xl object-cover border border-emerald-400/40 shrink-0"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-xs font-bold text-amber-300 shrink-0"
                >
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{resolvedName}</div>
                <div className="text-xs text-slate-300 font-mono truncate">{user.email}</div>
              </div>
            </div>

            <div className="pt-2 border-t border-emerald-500/20 flex items-center justify-between gap-2 text-[11px] text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{authProviderLabel} · RLS Active</span>
              </span>
              <span className="text-slate-400 font-mono text-[10px] truncate max-w-[140px]">
                {user.id}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-slate-300 font-medium">
              <span>Cloud Trades Synced</span>
              <strong className="text-amber-400 font-mono tabular-nums">{trades.length} setups</strong>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Trades, accounts, and preferences sync to PostgreSQL protected by Row Level Security.
            </p>

            <button
              type="button"
              onClick={handleTriggerSync}
              disabled={isCloudSyncing}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCloudSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Sync Local Data to Cloud</span>
            </button>

            {syncStatusMsg && (
              <div className="text-[11px] text-emerald-300 flex items-center gap-1.5 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{syncStatusMsg}</span>
              </div>
            )}
          </div>

          {/* Privacy, Email Opt-In / Unsubscribe & Data Deletion Controls */}
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={marketingOptIn}
                disabled={isUpdatingPrefs}
                onChange={(e) => void handleToggleMarketingPref(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer"
              />
              <span className="leading-relaxed text-[11px]">
                <strong className="text-white block">Optional Product Updates</strong>
                <span className="text-slate-400">
                  Receive optional product release notes by email. Uncheck at any time to unsubscribe; essential account security emails still apply.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => handleOpenLegal('unsubscribe')}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                Email Preferences
              </button>
              <button
                type="button"
                onClick={() => handleOpenLegal('privacy')}
                className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => void requestAccountAndDataDeletion(false)}
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] font-semibold text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete Account &amp; Data</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-200 hover:text-rose-200 border border-white/10 hover:border-rose-500/40 text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      ) : (
        /* Signed-Out Login / Signup View */
        <div className="space-y-4">
          {!isSupabaseConfigured && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-200">App-Native Cloud Authentication Pending</div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Add <code className="text-amber-300 font-mono">SUPABASE_URL</code> and{' '}
                  <code className="text-amber-300 font-mono">SUPABASE_ANON_KEY</code> to your application environment secrets to activate Google and Email login.
                </p>
              </div>
            </div>
          )}

          {/* Primary Google OAuth Button */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading || isLoading}
              className="w-full flex items-center justify-center gap-2.5 py-3 sm:py-2.5 px-4 min-h-[44px] sm:min-h-0 rounded-xl bg-white hover:bg-slate-100 active:bg-slate-200 disabled:opacity-60 disabled:cursor-not-allowed text-slate-900 font-semibold text-xs transition-colors cursor-pointer shadow-sm"
            >
              {isGoogleLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin text-slate-700" aria-hidden="true" />
              ) : (
                <GoogleIcon className="w-4 h-4 shrink-0" />
              )}
              <span>{isGoogleLoading ? 'Connecting with Google...' : 'Continue with Google'}</span>
            </button>
            <p className="text-[11px] text-slate-300 leading-relaxed text-center">
              By continuing with Google, you confirm you are at least {MINIMUM_USER_AGE} years old and accept our{' '}
              <button
                type="button"
                onClick={() => handleOpenLegal('terms')}
                className="text-amber-300 hover:underline cursor-pointer"
              >
                Terms
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => handleOpenLegal('privacy')}
                className="text-amber-300 hover:underline cursor-pointer"
              >
                Privacy Policy
              </button>
              .
            </p>
          </div>

          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-white/10" />
            <span className="shrink-0 mx-3 text-[11px] text-slate-300">or continue with email</span>
            <div className="flex-grow border-t border-white/10" />
          </div>

          {/* Email Mode Tabs */}
          <div className="grid grid-cols-3 p-1 rounded-xl bg-black/40 border border-white/10 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setOtpSentToEmail(null);
                clearFeedback();
              }}
              className={`py-1.5 px-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'signin' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Password
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('magic');
                setOtpSentToEmail(null);
                clearFeedback();
              }}
              className={`py-1.5 px-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'magic' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Email Code
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setOtpSentToEmail(null);
                clearFeedback();
              }}
              className={`py-1.5 px-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'signup' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {/* Inline 6-digit OTP Verification Form */}
          {otpSentToEmail ? (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="auth-otp-code" className="text-xs font-medium text-slate-300">
                  6-Digit Verification Code for <span className="text-amber-300 font-mono">{otpSentToEmail}</span>
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
                  <input
                    id="auth-otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs font-mono tracking-widest placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 min-h-[44px] sm:min-h-0 bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  <span>Verify Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSentToEmail(null);
                    setOtpCode('');
                    clearFeedback();
                  }}
                  className="py-2.5 px-3 rounded-xl bg-white/[0.06] hover:bg-white/10 text-slate-300 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Back
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleEmailAuth} className="space-y-3.5">
              {mode === 'signup' && (
                <div className="space-y-1">
                  <label htmlFor="auth-display-name" className="text-xs font-medium text-slate-300">
                    Trader Display Name (Optional)
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
                    <input
                      id="auth-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. OdinTrader"
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="auth-email" className="text-xs font-medium text-slate-300">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="trader@example.com"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {(mode === 'signin' || mode === 'signup') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="text-xs font-medium text-slate-300">
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          clearFeedback();
                        }}
                        className="text-[11px] text-amber-300 hover:text-amber-200 underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'signup' ? 6 : undefined}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-9 pr-10 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'signup' && (
                <div className="space-y-2.5 pt-1 text-[11px] text-slate-300">
                  <label
                    htmlFor="auth-signup-age-terms"
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer"
                  >
                    <input
                      id="auth-signup-age-terms"
                      type="checkbox"
                      checked={ageAndTermsAccepted}
                      onChange={(e) => setAgeAndTermsAccepted(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                    />
                    <span className="leading-relaxed">
                      I confirm that I am at least{' '}
                      <strong className="text-white">{MINIMUM_USER_AGE} years old</strong> (or the age of majority in my jurisdiction) and agree to the{' '}
                      <button
                        type="button"
                        onClick={() => handleOpenLegal('terms')}
                        className="text-amber-300 hover:underline cursor-pointer"
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={() => handleOpenLegal('privacy')}
                        className="text-amber-300 hover:underline cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      . <span className="text-rose-300 font-semibold">(Required)</span>
                    </span>
                  </label>

                  <label
                    htmlFor="auth-signup-marketing"
                    className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.02] border border-white/10 cursor-pointer"
                  >
                    <input
                      id="auth-signup-marketing"
                      type="checkbox"
                      checked={marketingConsent}
                      onChange={(e) => setMarketingConsent(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                    />
                    <span className="leading-relaxed">
                      Optional: Send me product updates and release notifications by email. You can unsubscribe at any time.
                    </span>
                  </label>
                </div>
              )}

              {(mode === 'signin' || mode === 'signup' || mode === 'magic') && (
                <label
                  htmlFor="auth-keep-logged-in"
                  className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-500/[0.06] border border-amber-400/20 text-[11px] text-slate-200 cursor-pointer"
                >
                  <input
                    id="auth-keep-logged-in"
                    type="checkbox"
                    checked={keepLoggedIn}
                    onChange={(e) => handleToggleKeepLoggedIn(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                  />
                  <span className="leading-relaxed">
                    <strong className="text-white">Keep me logged in</strong>
                    <span className="block text-[10px] text-slate-300 mt-0.5">
                      Stay signed in after closing the app or shutting down your laptop. You can turn this off anytime in Settings.
                    </span>
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={isLoading || isGoogleLoading}
                className="w-full flex items-center justify-center gap-2 py-3 sm:py-2.5 px-4 min-h-[44px] sm:min-h-0 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-bold text-xs rounded-xl shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-colors cursor-pointer"
              >
                {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>
                  {mode === 'signin'
                    ? 'Sign In with Email'
                    : mode === 'signup'
                      ? 'Create Account'
                      : mode === 'magic'
                        ? 'Send Email Sign-In Code'
                        : 'Send Password Reset Link'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    clearFeedback();
                  }}
                  className="w-full text-center text-xs text-slate-300 hover:text-white cursor-pointer"
                >
                  Back to password sign-in
                </button>
              )}
            </form>
          )}

          {/* Collapsible Supabase Redirect URL Guide */}
          <div className="pt-2 border-t border-white/10 space-y-2">
            <button
              type="button"
              onClick={() => setShowSetupGuide((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <span>Supabase Redirect URL &amp; Google Setup</span>
              {showSetupGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showSetupGuide && (
              <div className="p-3 rounded-xl bg-black/40 border border-white/10 text-[11px] text-slate-300 space-y-2">
                <p className="leading-relaxed">
                  Add these Redirect URLs in Supabase Dashboard &rarr; <em>Authentication &rarr; URL Configuration</em>, and enable Google &amp; Email under <em>Authentication &rarr; Providers</em>:
                </p>
                {oauthCallbackUrl && (
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/70 border border-white/10 text-[10px] font-mono text-amber-300 truncate">
                      {oauthCallbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyCallbackUrl}
                      aria-label="Copy OAuth callback URL"
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[10px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedCallback ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCallback ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {onOpenLoginPage && variant === 'modal' && (
        <div className="pt-2 border-t border-white/10 flex justify-center">
          <button
            type="button"
            onClick={onOpenLoginPage}
            className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
          >
            <span>Open dedicated Login page</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
