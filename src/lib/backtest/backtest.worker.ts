import {
  BacktestConfig,
  BacktestResult,
  BacktestCancelledError,
  runDeterministicBacktest,
} from './engine';

export type WorkerInboundMessage =
  | { type: 'RUN'; runId: string; config: BacktestConfig }
  | { type: 'CANCEL'; runId: string };

export type WorkerOutboundMessage =
  | { type: 'PROGRESS'; runId: string; processedBars: number; totalBars: number; percent: number }
  | { type: 'RESULT'; runId: string; result: BacktestResult }
  | { type: 'CANCELLED'; runId: string; message: string }
  | { type: 'ERROR'; runId: string; message: string };

export function createWorkerMessageProcessor(postMessageFn: (msg: WorkerOutboundMessage) => void) {
  const cancelledRuns = new Set<string>();

  return function handleMessage(msg: WorkerInboundMessage) {
    if (msg.type === 'CANCEL') {
      cancelledRuns.add(msg.runId);
      return;
    }

    if (msg.type === 'RUN') {
      try {
        const result = runDeterministicBacktest(msg.config, {
          onProgress: (info) => {
            postMessageFn({
              type: 'PROGRESS',
              runId: msg.runId,
              processedBars: info.processedBars,
              totalBars: info.totalBars,
              percent: info.percent,
            });
          },
          shouldCancel: () => cancelledRuns.has(msg.runId),
        });
        postMessageFn({ type: 'RESULT', runId: msg.runId, result });
      } catch (err: any) {
        if (err instanceof BacktestCancelledError || err?.name === 'BacktestCancelledError') {
          postMessageFn({
            type: 'CANCELLED',
            runId: msg.runId,
            message: err?.message || 'Backtest cancelled',
          });
        } else {
          postMessageFn({
            type: 'ERROR',
            runId: msg.runId,
            message: err?.message || 'Worker execution failed',
          });
        }
      } finally {
        cancelledRuns.delete(msg.runId);
      }
    }
  };
}

const g: any = typeof self !== 'undefined' ? self : globalThis;
if (typeof g.addEventListener === 'function' && typeof window === 'undefined') {
  const processMessage = createWorkerMessageProcessor((outMsg) => {
    g.postMessage(outMsg);
  });
  g.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
    processMessage(event.data);
  };
}
