import React, { Component, ErrorInfo, ReactNode } from 'react';
import * as Sentry from '@sentry/react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { isDynamicImportError, triggerChunkReloadOnce } from '../lib/chunkRecovery';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught Error Boundary Exception:', error, errorInfo);
    Sentry.captureException(error, {
      extra: {
        componentStack: errorInfo.componentStack,
        isChunkError: isDynamicImportError(error),
      },
    });
    if (isDynamicImportError(error)) {
      triggerChunkReloadOnce();
    }
  }

  private handleReset = () => {
    if (isDynamicImportError(this.state.error)) {
      triggerChunkReloadOnce({ force: true });
      return;
    }
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      const isChunkError = isDynamicImportError(this.state.error);
      return (
        <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full p-8 rounded-3xl glass-tile border border-rose-500/40 space-y-4 shadow-[0_0_50px_rgba(244,63,94,0.2)]">
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 w-fit mx-auto">
              <AlertCircle className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-extrabold text-white font-mono uppercase">
              {isChunkError ? 'App Update Available' : 'System Application Exception'}
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed font-mono">
              {isChunkError
                ? 'A newer version of ODIN was deployed while this tab was open. Reload to load the latest module safely (your saved data and API keys stay intact).'
                : `An unexpected UI error occurred: ${this.state.error?.message || 'Unknown error'}`}
            </p>
            <button
              onClick={this.handleReset}
              className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs font-mono transition-all cursor-pointer flex items-center justify-center gap-2 mx-auto"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isChunkError ? 'Reload Latest Version' : 'Reset & Reload View'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
