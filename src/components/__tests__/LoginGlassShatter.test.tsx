// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { mockSignInWithOAuth, authState } = vi.hoisted(() => ({
  mockSignInWithOAuth: vi.fn(),
  authState: { configured: true },
}));

vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() {
    return authState.configured;
  },
  supabase: {
    auth: {
      signInWithOAuth: mockSignInWithOAuth,
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
          single: vi.fn().mockResolvedValue({ data: null, error: null }),
        })),
      })),
    })),
  },
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => true,
}));

vi.mock('../../context/ConsentContext', () => ({
  useConsent: () => ({ openPreferences: vi.fn() }),
}));

import { TradingProvider } from '../../context/TradingContext';
import { LoginPageView } from '../LoginPageView';

describe('LoginPageView cracked glass shatter on Google sign-in', () => {
  beforeEach(() => {
    authState.configured = true;
    mockSignInWithOAuth.mockReset();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('triggers the shatter overlay when Continue with Google is clicked and restores if OAuth fails', async () => {
    let rejectOAuth!: (err: Error) => void;
    mockSignInWithOAuth.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectOAuth = reject;
      })
    );

    vi.stubGlobal('open', vi.fn(() => ({ closed: false, close: vi.fn(), focus: vi.fn(), location: { href: '' } })));

    render(
      <TradingProvider>
        <LoginPageView />
      </TradingProvider>
    );

    expect(screen.queryByTestId('glass-shatter-overlay')).toBeNull();

    const googleBtn = screen.getByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn, { clientX: 640, clientY: 280 });

    await waitFor(() => {
      expect(screen.getByTestId('glass-shatter-overlay')).toBeDefined();
    });

    rejectOAuth(new Error('OAuth cancelled'));

    await waitFor(() => {
      expect(screen.queryByTestId('glass-shatter-overlay')).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain('OAuth cancelled');
    });
  });
});
