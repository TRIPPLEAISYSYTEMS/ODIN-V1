// @vitest-environment node
import { describe, it, expect } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';

async function withServer(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = createApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

const VALID_COACH_PAYLOAD = {
  telemetrySummary: {
    totalClosedTrades: 5,
    tiltRiskScore: 64,
    tiltStatus: 'TILT_WARNING',
    checklistEdgeDeltaR: 2.1,
    fullChecklistWinRate: 75,
    fullChecklistAvgR: 1.5,
    incompleteChecklistWinRate: 20,
    incompleteChecklistAvgR: -0.6,
    postLossWinRate: 0,
    postLossAvgR: -1.0,
    freshWinRate: 67,
    freshAvgR: 1.1,
    disciplineErosionScore: 4.5,
    earlyExitLeaksCount: 1,
    topChecklistEdges: [
      { label: 'HTF bias & liquidity sweep aligned', deltaAvgR: 1.8, checkedCount: 4 },
    ],
    mindsetStats: [
      { mindset: 'Calm & Objective', count: 3, winRate: 66.7, avgR: 1.1, avgCompliance: 9.3 },
      { mindset: 'Revenge Bias', count: 2, winRate: 0, avgR: -1.0, avgCompliance: 4.5 },
    ],
  },
  recentTrades: [
    {
      pair: 'EUR/USD',
      direction: 'BUY',
      status: 'LOSS',
      realizedR: -1,
      mindset: 'Revenge Bias',
      ruleComplianceScore: 4,
      date: '2026-12-10',
      poiType: 'Order Block',
      notes: 'Chased breakout after stop-out',
    },
  ],
  question: 'How do I stop post-loss revenge re-entries?',
};

describe('POST /api/ai/coach endpoint', () => {
  it('validates input with CoachAnalysisInputSchema and returns structured coaching JSON from AI', async () => {
    const fakeGeminiFactory = () => ({
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            headlineSummary: 'Revenge Bias drops expectancy by -2.1R relative to full checklist setups.',
            tiltDiagnosis: {
              riskLevel: 'TILT_WARNING',
              triggerPatterns: ['Immediate post-loss re-entry', 'Checklist skips'],
              correctiveProtocol: 'Take a 20-minute screen break after any loss.',
            },
            checklistEdgeInsights: {
              strongestHabit: 'HTF bias & liquidity sweep aligned',
              costliestSkip: 'Skipping Pre-Trading Checklist sign-off',
              recommendation: 'Enable strict pre-trading checklist enforcement in Settings.',
            },
            actionableDrills: ['Log emotion rating before limit order', 'Set 15m timer post-SL'],
            tradeDebrief: 'Avoid chasing London continuation after an early stop-out.',
          }),
        }),
      },
    });

    await withServer(
      {
        geminiClientFactory: fakeGeminiFactory,
        allowMissingVaultConfig: true,
      },
      async (baseUrl) => {
        // 1. Invalid payload -> 400
        const badRes = await fetch(`${baseUrl}/api/ai/coach`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'AIzaSyFakeTestKey12345',
          },
          body: JSON.stringify({ invalid: true }),
        });
        expect(badRes.status).toBe(400);

        // 2. Valid payload -> 200 structured response
        const okRes = await fetch(`${baseUrl}/api/ai/coach`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'AIzaSyFakeTestKey12345',
          },
          body: JSON.stringify(VALID_COACH_PAYLOAD),
        });
        expect(okRes.status).toBe(200);
        const json: any = await okRes.json();
        expect(json.success).toBe(true);
        expect(json.coaching.headlineSummary).toContain('Revenge Bias drops expectancy');
        expect(json.coaching.tiltDiagnosis.riskLevel).toBe('TILT_WARNING');
        expect(json.coaching.actionableDrills).toHaveLength(2);
      }
    );
  });

  it('returns 502 when upstream AI output is unparseable non-JSON text', async () => {
    const badOutputFactory = () => ({
      models: {
        generateContent: async () => ({
          text: 'Sorry, I cannot output JSON right now.',
        }),
      },
    });

    await withServer(
      {
        geminiClientFactory: badOutputFactory,
        allowMissingVaultConfig: true,
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/ai/coach`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'AIzaSyFakeTestKey12345',
          },
          body: JSON.stringify(VALID_COACH_PAYLOAD),
        });
        expect(res.status).toBe(502);
        const json: any = await res.json();
        expect(json.error).toMatch(/unstructured output/i);
      }
    );
  });
});
