import React from 'react';
import { BacktestingView } from './BacktestingView';

interface AiBacktestingStudioProps {
  onClose?: () => void;
  onTradesImported?: (count: number) => void;
}

export const AiBacktestingStudio: React.FC<AiBacktestingStudioProps> = () => {
  return <BacktestingView />;
};
