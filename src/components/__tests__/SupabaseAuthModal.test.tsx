// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';

const { authState } = vi.hoisted(() => ({
  authState: {
    configured: true,
    embedded: true,
    session: null as any,
    signInWithOAuth: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signOut: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
  },
}));

vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() {
    return authState.configured;
  },
  get supabase() {
    return authState.configured
      ? {
          auth: {
      getSession: vi.fn(async () => ({ data: { session: authState.session } })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signInWithOAuth: authState.signInWithOAuth,
      exchangeCodeForSession: authState.exchangeCodeForSession,
      signInWithPassword: authState.signInWithPassword,
      signUp: authState.signUp,
      signInWithOtp: authState.signInWithOtp,
      verifyOtp: authState.verifyOtp,
      signOut: authState.signOut,
            resetPasswordForEmail: authState.resetPasswordForEmail,
            updateUser: authState.updateUser,
          },
          from: vi.fn(() => ({
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(async () => ({ data: [], error: null })),
                single: vi.fn(async () => ({ data: null, error: { code: 'PGRST116' } })),
              })),
            })),
            upsert: vi.fn(async () => ({ error: null })),
          })),
        }
      : null;
  },
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => authState.embedded,
  initSupabaseRuntime: vi.fn(async () => ({ configured: true, url: 'https://proj.supabase.co' })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

vi.mock('../../lib/db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: vi.fn().mockResolvedValue(undefined),
  saveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
}));

import { TradingProvider } from '../../context/TradingContext';
import { SupabaseAuthModal } from '../SupabaseAuthModal';

describe('SupabaseAuthModal — Google OAuth & Email Authentication', () => {
  beforeEach(() => {
    localStorage.clear();
    authState.configured = true;
    authState.embedded = true;
    authState.session = null;
    authState.signInWithOAuth.mockReset();
    authState.exchangeCodeForSession.mockReset();
    authState.signInWithPassword.mockReset();
    authState.signUp.mockReset();
    authState.signInWithOtp.mockReset();
    authState.verifyOtp.mockReset();
    authState.signOut.mockReset();
    authState.resetPasswordForEmail.mockReset();
    authState.updateUser.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('starts Google OAuth PKCE popup flow, rejects untrusted postMessage origins, and exchanges trusted PKCE code', async () => {
    const fakePopup: any = {
      closed: false,
      location: { href: 'about:blank' },
      close: vi.fn(() => {
        fakePopup.closed = true;
      }),
    };
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(fakePopup);

    authState.signInWithOAuth.mockResolvedValue({
      data: {
        provider: 'google',
        url: 'https://proj.supabase.co/auth/v1/authorize?provider=google',
      },
      error: null,
    });
    authState.exchangeCodeForSession.mockResolvedValue({
      data: { session: { user: { id: 'g-1', email: 'trader@gmail.com' } } },
      error: null,
    });

    const onClose = vi.fn();
    render(
      <TradingProvider>
        <SupabaseAuthModal isOpen={true} onClose={onClose} />
      </TradingProvider>
    );

    const googleBtn = screen.getByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn);

    await waitFor(() => {
      expect(authState.signInWithOAuth).toHaveBeenCalledWith({
        provider: 'google',
        options: {
          redirectTo: 'https://example.com/auth-callback.html',
          skipBrowserRedirect: true,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });
    });

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(fakePopup.location.href).toBe('https://proj.supabase.co/auth/v1/authorize?provider=google');

    // Untrusted origin message MUST be ignored
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://attacker.example',
          source: fakePopup,
          data: { type: 'ODIN_SUPABASE_AUTH_CODE', code: 'evil-code' },
        })
      );
    });
    expect(authState.exchangeCodeForSession).not.toHaveBeenCalled();

    // Trusted same-origin message from the active popup MUST exchange PKCE code
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: fakePopup,
          data: { type: 'ODIN_SUPABASE_AUTH_CODE', code: 'pkce-code-123', flowId: 'flow-xyz' },
        })
      );
    });

    await waitFor(() => {
      expect(authState.exchangeCodeForSession).toHaveBeenCalledWith('pkce-code-123', { flowId: 'flow-xyz' });
    });
    expect(screen.getByText(/Signed in with Google successfully/i)).toBeDefined();
  });

  it('uses standard full-page redirect (no popup window) when running outside an iframe', async () => {
    authState.embedded = false;
    const openSpy = vi.spyOn(window, 'open');
    const assignMock = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, assign: assignMock },
    });

    try {
      authState.signInWithOAuth.mockResolvedValue({
        data: {
          provider: 'google',
          url: 'https://proj.supabase.co/auth/v1/authorize?provider=google',
        },
        error: null,
      });

      render(
        <TradingProvider>
          <SupabaseAuthModal isOpen={true} onClose={vi.fn()} />
        </TradingProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));

      await waitFor(() => {
        expect(authState.signInWithOAuth).toHaveBeenCalledWith({
          provider: 'google',
          options: {
            redirectTo: 'https://example.com/',
            skipBrowserRedirect: true,
            queryParams: {
              access_type: 'offline',
              prompt: 'select_account',
            },
          },
        });
      });

      expect(openSpy).not.toHaveBeenCalled();
      expect(assignMock).toHaveBeenCalledWith('https://proj.supabase.co/auth/v1/authorize?provider=google');
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('supports Email + Password sign in and passwordless Email Code (OTP) verification', async () => {
    authState.signInWithPassword.mockResolvedValue({
      data: { session: { user: { id: 'e-1', email: 'alice@odin.trade' } } },
      error: null,
    });
    authState.signInWithOtp.mockResolvedValue({ data: {}, error: null });
    authState.verifyOtp.mockResolvedValue({
      data: { session: { user: { id: 'e-1', email: 'alice@odin.trade' } } },
      error: null,
    });

    render(
      <TradingProvider>
        <SupabaseAuthModal isOpen={true} onClose={vi.fn()} />
      </TradingProvider>
    );

    // 1. Password login
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'alice@odin.trade' } });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'supersecret123' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In with Email/i }));

    await waitFor(() => {
      expect(authState.signInWithPassword).toHaveBeenCalledWith({
        email: 'alice@odin.trade',
        password: 'supersecret123',
      });
    });

    // 2. Switch to Email Code (Magic Link / OTP)
    fireEvent.click(screen.getByRole('button', { name: /Email Code/i }));
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'bob@odin.trade' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Email Sign-In Code/i }));

    await waitFor(() => {
      expect(authState.signInWithOtp).toHaveBeenCalledWith({
        email: 'bob@odin.trade',
        options: {
          emailRedirectTo: 'https://example.com/',
          shouldCreateUser: true,
        },
      });
    });

    // Enter 6-digit OTP code
    const otpInput = await screen.findByLabelText(/6-Digit Verification Code/i);
    fireEvent.change(otpInput, { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify Code/i }));

    await waitFor(() => {
      expect(authState.verifyOtp).toHaveBeenCalledWith({
        email: 'bob@odin.trade',
        token: '654321',
        type: 'email',
      });
    });
  });

  it('displays Google profile info when authenticated and signs out cleanly', async () => {
    authState.session = {
      user: {
        id: 'google-user-99',
        email: 'jane.trader@gmail.com',
        app_metadata: { provider: 'google' },
        user_metadata: {
          full_name: 'Jane Trader',
          avatar_url: 'https://lh3.googleusercontent.com/a/default-user',
        },
      },
    };
    authState.signOut.mockResolvedValue({ error: null });

    render(
      <TradingProvider>
        <SupabaseAuthModal isOpen={true} onClose={vi.fn()} />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Jane Trader')).toBeDefined();
    });
    expect(screen.getByText('jane.trader@gmail.com')).toBeDefined();
    expect(screen.getByText(/Google OAuth · RLS Active/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Sign Out/i }));
    await waitFor(() => {
      expect(authState.signOut).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps Continue with Google button clickable (not faded/disabled) when Supabase env is unconfigured and omits in-app credential inputs', async () => {
    authState.configured = false;

    render(
      <TradingProvider>
        <SupabaseAuthModal isOpen={true} onClose={vi.fn()} />
      </TradingProvider>
    );

    expect(screen.queryByLabelText(/Supabase Project URL/i)).toBeNull();
    expect(screen.queryByLabelText(/Supabase Anon Key/i)).toBeNull();

    const googleBtn = screen.getByRole('button', { name: /Continue with Google/i }) as HTMLButtonElement;
    expect(googleBtn.disabled).toBe(false);
    expect(googleBtn.className).not.toContain('disabled:opacity-50');

    fireEvent.click(googleBtn);

    expect(
      await screen.findByText(/Configure SUPABASE_URL and SUPABASE_ANON_KEY in your app environment secrets/i)
    ).toBeDefined();
  });
});
