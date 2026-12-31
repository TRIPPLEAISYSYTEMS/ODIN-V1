import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
  UploadCloud,
  RefreshCw,
  CheckCircle2,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Download,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import type {
  CustomStrategy,
  StrategyAttachment,
  StrategyRule,
  UserSettings,
} from '../../types/trade';
import { MAX_TRADINGVIEW_STUDIES } from '../../lib/charting/tradingViewStudies';
import {
  STRATEGY_INDICATOR_CATALOG,
  resolveStrategyIndicatorKeys,
  type StrategyIndicatorCategory,
} from '../../lib/scout/strategyIndicators';
import { storeMediaFile, resolveMediaDataUrl, removeMediaUrl } from '../../lib/mediaStorage';
import { extractJsonFromAiTextClient, postAiEndpointWithFallback } from '../../lib/clientAiRouter';
import { ResolvedMediaImage, ResolvedMediaLink } from '../MediaElements';

export interface InlineStrategiesEditorProps {
  strategies: CustomStrategy[];
  settings: UserSettings;
  availablePairs: string[];
  userId?: string | null;
  onUpdateStrategy: (id: string, updates: Partial<CustomStrategy>) => void;
  onCreateStrategy: (stratData: Omit<CustomStrategy, 'id' | 'createdAt'>) => CustomStrategy;
  onDeleteStrategy: (id: string) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onOpenStrategyBuilder: () => void;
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

const TIMEFRAME_PRESETS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '1D', '1W'];

const SESSION_PRESETS = [
  'Asian Range',
  'London Kill Zone',
  'London Close',
  'New York AM',
  'New York PM',
  'Silver Bullet',
];

const INDICATOR_CATEGORIES: StrategyIndicatorCategory[] = [
  'ICT / SMC',
  'Trend',
  'Volatility',
  'Momentum',
  'Volume',
];

interface StrategyDraft {
  name: string;
  category: string;
  description: string;
  minTargetRR: number;
  defaultRiskPercent: string;
  maxDailyTrades: string;
  preferredTimeframes: string[];
  preferredSessions: string[];
  preferredPairs: string[];
  executionNotes: string;
  targetNotes: string;
  rules: StrategyRule[];
  attachments: StrategyAttachment[];
}

function buildDraft(strat: CustomStrategy): StrategyDraft {
  return {
    name: strat.name,
    category: strat.category || 'Custom Playbook',
    description: strat.description || '',
    minTargetRR: Number(strat.minTargetRR ?? 2),
    defaultRiskPercent:
      typeof strat.defaultRiskPercent === 'number' ? String(strat.defaultRiskPercent) : '',
    maxDailyTrades:
      typeof strat.maxDailyTrades === 'number' ? String(strat.maxDailyTrades) : '',
    preferredTimeframes: Array.isArray(strat.preferredTimeframes)
      ? [...strat.preferredTimeframes]
      : ['15m'],
    preferredSessions: Array.isArray(strat.preferredSessions) ? [...strat.preferredSessions] : [],
    preferredPairs: Array.isArray(strat.preferredPairs) ? [...strat.preferredPairs] : [],
    executionNotes: strat.executionNotes || '',
    targetNotes: strat.targetNotes || '',
    rules: Array.isArray(strat.rules) ? strat.rules.map((r) => ({ ...r })) : [],
    attachments: Array.isArray(strat.attachments) ? strat.attachments.map((a) => ({ ...a })) : [],
  };
}

export const InlineStrategiesEditor: React.FC<InlineStrategiesEditorProps> = ({
  strategies,
  settings,
  availablePairs,
  userId = null,
  onUpdateStrategy,
  onCreateStrategy,
  onDeleteStrategy,
  onUpdateSettings,
  onOpenStrategyBuilder,
}) => {
  const activeScoutStrategyId =
    settings.activeScoutStrategyId && strategies.some((s) => s.id === settings.activeScoutStrategyId)
      ? settings.activeScoutStrategyId
      : (strategies.find((s) => s.isDefault) || strategies[0])?.id || '';

  const [expandedId, setExpandedId] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, StrategyDraft>>({});
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  const [customTfInput, setCustomTfInput] = useState<Record<string, string>>({});
  const [customPairInput, setCustomPairInput] = useState<Record<string, string>>({});
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [indicatorLimitNotice, setIndicatorLimitNotice] = useState<string | null>(null);

  const autoApply = settings.autoApplyScoutStudies ?? true;

  const ensureDraft = (strat: CustomStrategy): StrategyDraft => drafts[strat.id] || buildDraft(strat);

  const patchDraft = (strat: CustomStrategy, patch: Partial<StrategyDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [strat.id]: {
        ...(prev[strat.id] || buildDraft(strat)),
        ...patch,
      },
    }));
    setDirtyMap((prev) => ({ ...prev, [strat.id]: true }));
    setStatusMap((prev) => {
      if (!prev[strat.id]) return prev;
      const next = { ...prev };
      delete next[strat.id];
      return next;
    });
  };

  const handleToggleExpand = (strat: CustomStrategy) => {
    if (expandedId === strat.id) {
      setExpandedId('');
      return;
    }
    setDrafts((prev) => ({
      ...prev,
      [strat.id]: prev[strat.id] || buildDraft(strat),
    }));
    setExpandedId(strat.id);
    setIndicatorLimitNotice(null);
  };

  const handleSaveStrategy = (strat: CustomStrategy) => {
    const draft = ensureDraft(strat);
    const parsedRisk = draft.defaultRiskPercent.trim() === '' ? undefined : Number(draft.defaultRiskPercent);
    const parsedMaxTrades = draft.maxDailyTrades.trim() === '' ? undefined : Math.round(Number(draft.maxDailyTrades));
    const cleanRules = draft.rules.filter((r) => r.label.trim().length > 0);

    onUpdateStrategy(strat.id, {
      name: draft.name.trim() || strat.name,
      category: draft.category,
      description: draft.description.trim(),
      minTargetRR: Number.isFinite(draft.minTargetRR) ? Math.max(0.5, Math.min(20, draft.minTargetRR)) : 2,
      defaultRiskPercent:
        parsedRisk !== undefined && Number.isFinite(parsedRisk)
          ? Math.max(0.05, Math.min(20, parsedRisk))
          : undefined,
      maxDailyTrades:
        parsedMaxTrades !== undefined && Number.isFinite(parsedMaxTrades)
          ? Math.max(1, Math.min(50, parsedMaxTrades))
          : undefined,
      preferredTimeframes: draft.preferredTimeframes.length > 0 ? draft.preferredTimeframes : ['15m'],
      preferredSessions: draft.preferredSessions,
      preferredPairs: draft.preferredPairs,
      executionNotes: draft.executionNotes,
      targetNotes: draft.targetNotes,
      rules: cleanRules,
      attachments: draft.attachments,
    });

    setDirtyMap((prev) => ({ ...prev, [strat.id]: false }));
    setStatusMap((prev) => ({ ...prev, [strat.id]: 'Saved changes to playbook.' }));
  };

  const handleRevertStrategy = (strat: CustomStrategy) => {
    setDrafts((prev) => ({ ...prev, [strat.id]: buildDraft(strat) }));
    setDirtyMap((prev) => ({ ...prev, [strat.id]: false }));
    setStatusMap((prev) => ({ ...prev, [strat.id]: 'Reverted unsaved changes.' }));
  };

  const handleDuplicate = (strat: CustomStrategy) => {
    const copy = onCreateStrategy({
      name: `${strat.name} (Copy)`,
      category: strat.category,
      description: strat.description,
      preferredTimeframes: [...(strat.preferredTimeframes || ['15m'])],
      minTargetRR: strat.minTargetRR,
      defaultRiskPercent: strat.defaultRiskPercent,
      maxDailyTrades: strat.maxDailyTrades,
      preferredSessions: strat.preferredSessions ? [...strat.preferredSessions] : undefined,
      preferredPairs: strat.preferredPairs ? [...strat.preferredPairs] : undefined,
      executionNotes: strat.executionNotes,
      targetNotes: strat.targetNotes,
      rules: (strat.rules || []).map((r, idx) => ({
        ...r,
        id: `rule-${Date.now()}-${idx}`,
      })),
      attachments: strat.attachments ? [...strat.attachments] : [],
    });
    const existingIndicators = settings.strategyIndicators?.[strat.id];
    if (existingIndicators && existingIndicators.length > 0) {
      onUpdateSettings({
        strategyIndicators: {
          ...(settings.strategyIndicators || {}),
          [copy.id]: [...existingIndicators],
        },
      });
    }
    setDrafts((prev) => ({ ...prev, [copy.id]: buildDraft(copy) }));
    setExpandedId(copy.id);
  };

  const handleToggleAutoApply = () => {
    const next = !autoApply;
    try {
      localStorage.setItem('odin_tv_auto_scout_studies_v1', String(next));
    } catch {
      // Ignore storage access errors
    }
    onUpdateSettings({ autoApplyScoutStudies: next });
  };

  const handleToggleIndicator = (strategy: CustomStrategy, indicatorKey: string) => {
    const currentKeys = resolveStrategyIndicatorKeys(strategy, settings);
    const exists = currentKeys.includes(indicatorKey);
    let nextKeys: string[];
    if (exists) {
      nextKeys = currentKeys.filter((k) => k !== indicatorKey);
      setIndicatorLimitNotice(null);
    } else if (currentKeys.length >= MAX_TRADINGVIEW_STUDIES) {
      setIndicatorLimitNotice(
        `Select up to ${MAX_TRADINGVIEW_STUDIES} indicators per strategy for TradingView charts.`
      );
      return;
    } else {
      nextKeys = [...currentKeys, indicatorKey];
      setIndicatorLimitNotice(null);
    }

    onUpdateSettings({
      strategyIndicators: {
        ...(settings.strategyIndicators || {}),
        [strategy.id]: nextKeys,
      },
    });
  };

  const handleClearIndicators = (strategy: CustomStrategy) => {
    setIndicatorLimitNotice(null);
    onUpdateSettings({
      strategyIndicators: {
        ...(settings.strategyIndicators || {}),
        [strategy.id]: [],
      },
    });
  };

  const handleToggleArrayValue = (
    strat: CustomStrategy,
    field: 'preferredTimeframes' | 'preferredSessions' | 'preferredPairs',
    value: string
  ) => {
    const draft = ensureDraft(strat);
    const list = draft[field];
    const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
    patchDraft(strat, { [field]: next } as Partial<StrategyDraft>);
  };

  const handleAddRule = (strat: CustomStrategy) => {
    const draft = ensureDraft(strat);
    const newRule: StrategyRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: '',
      description: '',
      isRequired: true,
    };
    patchDraft(strat, { rules: [...draft.rules, newRule] });
  };

  const handleMoveRule = (strat: CustomStrategy, index: number, dir: -1 | 1) => {
    const draft = ensureDraft(strat);
    const target = index + dir;
    if (target < 0 || target >= draft.rules.length) return;
    const next = [...draft.rules];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    patchDraft(strat, { rules: next });
  };

  const handleFileUpload = async (
    strat: CustomStrategy,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const draft = ensureDraft(strat);
    const added: StrategyAttachment[] = [];

    for (const file of Array.from(files)) {
      const isPdf = file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
      const isImage = file.type.startsWith('image/');
      if (!isPdf && !isImage) {
        setStatusMap((prev) => ({
          ...prev,
          [strat.id]: 'Please upload a PDF document or image file (.png, .jpg, .webp).',
        }));
        continue;
      }
      if (file.size > 12 * 1024 * 1024) {
        setStatusMap((prev) => ({
          ...prev,
          [strat.id]: `File "${file.name}" exceeds the 12MB limit.`,
        }));
        continue;
      }
      try {
        const mediaUrl = await storeMediaFile(file, {
          prefix: 'att',
          fileName: file.name,
          userId,
        });
        added.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          type: isPdf ? 'pdf' : 'image',
          url: mediaUrl,
          size: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
          uploadedAt: Date.now(),
        });
      } catch (err: any) {
        setStatusMap((prev) => ({
          ...prev,
          [strat.id]: err?.message || `Failed to upload ${file.name}`,
        }));
      }
    }

    if (added.length > 0) {
      patchDraft(strat, { attachments: [...draft.attachments, ...added] });
    }
    e.target.value = '';
  };

  const handleRemoveAttachment = (strat: CustomStrategy, attId: string) => {
    const draft = ensureDraft(strat);
    const target = draft.attachments.find((a) => a.id === attId);
    if (target) {
      void removeMediaUrl(target.url);
    }
    patchDraft(strat, {
      attachments: draft.attachments.filter((a) => a.id !== attId),
    });
  };

  const handleAiExtract = async (strat: CustomStrategy, att: StrategyAttachment) => {
    setExtractingId(`${strat.id}:${att.id}`);
    setStatusMap((prev) => ({
      ...prev,
      [strat.id]: `Extracting rules from ${att.name} using AI...`,
    }));

    try {
      const dataUrl = await resolveMediaDataUrl(att.url);
      const mimeType =
        att.type === 'pdf'
          ? 'application/pdf'
          : dataUrl.split(';')[0].replace('data:', '') || 'image/jpeg';
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

      const result = await postAiEndpointWithFallback<{ success?: boolean; data?: any }>({
        endpoint: '/api/strategy/parse-document',
        body: { fileDataUrl: dataUrl, fileName: att.name, mimeType },
        settings,
        directFallback: {
          params: {
            systemInstruction:
              'Extract a structured trading strategy as JSON with keys: strategyName, category, description, minTargetRR (number), preferredTimeframes (string[]), rules (string[]).',
            prompt: `Extract rules and strategy metadata from attached file "${att.name}" as strict JSON.`,
            temperature: 0.1,
            responseMimeType: 'application/json',
            inlineData: { mimeType, data: base64Data },
          },
          buildResponseData: (text) => {
            const parsed = extractJsonFromAiTextClient(text);
            return parsed ? { success: true, data: parsed } : { success: false };
          },
        },
      });

      if (!result.ok) {
        throw new Error(result.error || `HTTP ${result.status}`);
      }

      const parsed = result.data?.data;
      if (result.data?.success && parsed) {
        const draft = ensureDraft(strat);
        patchDraft(strat, {
          name: parsed.strategyName || draft.name,
          category: parsed.category || draft.category,
          description: parsed.description || draft.description,
          minTargetRR: Number(parsed.minTargetRR) || draft.minTargetRR,
          preferredTimeframes: Array.isArray(parsed.preferredTimeframes)
            ? parsed.preferredTimeframes.map(String).filter(Boolean)
            : draft.preferredTimeframes,
          rules:
            Array.isArray(parsed.rules) && parsed.rules.length > 0
              ? parsed.rules.map((r: any, idx: number) => ({
                  id: `rule-ai-${idx}-${Date.now()}`,
                  label: typeof r === 'string' ? r : r?.label || String(r),
                  isRequired: true,
                }))
              : draft.rules,
        });
        setStatusMap((prev) => ({
          ...prev,
          [strat.id]: `Extracted strategy rules from ${att.name}. Click Save Changes to keep them.`,
        }));
      } else {
        setStatusMap((prev) => ({
          ...prev,
          [strat.id]: `No structured rules found in ${att.name}.`,
        }));
      }
    } catch (err: any) {
      setStatusMap((prev) => ({
        ...prev,
        [strat.id]: `Extraction failed: ${err?.message || 'Error'}`,
      }));
    } finally {
      setExtractingId(null);
    }
  };

  const pairPool = Array.from(new Set([...availablePairs, ...(settings.activePairs || [])]));

  return (
    <div className="space-y-4" data-testid="inline-strategies-editor">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="space-y-0.5">
          <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono">
            Strategy Playbooks &amp; Documents
          </h3>
          <p className="text-[11px] text-slate-400">
            Click any strategy card to edit its rules, risk, timeframes, sessions, pairs, indicators, and attachments right here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={autoApply}
            onClick={handleToggleAutoApply}
            className={`px-3 py-2 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              autoApply
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{autoApply ? 'Auto-load Indicators: ON' : 'Auto-load Indicators: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenStrategyBuilder}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
          >
            + Open Strategy Builder
          </button>
        </div>
      </div>

      {indicatorLimitNotice && (
        <div
          role="status"
          className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200"
        >
          {indicatorLimitNotice}
        </div>
      )}

      <div className="space-y-3">
        {strategies.map((strat) => {
          const isExpanded = expandedId === strat.id;
          const isActiveInScout = strat.id === activeScoutStrategyId;
          const isDirty = Boolean(dirtyMap[strat.id]);
          const draft = ensureDraft(strat);
          const selectedIndicatorKeys = resolveStrategyIndicatorKeys(strat, settings);
          const statusMsg = statusMap[strat.id];
          const pairChoices = Array.from(new Set([...pairPool, ...draft.preferredPairs]));

          return (
            <div
              key={strat.id}
              data-testid={`strategy-card-${strat.id}`}
              className={`rounded-2xl border transition-all overflow-hidden ${
                isExpanded
                  ? 'glass-tile border-amber-400/45'
                  : 'glass-tile-subtle border-white/10 hover:border-white/25'
              }`}
            >
              {/* Collapsed / Header Row */}
              <div className="p-4 flex flex-wrap items-start justify-between gap-3">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => handleToggleExpand(strat)}
                  className="flex-1 min-w-[220px] text-left space-y-1.5 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white text-sm">{strat.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono text-slate-300">
                      {strat.category}
                    </span>
                    {isActiveInScout && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/45 text-[10px] font-mono font-bold text-amber-300">
                        Active in Scout
                      </span>
                    )}
                    {isDirty && (
                      <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/45 text-[10px] font-mono font-bold text-sky-300">
                        Unsaved
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{strat.description}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] font-mono text-slate-300 tabular-nums">
                    <span className="text-amber-400 font-bold">Min 1:{strat.minTargetRR} RR</span>
                    {typeof strat.defaultRiskPercent === 'number' && (
                      <span>Risk {strat.defaultRiskPercent}%</span>
                    )}
                    <span>{strat.preferredTimeframes?.length || 0} TFs</span>
                    <span>{strat.rules?.length || 0} rules</span>
                    <span>
                      {selectedIndicatorKeys.length}/{MAX_TRADINGVIEW_STUDIES} indicators
                    </span>
                    {strat.attachments && strat.attachments.length > 0 && (
                      <span>{strat.attachments.length} file{strat.attachments.length === 1 ? '' : 's'}</span>
                    )}
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {!isActiveInScout && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ activeScoutStrategyId: strat.id })}
                      className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/45 text-[11px] font-semibold text-slate-200 hover:text-amber-200 cursor-pointer transition-colors"
                    >
                      Set Active
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Customize ${strat.name}`}
                    onClick={() => handleToggleExpand(strat)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors ${
                      isExpanded
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-white/[0.06] hover:bg-white/[0.12] text-white border-white/15'
                    }`}
                  >
                    <span>{isExpanded ? 'Close Editor' : 'Customize'}</span>
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title={`Duplicate ${strat.name}`}
                    aria-label={`Duplicate ${strat.name}`}
                    onClick={() => handleDuplicate(strat)}
                    className="p-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-slate-300 border border-white/10 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {strategies.length > 1 && (
                    <button
                      type="button"
                      title={`Delete ${strat.name}`}
                      aria-label={`Delete ${strat.name}`}
                      onClick={() => {
                        if (expandedId === strat.id) setExpandedId('');
                        onDeleteStrategy(strat.id);
                      }}
                      className="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Expanded Inline Editor */}
              {isExpanded && (
                <div className="px-4 pb-5 pt-4 border-t border-white/10 space-y-6">
                  {statusMsg && (
                    <div
                      role="status"
                      className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 flex items-center justify-between gap-2"
                    >
                      <span>{statusMsg}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setStatusMap((prev) => {
                            const next = { ...prev };
                            delete next[strat.id];
                            return next;
                          })
                        }
                        className="text-slate-300 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {/* 1. Identity & Notes */}
                  <div className="space-y-3">
                    <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                      1. Identity &amp; Playbook Thesis
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1 text-xs">
                        <span className="font-mono text-slate-300 block">Strategy Name</span>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) => patchDraft(strat, { name: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs focus:outline-none focus:border-amber-400"
                        />
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-mono text-slate-300 block">Category</span>
                        <select
                          value={draft.category}
                          onChange={(e) => patchDraft(strat, { category: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt} value={opt} className="bg-slate-900">
                              {opt}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="space-y-1 text-xs block">
                      <span className="font-mono text-slate-300 block">Description / Edge Summary</span>
                      <textarea
                        rows={2}
                        value={draft.description}
                        onChange={(e) => patchDraft(strat, { description: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs focus:outline-none focus:border-amber-400"
                      />
                    </label>
                    <label className="space-y-1 text-xs block">
                      <span className="font-mono text-slate-300 block">Execution Notes</span>
                      <textarea
                        rows={2}
                        placeholder="Entry triggers, invalidation nuance, management reminders..."
                        value={draft.executionNotes}
                        onChange={(e) => patchDraft(strat, { executionNotes: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs focus:outline-none focus:border-amber-400"
                      />
                    </label>
                  </div>

                  {/* 2. Risk & Targets */}
                  <div className="space-y-3 border-t border-white/10 pt-4">
                    <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                      2. Risk &amp; Target Parameters
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="space-y-1 text-xs">
                        <span className="font-mono text-slate-300 block">Min Target R:R (1:X)</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.5"
                          max="20"
                          value={draft.minTargetRR}
                          onChange={(e) =>
                            patchDraft(strat, { minTargetRR: parseFloat(e.target.value) || 2 })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs font-mono tabular-nums focus:outline-none focus:border-amber-400"
                        />
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-mono text-slate-300 block">Default Risk % (optional)</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.05"
                          max="20"
                          placeholder={String(settings.defaultRiskPercent ?? 1)}
                          value={draft.defaultRiskPercent}
                          onChange={(e) =>
                            patchDraft(strat, { defaultRiskPercent: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs font-mono tabular-nums focus:outline-none focus:border-amber-400"
                        />
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-mono text-slate-300 block">Max Daily Trades (optional)</span>
                        <input
                          type="number"
                          step="1"
                          min="1"
                          max="50"
                          placeholder={String(settings.maxDailyTrades ?? 5)}
                          value={draft.maxDailyTrades}
                          onChange={(e) => patchDraft(strat, { maxDailyTrades: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs font-mono tabular-nums focus:outline-none focus:border-amber-400"
                        />
                      </label>
                    </div>
                    <label className="space-y-1 text-xs block">
                      <span className="font-mono text-slate-300 block">Take-Profit / Partial Scaling Notes</span>
                      <input
                        type="text"
                        placeholder="e.g. Scale 50% at 1:2R, move stop to BE, trail remainder to HTF liquidity"
                        value={draft.targetNotes}
                        onChange={(e) => patchDraft(strat, { targetNotes: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-white text-xs focus:outline-none focus:border-amber-400"
                      />
                    </label>
                  </div>

                  {/* 3. Timeframes, Sessions & Pairs */}
                  <div className="space-y-4 border-t border-white/10 pt-4">
                    <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                      3. Timeframes, Sessions &amp; Pairs
                    </h4>

                    <div className="space-y-2">
                      <span className="text-xs font-mono text-slate-300 block">Preferred Timeframes</span>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...TIMEFRAME_PRESETS, ...draft.preferredTimeframes])).map((tf) => {
                          const selected = draft.preferredTimeframes.includes(tf);
                          return (
                            <button
                              key={tf}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => handleToggleArrayValue(strat, 'preferredTimeframes', tf)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-amber-500/25 border-amber-400/60 text-amber-200 font-bold'
                                  : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {tf}
                            </button>
                          );
                        })}
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            placeholder="Custom TF"
                            value={customTfInput[strat.id] || ''}
                            onChange={(e) =>
                              setCustomTfInput((prev) => ({ ...prev, [strat.id]: e.target.value }))
                            }
                            className="w-24 px-2 py-1 rounded-lg bg-black/45 border border-white/15 text-white text-[11px] font-mono focus:outline-none focus:border-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const val = (customTfInput[strat.id] || '').trim();
                              if (!val) return;
                              if (!draft.preferredTimeframes.includes(val)) {
                                patchDraft(strat, {
                                  preferredTimeframes: [...draft.preferredTimeframes, val],
                                });
                              }
                              setCustomTfInput((prev) => ({ ...prev, [strat.id]: '' }));
                            }}
                            className="px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] text-white cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-mono text-slate-300 block">Preferred Trading Sessions</span>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(new Set([...SESSION_PRESETS, ...draft.preferredSessions])).map((sess) => {
                          const selected = draft.preferredSessions.includes(sess);
                          return (
                            <button
                              key={sess}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => handleToggleArrayValue(strat, 'preferredSessions', sess)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-sky-500/25 border-sky-400/60 text-sky-200 font-bold'
                                  : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {sess}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-mono text-slate-300 block">Preferred Pairs / Symbols</span>
                      <div className="flex flex-wrap gap-1.5">
                        {pairChoices.map((pair) => {
                          const selected = draft.preferredPairs.includes(pair);
                          return (
                            <button
                              key={pair}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => handleToggleArrayValue(strat, 'preferredPairs', pair)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 font-bold'
                                  : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                              }`}
                            >
                              {pair}
                            </button>
                          );
                        })}
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            placeholder="e.g. NAS100"
                            value={customPairInput[strat.id] || ''}
                            onChange={(e) =>
                              setCustomPairInput((prev) => ({
                                ...prev,
                                [strat.id]: e.target.value.toUpperCase(),
                              }))
                            }
                            className="w-28 px-2 py-1 rounded-lg bg-black/45 border border-white/15 text-white text-[11px] font-mono focus:outline-none focus:border-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const val = (customPairInput[strat.id] || '').trim().toUpperCase();
                              if (!val) return;
                              if (!draft.preferredPairs.includes(val)) {
                                patchDraft(strat, {
                                  preferredPairs: [...draft.preferredPairs, val],
                                });
                              }
                              setCustomPairInput((prev) => ({ ...prev, [strat.id]: '' }));
                            }}
                            className="px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] text-white cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4. Dynamic Checklist Rules */}
                  <div className="space-y-3 border-t border-white/10 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                        4. Checklist Rules ({draft.rules.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() => handleAddRule(strat)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-[11px] font-bold text-amber-200 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add Rule</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {draft.rules.map((rule, idx) => (
                        <div
                          key={rule.id}
                          className="p-2.5 rounded-xl bg-black/35 border border-white/10 space-y-2"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono text-slate-400 w-5 shrink-0">
                              #{idx + 1}
                            </span>
                            <input
                              type="text"
                              value={rule.label}
                              placeholder="Rule checklist label..."
                              onChange={(e) =>
                                patchDraft(strat, {
                                  rules: draft.rules.map((r) =>
                                    r.id === rule.id ? { ...r, label: e.target.value } : r
                                  ),
                                })
                              }
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                patchDraft(strat, {
                                  rules: draft.rules.map((r) =>
                                    r.id === rule.id ? { ...r, isRequired: !r.isRequired } : r
                                  ),
                                })
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-mono border cursor-pointer ${
                                rule.isRequired
                                  ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                                  : 'bg-white/[0.06] border-white/10 text-slate-300'
                              }`}
                            >
                              {rule.isRequired ? 'Required' : 'Optional'}
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label="Move rule up"
                                disabled={idx === 0}
                                onClick={() => handleMoveRule(strat, idx, -1)}
                                className="p-1 rounded-lg bg-white/[0.05] text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Move rule down"
                                disabled={idx === draft.rules.length - 1}
                                onClick={() => handleMoveRule(strat, idx, 1)}
                                className="p-1 rounded-lg bg-white/[0.05] text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label="Remove rule"
                                onClick={() =>
                                  patchDraft(strat, {
                                    rules: draft.rules.filter((r) => r.id !== rule.id),
                                  })
                                }
                                className="p-1 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={rule.description || ''}
                            placeholder="Optional rule notes or validation criteria..."
                            onChange={(e) =>
                              patchDraft(strat, {
                                rules: draft.rules.map((r) =>
                                  r.id === rule.id ? { ...r, description: e.target.value } : r
                                ),
                              })
                            }
                            className="w-full px-2.5 py-1 rounded-lg bg-black/25 border border-white/[0.08] text-slate-300 text-[11px] focus:outline-none focus:border-amber-400"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 5. Per-Strategy Scout Chart Indicators */}
                  <div className="space-y-3 border-t border-white/10 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300">
                        5. Scout Chart Indicators ({selectedIndicatorKeys.length}/{MAX_TRADINGVIEW_STUDIES})
                      </h4>
                      {selectedIndicatorKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearIndicators(strat)}
                          className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] text-slate-300 cursor-pointer"
                        >
                          Clear All
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Zero indicator presets are applied automatically — toggle only what you want Scout and TradingView to use for this strategy.
                    </p>
                    <div className="space-y-2.5">
                      {INDICATOR_CATEGORIES.map((category) => (
                        <div key={category} className="space-y-1.5">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                            {category}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {STRATEGY_INDICATOR_CATALOG.filter((item) => item.category === category).map(
                              (item) => {
                                const selected = selectedIndicatorKeys.includes(item.key);
                                return (
                                  <button
                                    key={item.key}
                                    type="button"
                                    title={item.description}
                                    aria-pressed={selected}
                                    onClick={() => handleToggleIndicator(strat, item.key)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                                      selected
                                        ? item.nativeTradingView
                                          ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 font-semibold'
                                          : 'bg-amber-500/25 border-amber-400/60 text-amber-200 font-semibold'
                                        : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                                    }`}
                                  >
                                    {item.label}
                                    {!item.nativeTradingView ? ' · Pine/Scout' : ''}
                                  </button>
                                );
                              }
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* 6. Attachments & AI Extract */}
                  <div className="space-y-3 border-t border-white/10 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>6. Playbook PDFs &amp; Diagrams ({draft.attachments.length})</span>
                      </h4>
                      <label className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-[11px] font-semibold text-white cursor-pointer">
                        <span>Upload PDF / Image</span>
                        <input
                          type="file"
                          accept="application/pdf,image/*"
                          multiple
                          onChange={(e) => void handleFileUpload(strat, e)}
                          className="hidden"
                        />
                      </label>
                    </div>

                    {draft.attachments.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {draft.attachments.map((att) => {
                          const isBusy = extractingId === `${strat.id}:${att.id}`;
                          return (
                            <div
                              key={att.id}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-black/35 border border-white/10 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {att.type === 'pdf' ? (
                                  <FileText className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                                ) : (
                                  <div className="w-7 h-7 rounded-md overflow-hidden border border-white/10 shrink-0">
                                    <ResolvedMediaImage
                                      src={att.url}
                                      alt={att.name}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <span className="block truncate text-slate-200 font-medium">
                                    {att.name}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-400">
                                    {att.type.toUpperCase()} {att.size ? `· ${att.size}` : ''}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={Boolean(extractingId)}
                                  onClick={() => void handleAiExtract(strat, att)}
                                  className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    'AI Extract'
                                  )}
                                </button>
                                <ResolvedMediaLink
                                  href={att.url}
                                  download={att.name}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Download ${att.name}`}
                                  className="p-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-amber-300"
                                >
                                  <Download className="w-3 h-3" aria-hidden="true" />
                                </ResolvedMediaLink>
                                <button
                                  type="button"
                                  aria-label={`Remove ${att.name}`}
                                  onClick={() => handleRemoveAttachment(strat, att.id)}
                                  className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {draft.attachments.length === 0 && (
                      <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>No attachments yet. Upload playbook PDFs or chart diagrams to store them with this strategy.</span>
                      </p>
                    )}
                  </div>

                  {/* Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                    <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                      {isDirty ? (
                        <span className="text-sky-300">Unsaved inline edits</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Synced with playbook</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!isDirty}
                        onClick={() => handleRevertStrategy(strat)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Revert</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveStrategy(strat)}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-md cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Save Changes</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
