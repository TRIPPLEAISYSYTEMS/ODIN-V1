// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { StrategyPlaybookCard } from '../../components/settings/StrategyPlaybookCard';
import { THEME_OPTIONS } from '../../components/SettingsPanel';
import { SETTINGS_THEME_VALUES } from '../validation/dbRowSchemas';
import { DEFAULT_USER_SETTINGS, type CustomStrategy } from '../../types/trade';

const sampleStrategy: CustomStrategy = {
  id: 'strat-ict-smc',
  name: 'ICT / SMC Precision Playbook',
  category: 'ICT / SMC',
  description: 'Liquidity Sweep, FVG, OB mitigation & LTF MSS.',
  minTargetRR: 2,
  preferredTimeframes: ['4h', '1h', '15m', '5m'],
  rules: [
    { id: 'r1', label: 'HTF bias aligned', isRequired: true },
    { id: 'r2', label: 'Liquidity sweep confirmed', isRequired: false },
  ],
  attachments: [],
  createdAt: Date.now(),
};

describe('StrategyPlaybookCard inline editor and God/Light/Dark themes', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('edits strategy settings, rules, and indicators inline and triggers save/builder/delete callbacks', () => {
    const onSave = vi.fn();
    const onUpdateSettings = vi.fn();
    const onSetActivePlaybook = vi.fn();
    const onOpenFullBuilder = vi.fn();
    const onDelete = vi.fn();

    render(
      <StrategyPlaybookCard
        strategy={sampleStrategy}
        settings={{ ...DEFAULT_USER_SETTINGS, strategyIndicators: {} }}
        isActivePlaybook={false}
        canDelete={true}
        onSave={onSave}
        onUpdateSettings={onUpdateSettings}
        onSetActivePlaybook={onSetActivePlaybook}
        onOpenFullBuilder={onOpenFullBuilder}
        onDelete={onDelete}
      />
    );

    // Open inline editor
    fireEvent.click(screen.getByRole('button', { name: /Edit ICT \/ SMC Precision Playbook/i }));

    // Edit core fields
    fireEvent.change(screen.getByLabelText(/ICT \/ SMC Precision Playbook name/i), {
      target: { value: 'ICT Silver Bullet' },
    });
    fireEvent.change(screen.getByLabelText(/ICT \/ SMC Precision Playbook category/i), {
      target: { value: 'Breakout / Momentum' },
    });
    fireEvent.change(screen.getByLabelText(/ICT \/ SMC Precision Playbook description/i), {
      target: { value: 'NY AM kill zone FVG entry.' },
    });
    fireEvent.change(screen.getByLabelText(/ICT \/ SMC Precision Playbook minimum RR/i), {
      target: { value: '3.2' },
    });
    fireEvent.change(screen.getByLabelText(/ICT \/ SMC Precision Playbook timeframes/i), {
      target: { value: '15m, 5m, 1m' },
    });

    // Add a new rule, toggle requirement, remove rule #2
    fireEvent.click(screen.getByRole('button', { name: /Add Rule/i }));
    fireEvent.change(screen.getByLabelText(/Rule 3 for ICT \/ SMC Precision Playbook/i), {
      target: { value: 'Displacement candle close' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /^Required$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Remove rule 2/i }));

    // Assign an indicator
    fireEvent.click(screen.getByRole('button', { name: /^FVG$/i }));

    // Save inline changes
    fireEvent.click(screen.getByRole('button', { name: /Save Strategy/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      'strat-ict-smc',
      expect.objectContaining({
        name: 'ICT Silver Bullet',
        category: 'Breakout / Momentum',
        description: 'NY AM kill zone FVG entry.',
        minTargetRR: 3.2,
        preferredTimeframes: ['15m', '5m', '1m'],
        rules: [
          expect.objectContaining({ label: 'HTF bias aligned', isRequired: false }),
          expect.objectContaining({ label: 'Displacement candle close', isRequired: true }),
        ],
      })
    );
    expect(onUpdateSettings).toHaveBeenCalledWith({
      strategyIndicators: { 'strat-ict-smc': ['fvg'] },
    });

    // Active / Scout / Builder / Delete confirmation actions
    fireEvent.click(screen.getByRole('button', { name: /Set Active Playbook/i }));
    expect(onSetActivePlaybook).toHaveBeenCalledWith('strat-ict-smc');

    fireEvent.click(screen.getByRole('button', { name: /Use for Scout/i }));
    expect(onUpdateSettings).toHaveBeenCalledWith({ activeScoutStrategyId: 'strat-ict-smc' });

    fireEvent.click(screen.getByRole('button', { name: /Open ICT \/ SMC Precision Playbook in full Strategy Builder/i }));
    expect(onOpenFullBuilder).toHaveBeenCalledWith('strat-ict-smc');

    fireEvent.click(screen.getByRole('button', { name: /Delete ICT \/ SMC Precision Playbook/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Delete/i }));
    expect(onDelete).toHaveBeenCalledWith('strat-ict-smc');
  });

  it('registers God Mode (infinity-gold), Light Mode, and Dark Mode while preserving existing themes', () => {
    const byId = new Map(THEME_OPTIONS.map((t) => [t.id, t]));
    expect(byId.get('infinity-gold')?.name).toBe('God Mode (Default)');
    expect(byId.get('light-prism')?.name).toBe('Light Mode');
    expect(byId.get('dark-glacial')?.name).toBe('Dark Mode');
    expect(byId.has('obsidian-amber')).toBe(true);
    expect(byId.has('cyber-gold')).toBe(true);
    expect(byId.has('titanium-slate')).toBe(true);

    expect(SETTINGS_THEME_VALUES).toContain('infinity-gold');
    expect(SETTINGS_THEME_VALUES).toContain('light-prism');
    expect(SETTINGS_THEME_VALUES).toContain('dark-glacial');
  });
});
