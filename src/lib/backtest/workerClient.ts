import {
  BacktestConfig,
  BacktestResult,
  BacktestCancelledError,
  runDeterministicBacktest,
} from './engine';
import {
  WorkerInboundMessage,
  WorkerOutboundMessage,
  createWorkerMessageProcessor,
} from './backtest.worker';

export interface BacktestProgressInfo {
  processedBars: number;
  totalBars: number;
  percent: number;
}

export interface BacktestWorkerRunOptions {
  onProgress?: (info: BacktestProgressInfo) => void;
  workerFactory?: () => Worker;
}

export interface BacktestWorkerHandle {
  promise: Promise<BacktestResult>;
  cancel: () => void;
}

/**
 * Runs deterministic backtest in a dedicated Web Worker when available in the browser
 * (or injected Worker factory), falling back cleanly through the identical worker message protocol
 * in non-DOM test environments so both paths execute identically and support progress + cancel.
 */
export function runBacktestWithWorkerProtocol(
  config: BacktestConfig,
  options: BacktestWorkerRunOptions = {}
): BacktestWorkerHandle {
  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const canUseWebWorker = Boolean(options.workerFactory) || typeof Worker !== 'undefined';

  let fallbackCancelled = false;

  if (canUseWebWorker) {
    let worker: Worker | null = null;
    let settled = false;
    let rejectRef: ((err: Error) => void) | null = null;

    const promise = new Promise<BacktestResult>((resolve, reject) => {
      rejectRef = reject;
      let receivedMessage = false;
      try {
        worker = options.workerFactory
          ? options.workerFactory()
          : new Worker(new URL('./backtest.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        // Fallback to async cancel-aware protocol if bundler/test environment rejects Worker instantiation
        setTimeout(() => {
          if (fallbackCancelled || settled) {
            settled = true;
            reject(new BacktestCancelledError('Backtest cancelled by user'));
            return;
          }
          runViaProtocolLoop(runId, config, options, resolve, reject, () => fallbackCancelled);
        }, 0);
        return;
      }

      worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        const msg = event.data;
        if (!msg || msg.runId !== runId) return;
        receivedMessage = true;
        if (msg.type === 'PROGRESS') {
          options.onProgress?.({
            processedBars: msg.processedBars,
            totalBars: msg.totalBars,
            percent: msg.percent,
          });
        } else if (msg.type === 'RESULT') {
          settled = true;
          worker?.terminate();
          resolve(msg.result);
        } else if (msg.type === 'CANCELLED') {
          settled = true;
          worker?.terminate();
          reject(new BacktestCancelledError(msg.message));
        } else if (msg.type === 'ERROR') {
          settled = true;
          worker?.terminate();
          reject(new Error(msg.message));
        }
      };

      worker.onerror = (err: ErrorEvent) => {
        if (settled) return;
        worker?.terminate();
        if (!receivedMessage && !options.workerFactory) {
          // If native browser Worker fails to initialize in strict sandbox/CSP iframe, run via identical protocol loop
          setTimeout(() => {
            if (fallbackCancelled || settled) {
              settled = true;
              reject(new BacktestCancelledError('Backtest cancelled by user'));
              return;
            }
            settled = true;
            runViaProtocolLoop(runId, config, options, resolve, reject, () => fallbackCancelled);
          }, 0);
          return;
        }
        settled = true;
        reject(new Error(err?.message || 'Backtest Web Worker crashed'));
      };

      const startMsg: WorkerInboundMessage = { type: 'RUN', runId, config };
      worker.postMessage(startMsg);
    });

    return {
      promise,
      cancel: () => {
        fallbackCancelled = true;
        if (!settled) {
          settled = true;
          if (worker) {
            try {
              worker.postMessage({ type: 'CANCEL', runId } satisfies WorkerInboundMessage);
            } catch {}
            worker.terminate();
          }
          rejectRef?.(new BacktestCancelledError('Backtest cancelled by user'));
        }
      },
    };
  }

  let cancelled = false;
  let rejectFallback: ((err: Error) => void) | null = null;
  let settledFallback = false;
  const promise = new Promise<BacktestResult>((resolve, reject) => {
    rejectFallback = reject;
    const process = createWorkerMessageProcessor((msg) => {
      if (msg.type === 'PROGRESS') {
        options.onProgress?.({
          processedBars: msg.processedBars,
          totalBars: msg.totalBars,
          percent: msg.percent,
        });
      } else if (msg.type === 'RESULT') {
        settledFallback = true;
        resolve(msg.result);
      } else if (msg.type === 'CANCELLED') {
        settledFallback = true;
        reject(new BacktestCancelledError(msg.message));
      } else if (msg.type === 'ERROR') {
        settledFallback = true;
        reject(new Error(msg.message));
      }
    });

    setTimeout(() => {
      if (cancelled || settledFallback) {
        if (!settledFallback) {
          settledFallback = true;
          reject(new BacktestCancelledError('Backtest cancelled by user'));
        }
        return;
      }
      process({ type: 'RUN', runId, config });
    }, 0);
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      if (!settledFallback) {
        settledFallback = true;
        rejectFallback?.(new BacktestCancelledError('Backtest cancelled by user'));
      }
    },
  };
}

function runViaProtocolLoop(
  _runId: string,
  config: BacktestConfig,
  options: BacktestWorkerRunOptions,
  resolve: (r: BacktestResult) => void,
  reject: (e: Error) => void,
  isCancelled: () => boolean
) {
  try {
    const res = runDeterministicBacktest(config, {
      onProgress: options.onProgress,
      shouldCancel: isCancelled,
    });
    resolve(res);
  } catch (err: any) {
    reject(err instanceof Error ? err : new Error(String(err)));
  }
}
