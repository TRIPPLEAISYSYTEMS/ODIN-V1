import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    test: {
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary', 'lcov'],
        include: ['src/**/*.{ts,tsx}'],
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/**/__tests__/**',
          'src/types/**',
          'src/main.tsx',
          'src/vite-env.d.ts',
        ],
        thresholds: {
          lines: 68,
          statements: 66,
          'src/lib/backtest/engine.ts': {
            lines: 90,
            statements: 90,
          },
          'src/lib/riskGate.ts': {
            lines: 90,
            statements: 90,
          },
        },
      },
    },
  })
);
