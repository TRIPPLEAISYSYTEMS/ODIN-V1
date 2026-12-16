import React, { useState } from 'react';
import { DrawingToolType } from '../../types/charting';
import { DRAWING_TOOLS_METADATA } from '../../lib/charting/drawings';
import {
  MousePointer,
  TrendingUp,
  Minus,
  GitFork,
  Square,
  Type,
  Ruler,
  Trash2,
  Eye,
  EyeOff,
} from 'lucide-react';

interface DrawingToolbarProps {
  activeTool: DrawingToolType;
  onSelectTool: (tool: DrawingToolType) => void;
  showAllDrawings: boolean;
  onToggleShowAll: () => void;
  onClearDrawings: () => void;
  drawingCount: number;
}

const CATEGORIES: Array<{
  key: 'Cursor' | 'Lines' | 'Channels' | 'Fib & Gann' | 'Patterns' | 'Shapes & Text' | 'Trade & Volume';
  label: string;
  icon: React.ReactNode;
}> = [
  { key: 'Cursor', label: 'Cursor', icon: <MousePointer className="w-3.5 h-3.5" /> },
  { key: 'Lines', label: 'Trend & Lines', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { key: 'Channels', label: 'Channels & Pitchfork', icon: <Minus className="w-3.5 h-3.5" /> },
  { key: 'Fib & Gann', label: 'Fib & Gann', icon: <GitFork className="w-3.5 h-3.5" /> },
  { key: 'Patterns', label: 'Elliott & Harmonics', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { key: 'Shapes & Text', label: 'Shapes & Text', icon: <Square className="w-3.5 h-3.5" /> },
  { key: 'Trade & Volume', label: 'Positions, Measure & VP', icon: <Ruler className="w-3.5 h-3.5" /> },
];

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  onSelectTool,
  showAllDrawings,
  onToggleShowAll,
  onClearDrawings,
  drawingCount,
}) => {
  const [openCat, setOpenCat] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-center gap-1 p-1 bg-[#0b0f17] border-r border-white/10 select-none relative z-30">
      {CATEGORIES.map((cat) => {
        const tools = DRAWING_TOOLS_METADATA.filter((t) => t.category === cat.key);
        const isCatActive = tools.some((t) => t.tool === activeTool);

        return (
          <div key={cat.key} className="relative">
            <button
              type="button"
              onClick={() => {
                if (tools.length === 1) {
                  onSelectTool(tools[0].tool);
                  setOpenCat(null);
                } else {
                  setOpenCat(openCat === cat.key ? null : cat.key);
                }
              }}
              aria-label={cat.label}
              title={cat.label}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                isCatActive
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              {cat.icon}
            </button>

            {openCat === cat.key && tools.length > 1 && (
              <div className="absolute left-full top-0 ml-1.5 z-50 w-48 bg-[#0b0f17] border border-amber-500/40 rounded-xl p-1.5 shadow-2xl space-y-0.5">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-white/10">
                  {cat.label}
                </div>
                {tools.map((t) => (
                  <button
                    key={t.tool}
                    type="button"
                    onClick={() => {
                      onSelectTool(t.tool);
                      setOpenCat(null);
                    }}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-[11px] flex items-center justify-between cursor-pointer ${
                      activeTool === t.tool
                        ? 'bg-amber-500/20 text-amber-300 font-semibold'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span>{t.label}</span>
                    {t.pointsRequired > 0 && (
                      <span className="text-[10px] font-mono text-slate-400">{t.pointsRequired}pt</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="w-5 border-t border-white/10 my-1" />

      <button
        type="button"
        onClick={onToggleShowAll}
        title={showAllDrawings ? 'Hide all drawings' : 'Show all drawings'}
        aria-label={showAllDrawings ? 'Hide all drawings' : 'Show all drawings'}
        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
      >
        {showAllDrawings ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-amber-400" />}
      </button>

      {drawingCount > 0 && (
        <button
          type="button"
          onClick={onClearDrawings}
          title="Delete all drawings"
          aria-label="Delete all drawings"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-400 hover:bg-rose-500/20 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
