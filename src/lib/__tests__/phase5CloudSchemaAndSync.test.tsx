// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import {
  tradeToDbRecord,
  dbRecordToTrade,
  accountToDbRecord,
  dbRecordToAccount,
  instrumentToDbRecord,
  dbRecordToInstrument,
  settingsToDbRecord,
  dbRecordToSettings,
  backtestRunToDbRecord,
  dbRecordToBacktestRun,
  mergeByUpdatedAt,
} from '../tradeMappers';
import {
  Trade,
  TradingAccount,
  UserSettings,
  POIType,
} from '../../types/trade';
import { Instrument } from '../instruments/registry';
import { BacktestRunRecord } from '../db';

/**
 * Minimal offline PostgreSQL DDL state reconstructed from supabase/migrations/*.sql
 * Fails loudly on schema/mapper/enum/RLS drift without needing a live Postgres instance.
 */
function parseMigrationSchema(sqlText: string) {
  const cleanSql = sqlText.replace(/--[^\n]*/g, '');
  const tables = new Map<
    string,
    {
      columns: Map<string, string>;
      checkClauses: Map<string, string>;
      rlsEnabled: boolean;
      policies: string[];
      constraints: Set<string>;
    }
  >();

  const ensureTable = (name: string) => {
    const cleanName = name.replace(/^public\./, '').toLowerCase();
    if (!tables.has(cleanName)) {
      tables.set(cleanName, {
        columns: new Map(),
        checkClauses: new Map(),
        rlsEnabled: false,
        policies: [],
        constraints: new Set(),
      });
    }
    return tables.get(cleanName)!;
  };

  // Match CREATE TABLE [IF NOT EXISTS] public.<table> ( ... );
  const createTableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*;/gi;
  let m: RegExpExecArray | null;
  while ((m = createTableRegex.exec(cleanSql)) !== null) {
    const tbl = ensureTable(m[1]);
    const body = m[2];
    // Split top-level commas outside parens
    const defs: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < body.length; i++) {
      if (body[i] === '(') depth++;
      else if (body[i] === ')') depth--;
      else if (body[i] === ',' && depth === 0) {
        defs.push(body.slice(start, i).trim());
        start = i + 1;
      }
    }
    if (body.slice(start).trim()) defs.push(body.slice(start).trim());

    for (const def of defs) {
      if (/^(PRIMARY\s+KEY|UNIQUE|CONSTRAINT|FOREIGN\s+KEY|CHECK)\b/i.test(def)) continue;
      const colMatch = /^([a-zA-Z0-9_]+)\s+([^\s]+(?:\[\])?(?:\([^)]+\))?)/i.exec(def);
      if (colMatch) {
        const colName = colMatch[1].toLowerCase();
        const colType = colMatch[2].toLowerCase();
        tbl.columns.set(colName, colType);
        if (/REFERENCES/i.test(def)) {
          tbl.constraints.add(`${m[1].replace(/^public\./, '').toLowerCase()}_${colName}_fkey`);
        }
        const checkMatch = /CHECK\s*\(([\s\S]+)\)/i.exec(def);
        if (checkMatch) {
          tbl.checkClauses.set(colName, checkMatch[1]);
        }
      }
    }
  }

  // Match ALTER TABLE statements individually
  const statements = cleanSql.split(';');
  for (const rawStmt of statements) {
    const stmt = rawStmt.trim();
    if (!stmt) continue;

    const rlsMatch = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY$/i.exec(stmt);
    if (rlsMatch) {
      ensureTable(rlsMatch[1]).rlsEnabled = true;
      continue;
    }

    const alterTblMatch = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-zA-Z0-9_]+)\s+([\s\S]+)$/i.exec(stmt);
    if (alterTblMatch) {
      const tblName = alterTblMatch[1];
      const tbl = ensureTable(tblName);
      const rest = alterTblMatch[2];

      // ADD COLUMN [IF NOT EXISTS] <col> <type> ...
      const addColRegex = /ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)\s+([^\s,;]+(?:\[\])?(?:\([^)]+\))?)/gi;
      let ac: RegExpExecArray | null;
      while ((ac = addColRegex.exec(rest)) !== null) {
        tbl.columns.set(ac[1].toLowerCase(), ac[2].toLowerCase());
      }

      // DROP CONSTRAINT [IF EXISTS] <name>
      const dropConsRegex = /DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?([a-zA-Z0-9_]+)/gi;
      let dc: RegExpExecArray | null;
      while ((dc = dropConsRegex.exec(rest)) !== null) {
        tbl.constraints.delete(dc[1].toLowerCase());
      }

      // ALTER COLUMN <col> TYPE <type>
      const alterColRegex = /ALTER\s+COLUMN\s+([a-zA-Z0-9_]+)\s+(?:SET\s+DATA\s+)?TYPE\s+([^\s,;]+)/gi;
      let alc: RegExpExecArray | null;
      while ((alc = alterColRegex.exec(rest)) !== null) {
        tbl.columns.set(alc[1].toLowerCase(), alc[2].toLowerCase());
      }

      // ADD CONSTRAINT <name> CHECK (...)
      const addCheckMatch = /ADD\s+CONSTRAINT\s+([a-zA-Z0-9_]+)\s+CHECK\s*\(([\s\S]+)\)$/i.exec(rest);
      if (addCheckMatch) {
        const consName = addCheckMatch[1].toLowerCase();
        tbl.constraints.add(consName);
        if (consName.includes('poi_type')) tbl.checkClauses.set('poi_type', addCheckMatch[2]);
        else if (consName.includes('session')) tbl.checkClauses.set('session', addCheckMatch[2]);
        else if (consName.includes('timeframe_ltf')) tbl.checkClauses.set('timeframe_ltf', addCheckMatch[2]);
      }
    }

    const polMatch = /^CREATE\s+POLICY\s+"([^"]+)"\s+ON\s+(?:public\.)?([a-zA-Z0-9_]+)\s+([\s\S]+)$/i.exec(stmt);
    if (polMatch) {
      ensureTable(polMatch[2]).policies.push(polMatch[3]);
    }
  }

  return tables;
}

describe('Phase 5: Cloud Schema, Mappers & Merge Sync (C1-C3)', () => {
  const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');

  it('C1-C3 SQL Parity Guard: migrations satisfy every mapper column, enum CHECK constraint, TEXT FK-free IDs, and RLS policy', () => {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.length).toBeGreaterThanOrEqual(2);

    const combinedSql = files.map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8')).join('\n');
    const schema = parseMigrationSchema(combinedSql);

    // Every table must have RLS enabled + at least one auth.uid() policy
    for (const [tableName, tbl] of schema.entries()) {
      expect(tbl.rlsEnabled, `Table ${tableName} missing ENABLE ROW LEVEL SECURITY`).toBe(true);
      expect(tbl.policies.length, `Table ${tableName} missing RLS CREATE POLICY`).toBeGreaterThan(0);
      expect(
        tbl.policies.some((p) => p.includes('auth.uid()')),
        `Table ${tableName} policies do not reference auth.uid()`
      ).toBe(true);
    }

    // 1. trades columns & types & enums
    const tradesTbl = schema.get('trades')!;
    expect(tradesTbl).toBeDefined();
    expect(tradesTbl.columns.get('account_id')).toBe('text');
    expect(tradesTbl.columns.get('strategy_id')).toBe('text');
    expect(tradesTbl.constraints.has('trades_account_id_fkey')).toBe(false);
    expect(tradesTbl.constraints.has('trades_strategy_id_fkey')).toBe(false);

    const sampleTradeRecord = tradeToDbRecord(
      {
        id: 'tr-1',
        accountId: 'acc-prop-100k',
        strategyId: 'strat-custom-1',
        isBacktest: false,
        source: 'MANUAL',
        date: '2026-11-15',
        timeUTC: '08:00',
        session: 'London Kill Zone',
        pair: 'EUR/USD',
        direction: 'BUY',
        htfBias: 'Bullish',
        zone: 'Discount',
        poiType: 'Liquidity Pool',
        timeframeLTF: '15m' as any,
        timeframeMTF: '15m',
        timeframeHTF: '4h',
        entryPrice: 1.1,
        stopLossPrice: 1.098,
        takeProfitPrice: 1.106,
        riskPercentage: 1,
        accountEquity: 100000,
        riskAmountUSD: 1000,
        projectedRR: 3,
        status: 'OPEN',
        rules: {
          notRangingAlignedHTF: true,
          validPOI: true,
          volumeAndZoneConfirmation: true,
          liquiditySweep: true,
          mssConfirmed: true,
          inKillZone: true,
          noNewsBlackout: true,
          minRRMet: true,
          fixedRiskSizing: true,
          heldPerPlan: true,
        },
        ruleComplianceScore: 10,
        gateOverrides: [{ rule: 'dailyLoss', reason: 'Manual override', timestamp: 1700000000000 }],
        screenshots: [],
        mindset: 'Calm & Objective',
        notes: '',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
      'user-1'
    );

    for (const col of Object.keys(sampleTradeRecord)) {
      expect(tradesTbl.columns.has(col), `trades column missing from SQL schema: ${col}`).toBe(true);
    }

    // All POIType values allowed in CHECK
    const poiCheck = tradesTbl.checkClauses.get('poi_type') || '';
    const appPoiTypes: POIType[] = [
      'Order Block',
      'FVG',
      'IFVG',
      'Flip Zone / Breaker',
      'Supply / Demand Zone',
      'Liquidity Pool',
    ];
    for (const poi of appPoiTypes) {
      expect(poiCheck, `poi_type CHECK missing '${poi}'`).toContain(`'${poi}'`);
    }

    // Session CHECK accepts non-empty sessions (including built-ins + custom user session names)
    const sessionCheck = tradesTbl.checkClauses.get('session') || '';
    expect(sessionCheck.length).toBeGreaterThan(0);

    // 2. user_settings columns match mapper + TradingContext upsert
    const settingsTbl = schema.get('user_settings')!;
    expect(settingsTbl).toBeDefined();
    const sampleSettingsDb = settingsToDbRecord(
      {
        username: 'Odin',
        avatar: '/img.png',
        title: 'Trader',
        theme: 'infinity-gold',
        layoutDensity: 'default',
        glowBloom: true,
        showConstellations: true,
        activePairs: ['EUR/USD'],
        sessionName: 'London Kill Zone',
        sessionStartUTC: '06:00',
        sessionEndUTC: '09:00',
        enableNYSession: true,
        nySessionStartUTC: '12:00',
        nySessionEndUTC: '15:00',
        defaultRiskPercent: 1.0,
        maxDailyLosses: 3,
        maxDailyTrades: 5,
        minConfluenceRequired: 7,
        primaryTimeframe: '15m',
        timezone: 'UTC',
        rolloverHourUTC: 0,
        aiConfig: { provider: 'GEMINI', apiKey: '', model: 'gemini-test', baseUrl: '' },
      },
      'user-1'
    );
    for (const col of Object.keys(sampleSettingsDb)) {
      expect(settingsTbl.columns.has(col), `user_settings missing column: ${col}`).toBe(true);
    }

    // 3. trading_accounts columns match mapper and allow text id
    const accountsTbl = schema.get('trading_accounts')!;
    expect(accountsTbl.columns.get('id')).toBe('text');
    const sampleAccDb = accountToDbRecord(
      {
        id: 'acc-demo-primary',
        name: 'Primary',
        type: 'DEMO',
        initialBalance: 50000,
        currentBalance: 50000,
        currency: 'USD',
        transactions: [],
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
      'user-1'
    );
    for (const col of Object.keys(sampleAccDb)) {
      expect(accountsTbl.columns.has(col), `trading_accounts missing column: ${col}`).toBe(true);
    }

    // 4. user_instruments table matches mapper
    const instTbl = schema.get('user_instruments')!;
    expect(instTbl).toBeDefined();
    const sampleInstDb = instrumentToDbRecord(
      {
        symbol: 'EUR/USD',
        displayName: 'Euro / US Dollar',
        assetClass: 'forex',
        pipSize: 0.0001,
        decimals: 5,
        contractSize: 100000,
        quoteCurrency: 'USD',
        defaultSpreadPips: 0.8,
        commissionPerLotUSD: 7,
        minLot: 0.01,
        maxLot: 100,
        stepLot: 0.01,
        providerSymbol: 'EUR/USD',
        enabled: true,
        archived: false,
        sortOrder: 1,
      },
      'user-1'
    );
    for (const col of Object.keys(sampleInstDb)) {
      expect(instTbl.columns.has(col), `user_instruments missing column: ${col}`).toBe(true);
    }

    // 5. backtest_runs table matches mapper
    const runsTbl = schema.get('backtest_runs')!;
    expect(runsTbl).toBeDefined();
    const sampleRunDb = backtestRunToDbRecord(
      {
        id: 'run-1',
        hash: 'abc123',
        strategyId: 'strat-1',
        strategyName: 'ICT Test',
        symbols: ['EUR/USD'],
        dateRange: { start: '2025-01-01', end: '2025-02-01' },
        timeframe: '5m',
        sizingModel: 'RISK_PERCENT',
        sizingValue: 1,
        costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
        metrics: { winRate: 50 },
        tradesCount: 1,
        trades: [],
        sameBarAmbiguityCount: 0,
        createdAt: 1700000000000,
      },
      'user-1'
    );
    for (const col of Object.keys(sampleRunDb)) {
      expect(runsTbl.columns.has(col), `backtest_runs missing column: ${col}`).toBe(true);
    }
  });

  it('C3 Lossless round-trip (fast-check): Trade preserves non-UUID accountId, accountEquity, source, gateOverrides & Liquidity Pool', () => {
    const appTradeArb = fc.record<Trade>({
      id: fc.string({ minLength: 3, maxLength: 24 }),
      accountId: fc.option(fc.constantFrom('acc-demo-primary', 'acc-prop-ftmo', 'acc-live-1'), { nil: undefined }),
      strategyId: fc.option(fc.constantFrom('strat-ict-smc', 'strat-custom-2'), { nil: undefined }),
      isBacktest: fc.boolean(),
      source: fc.option(fc.constantFrom('MANUAL', 'ENGINE_BACKTEST', 'BACKTEST_MANUAL'), { nil: undefined }),
      date: fc.constant('2026-11-15'),
      timeUTC: fc.constant('07:45'),
      session: fc.constantFrom('London Kill Zone', 'New York Kill Zone', 'Asian Session', 'Custom NY Open'),
      pair: fc.constantFrom('EUR/USD', 'GBP/JPY', 'XAU/USD'),
      direction: fc.constantFrom('BUY', 'SELL'),
      htfBias: fc.constantFrom('Bullish', 'Bearish'),
      zone: fc.constantFrom('Discount', 'Premium'),
      poiType: fc.constantFrom('Order Block', 'FVG', 'IFVG', 'Flip Zone / Breaker', 'Supply / Demand Zone', 'Liquidity Pool'),
      timeframeLTF: fc.constantFrom('1m', '5m'),
      timeframeMTF: fc.constantFrom('15m', '1h'),
      timeframeHTF: fc.constant('4h'),
      entryPrice: fc.double({ min: 1, max: 3000, noNaN: true, noDefaultInfinity: true }),
      stopLossPrice: fc.double({ min: 1, max: 3000, noNaN: true, noDefaultInfinity: true }),
      takeProfitPrice: fc.double({ min: 1, max: 3000, noNaN: true, noDefaultInfinity: true }),
      exitPrice: fc.option(fc.double({ min: 1, max: 3000, noNaN: true, noDefaultInfinity: true }), { nil: undefined }),
      riskPercentage: fc.constantFrom(0.5, 1.0, 1.5),
      accountEquity: fc.integer({ min: 1000, max: 250000 }),
      riskAmountUSD: fc.integer({ min: 10, max: 5000 }),
      projectedRR: fc.double({ min: 0.5, max: 10, noNaN: true, noDefaultInfinity: true }),
      realizedR: fc.option(fc.double({ min: -3, max: 10, noNaN: true, noDefaultInfinity: true }), { nil: undefined }),
      pnlUSD: fc.option(fc.integer({ min: -5000, max: 25000 }), { nil: undefined }),
      status: fc.constantFrom('OPEN', 'WIN', 'LOSS', 'BREAKEVEN'),
      rules: fc.constant({
        notRangingAlignedHTF: true,
        validPOI: true,
        volumeAndZoneConfirmation: true,
        liquiditySweep: true,
        mssConfirmed: true,
        inKillZone: true,
        noNewsBlackout: true,
        minRRMet: true,
        fixedRiskSizing: true,
        heldPerPlan: true,
      }),
      ruleComplianceScore: fc.integer({ min: 0, max: 10 }),
      gateOverrides: fc.option(
        fc.array(
          fc.record({
            rule: fc.constantFrom('dailyLoss', 'trailingDrawdown', 'backdate'),
            reason: fc.constant('Supervisor approved risk exception'),
            timestamp: fc.integer({ min: 1700000000000, max: 1800000000000 }),
          }),
          { minLength: 1, maxLength: 2 }
        ),
        { nil: undefined }
      ),
      screenshots: fc.constant([]),
      mindset: fc.constantFrom('Calm & Objective', 'Focused'),
      notes: fc.string(),
      lessonsLearned: fc.string(),
      tags: fc.array(fc.string()),
      createdAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
      updatedAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
    });

    fc.assert(
      fc.property(appTradeArb, (trade) => {
        const dbRow = JSON.parse(JSON.stringify(tradeToDbRecord(trade, 'user-1')));
        const restored = dbRecordToTrade(dbRow);
        expect(restored.accountId).toBe(trade.accountId);
        expect(restored.strategyId).toBe(trade.strategyId);
        expect(restored.accountEquity).toBe(trade.accountEquity);
        expect(restored.source).toBe(trade.source);
        expect(restored.gateOverrides).toEqual(trade.gateOverrides);
        expect(restored.poiType).toBe(trade.poiType);
        expect(restored.session).toBe(trade.session);
      })
    );
  });

  it('C3 Lossless round-trip (fast-check): TradingAccount, Instrument, and UserSettings preserve all fields', () => {
    const accountArb = fc.record<TradingAccount>({
      id: fc.constantFrom('acc-demo-primary', 'acc-prop-1'),
      name: fc.string({ minLength: 1, maxLength: 40 }),
      type: fc.constantFrom('DEMO', 'LIVE', 'PROP_FIRM'),
      initialBalance: fc.integer({ min: 1000, max: 500000 }),
      currentBalance: fc.integer({ min: 1000, max: 500000 }),
      currency: fc.constantFrom('USD', 'EUR'),
      strategyId: fc.option(fc.constant('strat-ict-smc'), { nil: undefined }),
      transactions: fc.array(
        fc.record({
          id: fc.string({ minLength: 3, maxLength: 20 }),
          accountId: fc.constant('acc-demo-primary'),
          type: fc.constantFrom('DEPOSIT', 'WITHDRAWAL', 'ADJUSTMENT'),
          amount: fc.integer({ min: -10000, max: 50000 }),
          note: fc.option(fc.string({ maxLength: 30 }), { nil: undefined }),
          timestamp: fc.integer({ min: 1600000000000, max: 1800000000000 }),
        }),
        { maxLength: 3 }
      ),
      createdAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
      updatedAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
    });

    fc.assert(
      fc.property(accountArb, (acc) => {
        const dbRow = JSON.parse(JSON.stringify(accountToDbRecord(acc, 'user-1')));
        expect(dbRecordToAccount(dbRow)).toEqual(acc);
      })
    );

    const instArb = fc.record<Instrument>({
      symbol: fc.constantFrom('EUR/USD', 'GBP/JPY', 'XAU/USD'),
      displayName: fc.string({ minLength: 2, maxLength: 30 }),
      assetClass: fc.constantFrom('forex', 'metal', 'index', 'crypto'),
      pipSize: fc.constantFrom(0.0001, 0.01, 0.1),
      decimals: fc.constantFrom(2, 3, 5),
      contractSize: fc.constantFrom(100, 100000),
      quoteCurrency: fc.constantFrom('USD', 'JPY'),
      defaultSpreadPips: fc.constantFrom(0.8, 1.5, 2.0),
      commissionPerLotUSD: fc.constantFrom(0, 7),
      minLot: fc.constant(0.01),
      maxLot: fc.constant(100),
      stepLot: fc.constant(0.01),
      providerSymbol: fc.constantFrom('EUR/USD', 'GBP/JPY'),
      enabled: fc.boolean(),
      archived: fc.boolean(),
      sortOrder: fc.integer({ min: 0, max: 20 }),
    });

    fc.assert(
      fc.property(instArb, (inst) => {
        const dbRow = JSON.parse(JSON.stringify(instrumentToDbRecord(inst, 'user-1')));
        expect(dbRecordToInstrument(dbRow)).toEqual(inst);
      })
    );

    const settingsArb = fc.record<UserSettings>({
      username: fc.string({ minLength: 1, maxLength: 30 }),
      avatar: fc.constant('/avatar.png'),
      title: fc.string({ minLength: 1, maxLength: 30 }),
      theme: fc.constantFrom('infinity-gold', 'obsidian-amber', 'cyber-gold', 'titanium-slate'),
      layoutDensity: fc.constantFrom('default', 'compact', 'expanded'),
      glowBloom: fc.boolean(),
      showConstellations: fc.boolean(),
      activePairs: fc.array(fc.constantFrom('EUR/USD', 'GBP/USD', 'USD/JPY'), { minLength: 1, maxLength: 3 }),
      sessionName: fc.string({ minLength: 1, maxLength: 25 }),
      sessionStartUTC: fc.constant('06:00'),
      sessionEndUTC: fc.constant('09:00'),
      enableNYSession: fc.boolean(),
      nySessionStartUTC: fc.constant('12:00'),
      nySessionEndUTC: fc.constant('15:00'),
      defaultRiskPercent: fc.constantFrom(0.5, 1.0, 2.0),
      maxDailyLosses: fc.integer({ min: 1, max: 10 }),
      maxDailyTrades: fc.integer({ min: 1, max: 20 }),
      minConfluenceRequired: fc.integer({ min: 0, max: 10 }),
      primaryTimeframe: fc.constantFrom('1m', '5m', '15m', '1h', '4h', '1D'),
      timezone: fc.constantFrom('UTC', 'America/New_York', 'Europe/London'),
      rolloverHourUTC: fc.integer({ min: 0, max: 23 }),
      aiConfig: fc.record({
        provider: fc.constantFrom('GEMINI', 'OPENAI'),
        apiKey: fc.constant(''),
        backupApiKey: fc.constant(''),
        model: fc.constant('gemini-2.5-flash'),
        baseUrl: fc.constant(''),
      }),
    });

    fc.assert(
      fc.property(settingsArb, (s) => {
        const dbRow = JSON.parse(JSON.stringify(settingsToDbRecord(s, 'user-1')));
        expect(dbRecordToSettings(dbRow)).toEqual(s);
      })
    );
  });

  it('C3 LWW merge helper: merges per record by updatedAt and never deletes local-only records', () => {
    const local = [
      { id: 'only-local', val: 'local-only', updatedAt: 1000 },
      { id: 'both-local-newer', val: 'local-wins', updatedAt: 2000 },
      { id: 'both-cloud-newer', val: 'stale-local', updatedAt: 1000 },
    ];
    const cloud = [
      { id: 'only-cloud', val: 'cloud-only', updatedAt: 1500 },
      { id: 'both-local-newer', val: 'stale-cloud', updatedAt: 1500 },
      { id: 'both-cloud-newer', val: 'cloud-wins', updatedAt: 2500 },
    ];

    const merged = mergeByUpdatedAt(local, cloud);
    const byId = new Map(merged.map((r) => [r.id, r]));
    expect(merged).toHaveLength(4);
    expect(byId.get('only-local')?.val).toBe('local-only');
    expect(byId.get('only-cloud')?.val).toBe('cloud-only');
    expect(byId.get('both-local-newer')?.val).toBe('local-wins');
    expect(byId.get('both-cloud-newer')?.val).toBe('cloud-wins');
  });
});
