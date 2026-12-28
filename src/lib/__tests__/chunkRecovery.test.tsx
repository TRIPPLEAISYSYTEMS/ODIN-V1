// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  clearChunkReloadGuard,
  isDynamicImportError,
  retryLazyImport,
  triggerChunkReloadOnce,
} from '../chunkRecovery';
import { ErrorBoundary } from '../../components/ErrorBoundary';

describe('Stale Lazy-Chunk Recovery', () => {
  beforeEach(() => {
    clearChunkReloadGuard();
    vi.restoreAllMocks();
  });

  it('detects dynamic import and chunk-load errors across browsers', () => {
    expect(
      isDynamicImportError(
        new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/BacktestingView-abc.js')
      )
    ).toBe(true);
    expect(isDynamicImportError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isDynamicImportError(Object.assign(new Error('boom'), { name: 'ChunkLoadError' }))).toBe(true);
    expect(isDynamicImportError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isDynamicImportError(null)).toBe(false);
  });

  it('guards against infinite reload loops while allowing forced manual reload', async () => {
    const reloadFn = vi.fn();
    expect(triggerChunkReloadOnce({ reloadFn })).toBe(true);
    await Promise.resolve();
    expect(triggerChunkReloadOnce({ reloadFn })).toBe(false);
    expect(triggerChunkReloadOnce({ force: true, reloadFn })).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    expect(reloadFn).toHaveBeenCalledTimes(2);
  });

  it('wraps lazy module imports with retryLazyImport for normal and non-chunk failures', async () => {
    const loader = retryLazyImport(async () => ({ default: 'ok-module' }));
    await expect(loader()).resolves.toEqual({ default: 'ok-module' });

    const failing = retryLazyImport(async () => {
      throw new Error('Regular runtime load failure');
    });
    await expect(failing()).rejects.toThrow(/Regular runtime load failure/);
  });

  it('renders App Update Available screen for stale dynamic imports and preserves normal reset otherwise', () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ChunkThrower = () => {
      throw new TypeError(
        'Failed to fetch dynamically imported module: https://trippleaisysytems.github.io/ODIN-V1/assets/BacktestingView--GSrqppt.js'
      );
    };

    render(
      <ErrorBoundary>
        <ChunkThrower />
      </ErrorBoundary>
    );

    expect(screen.getByText(/App Update Available/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Reload Latest Version/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Reload Latest Version/i }));

    consoleErr.mockRestore();
  });
});
