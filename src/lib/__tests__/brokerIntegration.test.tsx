// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'node:http';
import {
  BrokerBridgeService,
  generateMtEaScript,
  validateCustomRestUrl,
  verifyBridgeTokenConstantTime,
} from '../server/brokerBridge';
import { mapBrokerDealToTrade } from '../brokerClient';
import { reconcileTradePnL } from '../executionEngine';
import { createApp } from '../server/app';
import { BrokerConnectionsCard } from '../../components/settings/BrokerConnectionsCard';
import { NativeExecutionModal } from '../../components/journal/NativeExecutionModal';
import type { BrokerConnectionPublic } from '../../types/broker';

describe('Native Broker & MetaTrader (MT4/MT5) Integration', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('enforces constant-time bridge token checks, tenant isolation, credential secrecy, and SSRF blocks', () => {
    const svc = new BrokerBridgeService();
    const { connection, oneTimeBridgeToken } = svc.createConnection('user-a', {
      accountId: 'acc-prop-1',
      label: 'FTMO 100K MT5',
      platform: 'MT5_EA',
      accountMode: 'PROP_FIRM',
      brokerName: 'FTMO',
      brokerAccountId: '52100001',
      serverName: 'FTMO-Server2',
      executionEnabled: true,
    });

    expect(oneTimeBridgeToken).toMatch(/^odin_mt_/);
    // Secret token is NEVER leaked in listConnections/getConnection
    const listed = svc.listConnections('user-a');
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(oneTimeBridgeToken!);

    // Tenant isolation: user-b cannot read, update, or delete user-a connection
    expect(svc.listConnections('user-b')).toHaveLength(0);
    expect(svc.getConnection('user-b', connection.id)).toBeNull();
    expect(svc.updateConnection('user-b', connection.id, { label: 'Hijacked' })).toBeNull();
    expect(svc.deleteConnection('user-b', connection.id)).toBe(false);

    // Bridge auth rejects wrong/missing tokens
    expect(svc.authenticateBridge(connection.id, undefined)).toBeNull();
    expect(svc.authenticateBridge(connection.id, 'wrong-token')).toBeNull();
    expect(svc.authenticateBridge(connection.id, oneTimeBridgeToken)).not.toBeNull();
    expect(verifyBridgeTokenConstantTime('abc', undefined)).toBe(false);

    // Custom REST SSRF validation blocks private, loopback, metadata, and HTTP URLs
    expect(() => validateCustomRestUrl('http://broker.example.com')).toThrow(/HTTPS/i);
    expect(() => validateCustomRestUrl('https://127.0.0.1/api')).toThrow(/blocked/i);
    expect(() => validateCustomRestUrl('https://localhost:8080/api')).toThrow(/blocked/i);
    expect(() => validateCustomRestUrl('https://169.254.169.254/latest')).toThrow(/blocked/i);
    expect(() => validateCustomRestUrl('https://10.0.0.5/api')).toThrow(/blocked/i);
    expect(() => validateCustomRestUrl('https://192.168.1.10/api')).toThrow(/blocked/i);
    expect(validateCustomRestUrl('https://api.mybroker.com/v1/')).toBe('https://api.mybroker.com/v1');
  });

  it('completes full MT5 EA Bridge lifecycle: heartbeat -> queued order (idempotent) -> poll -> ack -> BROKER_CONFIRMED trade map', async () => {
    const svc = new BrokerBridgeService();
    const { connection, oneTimeBridgeToken } = svc.createConnection('user-a', {
      accountId: 'acc-prop-1',
      label: 'FundedNext 50K',
      platform: 'MT5_EA',
      accountMode: 'PROP_FIRM',
      brokerName: 'FundedNext',
      executionEnabled: true,
    });

    const eaConn = svc.authenticateBridge(connection.id, oneTimeBridgeToken)!;
    const snap = svc.handleBridgeHeartbeat(eaConn, {
      connectionId: connection.id,
      balance: 50000,
      equity: 50120,
      margin: 400,
      freeMargin: 49720,
      currency: 'USD',
      leverage: 100,
      openPositions: [
        {
          ticketId: '987654',
          symbol: 'EUR/USD',
          side: 'BUY',
          quantity: 0.5,
          unit: 'LOTS',
          openPrice: 1.1,
          openedAt: '2026-12-31T10:00:00.123456Z',
        },
      ],
      recentDeals: [
        {
          brokerExecutionId: 'deal-555',
          orderId: 'ord-555',
          symbol: 'EUR/USD',
          side: 'BUY',
          entryPrice: 1.1,
          exitPrice: 1.102,
          quantity: 1,
          unit: 'LOTS',
          entryExecutedAt: '2026-12-31T09:00:00.100000Z',
          exitExecutedAt: '2026-12-31T09:30:00.200000Z',
          commission: 7,
          swap: -1.5,
          grossPnL: 200,
        },
      ],
    });
    expect(snap.equity).toBe(50120);
    expect(snap.recentDeals).toHaveLength(1);

    // Execute queues command (UNVERIFIED until EA ack arrives!)
    const exec1 = await svc.executeOrder('user-a', connection.id, {
      clientOrderId: 'cli-order-1',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.5,
      unit: 'LOTS',
      stopLoss: 1.098,
      takeProfit: 1.105,
      userConfirmed: true,
    });
    expect(exec1.status).toBe('QUEUED');
    expect(exec1.provenance).toBe('UNVERIFIED');

    // Duplicate clientOrderId is idempotent
    const execDup = await svc.executeOrder('user-a', connection.id, {
      clientOrderId: 'cli-order-1',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.5,
      unit: 'LOTS',
      userConfirmed: true,
    });
    expect(execDup.command?.id).toBe(exec1.command?.id);

    // EA polls command and sends confirmed broker fill ack
    const polled = svc.pollBridgeCommands(eaConn);
    expect(polled).toHaveLength(1);
    expect(polled[0].status).toBe('DISPATCHED');

    const acked = svc.acknowledgeBridgeCommand(eaConn, {
      connectionId: connection.id,
      commandId: polled[0].id,
      status: 'EXECUTED',
      brokerOrderId: 'mt-ord-77',
      brokerExecutionId: 'mt-deal-88',
      fillPrice: 1.1001,
      filledQuantity: 0.5,
      commission: 3.5,
      executedAt: '2026-12-31T10:05:00.123456Z',
    });
    expect(acked?.status).toBe('EXECUTED');
    expect(acked?.fillPrice).toBe(1.1001);

    // Map confirmed closed deal into honest ODIN Trade
    const mappedTrade = mapBrokerDealToTrade(snap.recentDeals[0], svc.getConnection('user-a', connection.id)!, 50120);
    expect(mappedTrade.execution?.provenance).toBe('BROKER_CONFIRMED');
    expect(mappedTrade.execution?.costs.commission.status).toBe('KNOWN');
    expect(mappedTrade.execution?.costs.otherFees.status).toBe('UNKNOWN');
    expect(mappedTrade.rawBrokerEvents).toHaveLength(1);
    const recon = reconcileTradePnL(mappedTrade);
    expect(recon.grossPnL.value).toBe(200);
    expect(recon.netPnL.status).toBe('KNOWN');
    // Commission 7 + swap cost 1.5 = 8.5 -> Net = 191.5
    expect(recon.netPnL.value).toBe(191.5);
  });

  it('generates MQL5 and MQL4 EA bridge scripts without embedding plaintext tokens', () => {
    const mq5 = generateMtEaScript('MT5_EA', {
      connectionId: 'brk-test-123456',
      serverBaseUrl: 'https://odin.example.com/',
    });
    expect(mq5.filename.endsWith('.mq5')).toBe(true);
    expect(mq5.content).toContain('/api/brokers/mt/bridge/heartbeat');
    expect(mq5.content).toContain('input string OdinBridgeToken  = ""');
    expect(mq5.content).toContain('https://odin.example.com');

    const mq4 = generateMtEaScript('MT4_EA', {
      connectionId: 'brk-test-654321',
      serverBaseUrl: 'https://odin.example.com',
    });
    expect(mq4.filename.endsWith('.mq4')).toBe(true);
    expect(mq4.content).toContain('/api/brokers/mt/bridge/commands');
    expect(mq4.content).toContain('input string OdinBridgeToken  = ""');
  });

  it('executes OANDA v20 & MetaApi Cloud calls via safeFetch mock and respects executionEnabled=false', async () => {
    const fetchMock = vi.fn(async (url: any, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('/summary')) {
        return new Response(
          JSON.stringify({ account: { balance: '10000', NAV: '10050', currency: 'USD', marginRate: '0.02' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('/openTrades')) {
        return new Response(JSON.stringify({ trades: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('/orders') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            orderCreateTransaction: { id: '101', time: '2026-12-31T10:00:00Z' },
            orderFillTransaction: { id: '102', units: '1000', price: '1.1005', commission: '-0.12', time: '2026-12-31T10:00:00.250Z' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('/account-information')) {
        return new Response(
          JSON.stringify({ balance: 100000, equity: 100450, currency: 'USD', leverage: 100 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('/positions')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    });

    const svc = new BrokerBridgeService({ fetchImpl: fetchMock as any, isCloudMode: false });
    const { connection: oandaConn } = svc.createConnection('user-a', {
      accountId: 'acc-live-1',
      label: 'OANDA Live',
      platform: 'OANDA',
      accountMode: 'LIVE',
      brokerName: 'OANDA',
      brokerAccountId: '101-001-999',
      apiToken: 'oanda-secret-token',
      oandaEnvironment: 'practice',
      executionEnabled: false,
    });

    const syncRes = await svc.syncAccount('user-a', oandaConn.id);
    expect(syncRes.ok).toBe(true);
    expect(syncRes.snapshot?.equity).toBe(10050);

    // Execution disabled must reject
    const blocked = await svc.executeOrder('user-a', oandaConn.id, {
      clientOrderId: 'oanda-ord-1',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 1000,
      unit: 'BASE_UNITS',
      userConfirmed: true,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe('REJECTED');

    // Enable execution and confirm real OANDA fill response
    svc.updateConnection('user-a', oandaConn.id, { executionEnabled: true });
    const filled = await svc.executeOrder('user-a', oandaConn.id, {
      clientOrderId: 'oanda-ord-2',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 1000,
      unit: 'BASE_UNITS',
      userConfirmed: true,
    });
    expect(filled.ok).toBe(true);
    expect(filled.status).toBe('EXECUTED');
    expect(filled.provenance).toBe('BROKER_CONFIRMED');
    expect(filled.fillPrice).toBe(1.1005);
    expect(filled.commission).toBe(0.12);

    const { connection: metaConn } = svc.createConnection('user-a', {
      accountId: 'acc-prop-2',
      label: 'FTMO MetaApi',
      platform: 'METAAPI',
      accountMode: 'PROP_FIRM',
      brokerName: 'FTMO',
      brokerAccountId: 'meta-acc-id',
      apiToken: 'meta-token',
      metaApiRegion: 'london',
    });
    const metaSync = await svc.syncAccount('user-a', metaConn.id);
    expect(metaSync.ok).toBe(true);
    expect(metaSync.snapshot?.balance).toBe(100000);
  });

  it('enforces bridge token auth and confirmation schema on Express /api/brokers/* routes', async () => {
    const brokerBridge = new BrokerBridgeService();
    const app = createApp({ brokerBridge });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const createRes = await fetch(`${base}/api/brokers/connections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: 'acc-1',
          label: 'FTMO MT5',
          platform: 'MT5_EA',
          accountMode: 'PROP_FIRM',
          brokerName: 'FTMO',
          executionEnabled: true,
        }),
      });
      expect(createRes.status).toBe(201);
      const { connection, oneTimeBridgeToken } = (await createRes.json()) as any;

      // Bad token => 401
      const badHb = await fetch(`${base}/api/brokers/mt/bridge/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-ODIN-Bridge-Token': 'bad' },
        body: JSON.stringify({ connectionId: connection.id, balance: 10000, equity: 10000, openPositions: [], recentDeals: [] }),
      });
      expect(badHb.status).toBe(401);

      // Good token => 200
      const okHb = await fetch(`${base}/api/brokers/mt/bridge/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-ODIN-Bridge-Token': oneTimeBridgeToken },
        body: JSON.stringify({ connectionId: connection.id, balance: 10000, equity: 10050, openPositions: [], recentDeals: [] }),
      });
      expect(okHb.status).toBe(200);

      // Order missing userConfirmed=true => 400
      const unconfirmed = await fetch(`${base}/api/brokers/connections/${connection.id}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientOrderId: 'ord-no-confirm',
          symbol: 'EUR/USD',
          side: 'BUY',
          orderType: 'MARKET',
          quantity: 0.1,
          unit: 'LOTS',
          userConfirmed: false,
        }),
      });
      expect(unconfirmed.status).toBe(400);

      // EA script endpoint returns .mq5
      const eaRes = await fetch(`${base}/api/brokers/connections/${connection.id}/ea-script`);
      expect(eaRes.status).toBe(200);
      const eaJson = (await eaRes.json()) as any;
      expect(eaJson.filename).toMatch(/\.mq5$/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('renders BrokerConnectionsCard and enforces explicit confirmation in NativeExecutionModal', async () => {
    const conn: BrokerConnectionPublic = {
      id: 'brk-ui-1',
      userId: 'user-a',
      accountId: 'acc-prop-1',
      label: 'FTMO 100K',
      platform: 'MT5_EA',
      accountMode: 'PROP_FIRM',
      brokerName: 'FTMO',
      brokerAccountId: '52100001',
      executionEnabled: true,
      autoSyncEnabled: true,
      credentialLast4: '',
      bridgeTokenLast4: 'abcd',
      currency: 'USD',
      status: 'AWAITING_EA',
      createdAt: '2026-12-31T10:00:00Z',
      updatedAt: '2026-12-31T10:00:00Z',
    };

    const mockFetch = vi.fn(async (url: any) => {
      if (String(url).includes('/api/brokers/connections')) {
        return new Response(JSON.stringify({ connections: [conn], snapshots: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', mockFetch);

    render(
      <BrokerConnectionsCard
        accounts={[
          {
            id: 'acc-prop-1',
            name: 'FTMO Challenge',
            type: 'PROP_FIRM',
            initialBalance: 100000,
            currentBalance: 100000,
            currency: 'USD',
            transactions: [],
            createdAt: 1700000000000,
            updatedAt: 1700000000000,
          },
        ]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('FTMO 100K')).toBeTruthy();
    });
    expect(screen.getByText('PROP_FIRM')).toBeTruthy();

    // NativeExecutionModal keeps submit disabled until user checks confirmation box
    render(
      <NativeExecutionModal
        isOpen={true}
        connections={[conn]}
        onClose={() => {}}
      />
    );

    const submitBtn = screen.getByRole('button', { name: /Queue MT Order/i }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    expect(screen.getAllByText(/PROP FIRM ACCOUNT/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(submitBtn.disabled).toBe(false);
  });

  it('handles MetaApi & Custom REST execution, OANDA working/rejected orders, token rotation, and deletion', async () => {
    const fetchMock = vi.fn(async (url: any, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('/trade') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        if (body.symbol === 'BAD/PAIR') {
          return new Response(
            JSON.stringify({ numericCode: 10016, message: 'Invalid stops' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ orderId: 'm-ord-1', positionId: 'm-pos-1', message: 'Accepted' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('api.mybroker.com/v1/account')) {
        return new Response(
          JSON.stringify({ balance: 25000, equity: 25200, currency: 'USD', openPositions: [], recentDeals: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('api.mybroker.com/v1/orders') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        if (body.symbol === 'REJECT/ME') {
          return new Response('Insufficient margin', { status: 400 });
        }
        return new Response(
          JSON.stringify({
            brokerOrderId: 'cr-ord-1',
            brokerExecutionId: 'cr-exec-1',
            fillPrice: 1.2505,
            filledQuantity: 0.5,
            executedAt: '2026-12-31T11:00:00.123456Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('/orders') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        if (body.order?.type === 'LIMIT') {
          return new Response(
            JSON.stringify({ orderCreateTransaction: { id: 'o-lim-1', time: '2026-12-31T11:05:00Z' } }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Rejected by OANDA', { status: 400 });
      }
      return new Response('Not found', { status: 404 });
    });

    const svc = new BrokerBridgeService({ fetchImpl: fetchMock as any, isCloudMode: false });

    // MetaApi execute (accepted + rejected)
    const { connection: meta } = svc.createConnection('user-x', {
      accountId: 'acc-meta',
      label: 'MetaApi Prop',
      platform: 'METAAPI',
      accountMode: 'PROP_FIRM',
      brokerName: 'FTMO',
      brokerAccountId: 'm-123',
      apiToken: 'tok-meta',
      executionEnabled: true,
    });
    const metaOk = await svc.executeOrder('user-x', meta.id, {
      clientOrderId: 'meta-c-1',
      symbol: 'EUR/USD',
      side: 'SELL',
      orderType: 'MARKET',
      quantity: 0.2,
      unit: 'LOTS',
      stopLoss: 1.11,
      takeProfit: 1.09,
      userConfirmed: true,
    });
    expect(metaOk.ok).toBe(true);
    expect(metaOk.provenance).toBe('BROKER_CONFIRMED');

    const metaFail = await svc.executeOrder('user-x', meta.id, {
      clientOrderId: 'meta-c-2',
      symbol: 'BAD/PAIR',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 0.2,
      unit: 'LOTS',
      requestedPrice: 1.05,
      userConfirmed: true,
    });
    expect(metaFail.ok).toBe(false);
    expect(metaFail.status).toBe('REJECTED');

    // Custom REST sync + execute (filled + rejected)
    const { connection: custom } = svc.createConnection('user-x', {
      accountId: 'acc-custom',
      label: 'Custom Broker',
      platform: 'CUSTOM_REST',
      accountMode: 'LIVE',
      brokerName: 'MyBroker',
      customBaseUrl: 'https://api.mybroker.com/v1',
      apiToken: 'tok-custom',
      executionEnabled: true,
    });
    const customSync = await svc.syncAccount('user-x', custom.id);
    expect(customSync.ok).toBe(true);
    expect(customSync.snapshot?.equity).toBe(25200);

    const customFill = await svc.executeOrder('user-x', custom.id, {
      clientOrderId: 'cr-c-1',
      symbol: 'GBP/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.5,
      unit: 'LOTS',
      userConfirmed: true,
    });
    expect(customFill.ok).toBe(true);
    expect(customFill.provenance).toBe('BROKER_CONFIRMED');
    expect(customFill.fillPrice).toBe(1.2505);

    const customFail = await svc.executeOrder('user-x', custom.id, {
      clientOrderId: 'cr-c-2',
      symbol: 'REJECT/ME',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 5,
      unit: 'LOTS',
      userConfirmed: true,
    });
    expect(customFail.ok).toBe(false);
    expect(customFail.status).toBe('REJECTED');

    // OANDA working limit (UNVERIFIED) + rejection
    const { connection: oanda } = svc.createConnection('user-x', {
      accountId: 'acc-oanda',
      label: 'OANDA Live',
      platform: 'OANDA',
      accountMode: 'LIVE',
      brokerName: 'OANDA',
      brokerAccountId: '001-001',
      apiToken: 'tok-oanda',
      oandaEnvironment: 'live',
      executionEnabled: true,
    });
    const oandaLim = await svc.executeOrder('user-x', oanda.id, {
      clientOrderId: 'oa-lim-1',
      symbol: 'EUR/USD',
      side: 'SELL',
      orderType: 'LIMIT',
      quantity: 1000,
      unit: 'BASE_UNITS',
      requestedPrice: 1.12,
      stopLoss: 1.125,
      takeProfit: 1.11,
      userConfirmed: true,
    });
    expect(oandaLim.ok).toBe(true);
    expect(oandaLim.status).toBe('QUEUED');
    expect(oandaLim.provenance).toBe('UNVERIFIED');

    const oandaRej = await svc.executeOrder('user-x', oanda.id, {
      clientOrderId: 'oa-rej-1',
      symbol: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 1000,
      unit: 'BASE_UNITS',
      userConfirmed: true,
    });
    expect(oandaRej.ok).toBe(false);
    expect(oandaRej.status).toBe('REJECTED');

    // MT token rotation + delete cleanup
    const { connection: mt, oneTimeBridgeToken: firstTok } = svc.createConnection('user-x', {
      accountId: 'acc-mt',
      label: 'MT4 Rotate',
      platform: 'MT4_EA',
      accountMode: 'DEMO',
      brokerName: 'IC Markets',
    });
    const rotated = svc.updateConnection('user-x', mt.id, { rotateBridgeToken: true });
    expect(rotated?.oneTimeBridgeToken).toBeTruthy();
    expect(rotated?.oneTimeBridgeToken).not.toBe(firstTok);
    expect(svc.authenticateBridge(mt.id, firstTok)).toBeNull();
    expect(svc.authenticateBridge(mt.id, rotated!.oneTimeBridgeToken)).not.toBeNull();
    expect(svc.deleteConnection('user-x', mt.id)).toBe(true);
    expect(svc.getConnection('user-x', mt.id)).toBeNull();
  });

  it('exercises BrokerConnectionsCard create/test/sync/toggle/rotate/download/delete and NativeExecutionModal submit', async () => {
    const baseConn: BrokerConnectionPublic = {
      id: 'brk-flow-1',
      userId: 'user-a',
      accountId: 'acc-prop-1',
      label: 'FTMO Flow MT5',
      platform: 'MT5_EA',
      accountMode: 'PROP_FIRM',
      brokerName: 'FTMO',
      brokerAccountId: '52109999',
      executionEnabled: true,
      autoSyncEnabled: true,
      credentialLast4: '',
      bridgeTokenLast4: '9999',
      currency: 'USD',
      status: 'CONNECTED',
      createdAt: '2026-12-31T10:00:00Z',
      updatedAt: '2026-12-31T10:00:00Z',
    };

    const snap = {
      connectionId: baseConn.id,
      balance: 100000,
      equity: 100500,
      currency: 'USD',
      openPositions: [],
      recentDeals: [],
      lastSyncAt: '2026-12-31T10:05:00Z',
    };

    const mockFetch = vi.fn(async (url: any, init?: RequestInit) => {
      const s = String(url);
      if (s.endsWith('/api/brokers/connections') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ connections: [], snapshots: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.endsWith('/api/brokers/connections') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ connection: baseConn, oneTimeBridgeToken: 'odin_mt_onetime123' }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes('/test')) {
        return new Response(JSON.stringify({ ok: true, status: 'CONNECTED', message: 'Connected OK', snapshot: snap }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes('/sync')) {
        return new Response(JSON.stringify({ ok: true, status: 'CONNECTED', message: 'Synced OK', snapshot: snap }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes('/ea-script')) {
        return new Response(JSON.stringify({ filename: 'ODIN_FTMO.mq5', content: '// mq5' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes(`/api/brokers/connections/${baseConn.id}`) && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body || '{}'));
        return new Response(
          JSON.stringify({
            connection: { ...baseConn, executionEnabled: body.executionEnabled ?? baseConn.executionEnabled },
            ...(body.rotateBridgeToken ? { oneTimeBridgeToken: 'odin_mt_rotated456' } : {}),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (s.includes(`/api/brokers/connections/${baseConn.id}`) && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes('/orders') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            status: 'QUEUED',
            provenance: 'UNVERIFIED',
            clientOrderId: 'cli-ui-1',
            message: 'Queued for MT5 EA terminal.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', mockFetch);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:ea-script');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const onSyncDeals = vi.fn();
    const onExecuted = vi.fn();

    render(
      <BrokerConnectionsCard
        accounts={[
          {
            id: 'acc-prop-1',
            name: 'FTMO Challenge',
            type: 'PROP_FIRM',
            initialBalance: 100000,
            currentBalance: 100000,
            currency: 'USD',
            transactions: [],
            createdAt: 1700000000000,
            updatedAt: 1700000000000,
          },
        ]}
        onSyncDeals={onSyncDeals}
      />
    );

    fireEvent.click(screen.getAllByRole('button', { name: /Connect Broker/i })[0]);
    fireEvent.change(screen.getByPlaceholderText(/FTMO, FundedNext, OANDA/i), {
      target: { value: 'FTMO' },
    });
    fireEvent.change(screen.getByPlaceholderText(/FTMO 100K Phase 1/i), {
      target: { value: 'FTMO Flow MT5' },
    });
    fireEvent.submit(screen.getByPlaceholderText(/FTMO 100K Phase 1/i).closest('form')!);

    await waitFor(() => {
      expect(screen.getByText('FTMO Flow MT5')).toBeTruthy();
      expect(screen.getByText('odin_mt_onetime123')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Test$/i }));
    await waitFor(() => expect(screen.getByText('Connected OK')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /^Sync$/i }));
    await waitFor(() => expect(onSyncDeals).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /Exec: ON/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Exec: OFF/i })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /^EA$/i }));
    await waitFor(() => expect(screen.getByText(/Downloaded ODIN_FTMO\.mq5/i)).toBeTruthy());

    fireEvent.click(screen.getByTitle(/Rotate MT4\/MT5 Bridge Token/i));
    await waitFor(() => expect(screen.getByText('odin_mt_rotated456')).toBeTruthy());

    fireEvent.click(screen.getByTitle(/Disconnect broker/i));
    await waitFor(() => expect(screen.queryByText('FTMO Flow MT5')).toBeNull());

    // Submit confirmed order via NativeExecutionModal
    render(
      <NativeExecutionModal
        isOpen={true}
        connections={[baseConn]}
        onClose={() => {}}
        onExecuted={onExecuted}
      />
    );
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Queue MT Order/i }));
    await waitFor(() => {
      expect(onExecuted).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Queued for MT5 EA terminal/i)).toBeTruthy();
    });
  });
});
