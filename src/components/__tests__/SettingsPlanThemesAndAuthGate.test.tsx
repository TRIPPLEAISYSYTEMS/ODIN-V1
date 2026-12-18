// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    configured: true,
    session: null as any,
    signOut: vi.fn(async () => {
      mockAuth.session = null;
      return { error: null };
    }),
  },
}));

vi.mock('../../lib/supabase', () => ({
  get isSupabaseConfigured() {
    return mockAuth.configured;
  },
  get supabase() {
    return mockAuth.configured
      ? {
          auth: {
            getSession: vi.fn(async () => ({ data: { session: mockAuth.session } })),
            onAuthStateChange: vi.fn(() => ({
              data: { subscription: { unsubscribe: vi.fn() } },
            })),
            signOut: mockAuth.signOut,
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
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: mockAuth.configured, url: 'https://proj.supabase.co' })),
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
import { SettingsPanel } from '../SettingsPanel';
import { RiskRulesHub } from '../RiskRulesHub';
import App from '../../App';

describe('Editable Trade Plan & Rules, Real Theme Switching, and Auth Gate Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    mockAuth.configured = true;
    mockAuth.session = null;
    mockAuth.signOut.mockClear();
    document.documentElement.removeAttribute('data-odin-theme');
    document.documentElement.removeAttribute('data-odin-glow');
    document.documentElement.removeAttribute('data-odin-density');
    window.history.replaceState({}, '', '/');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('displays current Trade Plan & Rules in Settings, allows editing them, and syncs live to RiskRulesHub', async () => {
    render(
      <TradingProvider>
        <SettingsPanel mode="page" />
        <RiskRulesHub />
      </TradingProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Risk Rules & Trade Plan/i }));

    // Current plan summary is visible right inside Settings
    expect(screen.getByRole('region', { name: /Current Active Trade Plan and Rules/i })).toBeDefined();

    // Edit Title & Min RR
    fireEvent.change(screen.getByLabelText(/Trade Plan Title/i), {
      target: { value: 'London Breakout Institutional Playbook' },
    });
    fireEvent.change(screen.getByLabelText(/Minimum Target R:R Ratio/i), {
      target: { value: '3.5' },
    });

    // Add a custom execution rule
    fireEvent.change(screen.getByLabelText(/New trade plan rule/i), {
      target: { value: 'Wait for 5m displacement candle close before entry' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Rule/i }));

    // Verify synced immediately in Settings summary & RiskRulesHub
    await waitFor(() => {
      expect(screen.getAllByText('London Breakout Institutional Playbook').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText(/Wait for 5m displacement candle close before entry/i).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText(/Target 1:3\.5 RR/i)).toBeDefined();
    });
  });

  it('applies real theme, glow, and layout density attributes to <html> immediately on selection', async () => {
    render(
      <TradingProvider>
        <SettingsPanel mode="page" />
      </TradingProvider>
    );

    expect(document.documentElement.dataset.odinTheme).toBe('infinity-gold');
    expect(document.documentElement.dataset.odinGlow).toBe('on');

    fireEvent.click(screen.getByRole('button', { name: /Theme & Glow/i }));

    fireEvent.click(screen.getByRole('button', { name: /Cyber Cyan & Norse/i }));
    await waitFor(() => {
      expect(document.documentElement.dataset.odinTheme).toBe('cyber-gold');
    });

    fireEvent.click(screen.getByRole('button', { name: /Titanium Slate/i }));
    await waitFor(() => {
      expect(document.documentElement.dataset.odinTheme).toBe('titanium-slate');
    });

    fireEvent.click(screen.getByRole('button', { name: /Compact/i }));
    await waitFor(() => {
      expect(document.documentElement.dataset.odinDensity).toBe('compact');
    });

    const glowCheckbox = screen.getByLabelText(/Accent Edge Glow Bloom/i) as HTMLInputElement;
    fireEvent.click(glowCheckbox);
    await waitFor(() => {
      expect(document.documentElement.dataset.odinGlow).toBe('off');
    });
  });

  it('allows public legal pages from Login screen while blocking protected views until login', async () => {
    const { container } = render(<App />);

    expect(await screen.findByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
    expect(container.querySelector('header')).toBeNull();

    // Navigate to Privacy Policy from Login page
    fireEvent.click(screen.getAllByRole('button', { name: /^Privacy Policy$/i })[0]);
    expect(await screen.findByRole('button', { name: /Back to Sign In/i })).toBeDefined();
    expect(container.querySelector('header')).toBeNull();

    // Return cleanly to Sign In
    fireEvent.click(screen.getByRole('button', { name: /Back to Sign In/i }));
    expect(await screen.findByRole('heading', { name: /Cloud Sign In/i })).toBeDefined();
  });
});
