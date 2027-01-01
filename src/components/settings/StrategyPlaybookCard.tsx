import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CustomStrategy, StrategyRule, UserSettings } from '../../types/trade';
import {
  STRATEGY_INDICATOR_CATALOG,
  resolveStrategyIndicatorKeys,
} from '../../lib/scout/strategyIndicators';
import { MAX_TRADINGVIEW_STUDIES } from '../../lib/charting/tradingViewStudies';

interface StrategyPlaybookCardProps {
  strategy: CustomStrategy;
  settings: UserSettings;
  isActivePlaybook: boolean;
  canDelete: boolean;
  onSave: (id: string, updates: Partial<CustomStrategy>) => void;
  onUpdateSettings: (updates: Partial<UserSettings>) => void;
  onSetActivePlaybook: (id: string) => void;
  onOpenFullBuilder: (id: string) => void;
  onDelete: (id: string) => void;
}

const CATEGORY_OPTIONS = [
  'General / Multi-Strategy',
  'ICT / SMC',
  'Trend Following',
  'Breakout / Momentum',
  'Mean Reversion',
  'Price Action',
  'Custom Playbook',
];

export const StrategyPlaybookCard: React.FC<StrategyPlaybookCardProps> = ({
  strategy,
  settings,
  isActivePlaybook,
  canDelete,
  onSave,
  onUpdateSettings,
  onSetActivePlaybook,
  onOpenFullBuilder,
  onDelete,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const [name, setName] = useState(strategy.name);
  const [category, setCategory] = useState(strategy.category);
  const [description, setDescription] = useState(strategy.description);
  const [minTargetRR, setMinTargetRR] = useState(String(strategy.minTargetRR));
  const [timeframesStr, setTimeframesStr] = useState(strategy.preferredTimeframes.join(', '));
  const [rules, setRules] = useState<StrategyRule[]>(strategy.rules || []);
  const [indicatorKeys, setIndicatorKeys] = useState<string[]>(() =>
    resolveStrategyIndicatorKeys(strategy, settings.strategyIndicators)
  );
  const [limitWarning, setLimitWarning] = useState<string | null>(null);

  const isScoutActive = settings.activeScoutStrategyId === strategy.id;
  const savedIndicatorKeys = resolveStrategyIndicatorKeys(strategy, settings.strategyIndicators);

  const handleToggleExpand = () => {
    if (!expanded) {
      setName(strategy.name);
      setCategory(strategy.category);
      setDescription(strategy.description);
      setMinTargetRR(String(strategy.minTargetRR));
      setTimeframesStr(strategy.preferredTimeframes.join(', '));
      setRules(strategy.rules ? strategy.rules.map((r) => ({ ...r })) : []);
      setIndicatorKeys(resolveStrategyIndicatorKeys(strategy, settings.strategyIndicators));
      setLimitWarning(null);
      setSavedFlag(false);
      setConfirmDelete(false);
    }
    setExpanded((prev) => !prev);
  };

  const handleAddRule = () => {
    setRules((prev) => [
      ...prev,
      { id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label: '', isRequired: true },
    ]);
  };

  const handleToggleIndicator = (key: string) => {
    setLimitWarning(null);
    setIndicatorKeys((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key);
      }
      if (prev.length >= MAX_TRADINGVIEW_STUDIES) {
        setLimitWarning(`Up to ${MAX_TRADINGVIEW_STUDIES} indicators can be assigned per strategy.`);
        return prev;
      }
      return [...prev, key];
    });
  };

  const handleSave = () => {
    const cleanName = name.trim() || strategy.name;
    const parsedRR = parseFloat(minTargetRR);
    const safeRR = Number.isFinite(parsedRR) && parsedRR >= 0.5 ? Math.min(20, parsedRR) : strategy.minTargetRR;
    const cleanTimeframes = timeframesStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanRules = rules
      .map((r) => ({ ...r, label: r.label.trim() }))
      .filter((r) => r.label.length > 0);

    onSave(strategy.id, {
      name: cleanName,
      category,
      description: description.trim() || strategy.description,
      minTargetRR: safeRR,
      preferredTimeframes: cleanTimeframes.length > 0 ? cleanTimeframes : strategy.preferredTimeframes,
      rules: cleanRules,
    });

    onUpdateSettings({
      strategyIndicators: {
        ...(settings.strategyIndicators || {}),
        [strategy.id]: indicatorKeys,
      },
    });

    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1800);
  };

  return (
    <div
      className={`p-4 rounded-2xl border space-y-2.5 transition-all glass-tile-subtle ${
        expanded ? 'border-amber-400/50 bg-black/50' : 'border-white/10 bg-black/40'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-white text-sm">{strategy.name}</span>
            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[10px] font-mono text-slate-300">
              {strategy.category}
            </span>
            {isActivePlaybook && (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-[10px] font-mono font-bold text-amber-300">
                Active
              </span>
            )}
            {isScoutActive && (
              <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/40 text-[10px] font-mono font-bold text-sky-300">
                Scout
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">{strategy.description}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400 pt-0.5">
            <span className="text-amber-400 font-bold">Min 1:{strategy.minTargetRR} RR</span>
            <span>Timeframes: {strategy.preferredTimeframes.join(' · ') || 'Not set'}</span>
            <span>{strategy.rules?.length || 0} rules</span>
            <span>{savedIndicatorKeys.length} indicators</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleExpand}
            aria-expanded={expanded}
            aria-label={`Edit ${strategy.name}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-xs font-semibold text-amber-300 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{expanded ? 'Close' : 'Edit'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => onOpenFullBuilder(strategy.id)}
            title="Open in full Strategy Builder (PDFs, diagrams & AI rule extraction)"
            aria-label={`Open ${strategy.name} in full Strategy Builder`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Builder</span>
          </button>
        </div>
      </div>

      {strategy.attachments && strategy.attachments.length > 0 && !expanded && (
        <div className="flex flex-wrap gap-2 pt-1">
          {strategy.attachments.map((att) => (
            <a
              key={att.id}
              href={att.url}
              download={att.name}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-lg bg-white/5 text-[11px] text-amber-300 font-mono border border-white/10 flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-rose-400" />
              <span>{att.name}</span>
            </a>
          ))}
        </div>
      )}

      {/* Inline Strategy Settings Editor (NO nested <form> — sits inside SettingsPanel form) */}
      {expanded && (
        <div className="pt-3 mt-2 border-t border-white/10 space-y-4 font-mono text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Strategy Name</label>
              <input
                type="text"
                aria-label={`${strategy.name} name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Category</label>
              <select
                aria-label={`${strategy.name} category`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-slate-900 text-white">
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-slate-400 block mb-1">Description / Core Edge</label>
            <textarea
              rows={2}
              aria-label={`${strategy.name} description`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Minimum R:R Target (1:X)</label>
              <input
                type="number"
                min="0.5"
                max="20"
                step="0.1"
                aria-label={`${strategy.name} minimum RR`}
                value={minTargetRR}
                onChange={(e) => setMinTargetRR(e.target.value)}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-amber-300 font-bold focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Preferred Timeframes (comma separated)</label>
              <input
                type="text"
                aria-label={`${strategy.name} timeframes`}
                value={timeframesStr}
                onChange={(e) => setTimeframesStr(e.target.value)}
                placeholder="e.g. 4h, 1h, 15m, 5m"
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          {/* Rules Checklist */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-amber-300 font-bold uppercase tracking-wider text-[11px]">
                Checklist Rules ({rules.length})
              </span>
              <button
                type="button"
                onClick={handleAddRule}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 text-[11px] font-bold cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Rule</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {rules.map((rule, idx) => (
                <div key={rule.id} className="flex items-center gap-2 p-1.5 rounded-xl bg-black/35 border border-white/10">
                  <span className="text-[10px] text-slate-400 w-5 text-center shrink-0">#{idx + 1}</span>
                  <input
                    type="text"
                    aria-label={`Rule ${idx + 1} for ${strategy.name}`}
                    value={rule.label}
                    onChange={(e) =>
                      setRules((prev) =>
                        prev.map((r) => (r.id === rule.id ? { ...r, label: e.target.value } : r))
                      )
                    }
                    placeholder="Describe entry/confluence condition..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setRules((prev) =>
                        prev.map((r) => (r.id === rule.id ? { ...r, isRequired: !r.isRequired } : r))
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[10px] border cursor-pointer shrink-0 ${
                      rule.isRequired
                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                        : 'bg-white/5 border-white/10 text-slate-400'
                    }`}
                  >
                    {rule.isRequired ? 'Required' : 'Optional'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove rule ${idx + 1}`}
                    onClick={() => setRules((prev) => prev.filter((r) => r.id !== rule.id))}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {rules.length === 0 && (
                <p className="text-[11px] text-slate-400 italic">No rules yet. Click Add Rule to build this playbook checklist.</p>
              )}
            </div>
          </div>

          {/* Strategy-Specific Indicators */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sky-300 font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Strategy Indicators ({indicatorKeys.length}/{MAX_TRADINGVIEW_STUDIES})</span>
              </span>
              {indicatorKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIndicatorKeys([])}
                  className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer"
                >
                  Clear Indicators
                </button>
              )}
            </div>
            {limitWarning && (
              <div className="text-[11px] text-amber-300">{limitWarning}</div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {STRATEGY_INDICATOR_CATALOG.map((opt) => {
                const selected = indicatorKeys.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={selected}
                    title={opt.description}
                    onClick={() => handleToggleIndicator(opt.key)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                      selected
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-semibold'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              {!isActivePlaybook && (
                <button
                  type="button"
                  onClick={() => onSetActivePlaybook(strategy.id)}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-amber-500/15 border border-white/10 text-[11px] text-slate-200 cursor-pointer"
                >
                  Set Active Playbook
                </button>
              )}
              {!isScoutActive && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ activeScoutStrategyId: strategy.id })}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-sky-500/15 border border-white/10 text-[11px] text-sky-200 cursor-pointer"
                >
                  Use for Scout
                </button>
              )}
              {canDelete && (
                confirmDelete ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDelete(strategy.id)}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1.5 rounded-xl bg-white/5 text-slate-300 text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`Delete ${strategy.name}`}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-[11px] text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savedFlag ? 'Saved!' : 'Save Strategy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
