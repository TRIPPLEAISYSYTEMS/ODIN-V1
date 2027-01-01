import React, { useEffect, useState, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import { CustomStrategy, StrategyRule, StrategyAttachment } from '../types/trade';
import {
  X,
  Plus,
  Trash2,
  CheckCircle2,
  Sparkles,
  Sliders,
  Shield,
  BookOpen,
  Layers,
  FileText,
  Image as ImageIcon,
  UploadCloud,
  File,
  RefreshCw,
  Eye,
  Download,
  AlertCircle,
} from 'lucide-react';

import {
  extractJsonFromAiTextClient,
  postAiEndpointWithFallback,
} from '../lib/clientAiRouter';
import { storeMediaFile, resolveMediaDataUrl, removeMediaUrl } from '../lib/mediaStorage';
import { ResolvedMediaImage, ResolvedMediaLink } from './MediaElements';
import { useFocusTrap } from '../lib/useFocusTrap';

export const StrategyBuilderModal: React.FC = () => {
  const {
    settings,
    isStrategyBuilderOpen,
    closeStrategyBuilder,
    pendingStrategyBuilderEditId,
    clearPendingStrategyBuilderEditId,
    strategies,
    activeStrategyId,
    setActiveStrategyId,
    createStrategy,
    updateStrategy,
    deleteStrategy,
    user,
  } = useTrading();

  const [mode, setMode] = useState<'VIEW' | 'CREATE' | 'EDIT'>('VIEW');
  const [selectedStratId, setSelectedStratId] = useState<string>(activeStrategyId);

  // Form state for creating/editing
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Custom Playbook');
  const [description, setDescription] = useState('');
  const [minTargetRR, setMinTargetRR] = useState<number>(2.0);
  const [preferredTimeframesStr, setPreferredTimeframesStr] = useState('15m, 5m, 1m');
  const [rules, setRules] = useState<StrategyRule[]>([
    { id: 'r1', label: 'Higher Timeframe Trend / Bias Alignment', isRequired: true },
    { id: 'r2', label: 'Key Support / Resistance or POI Zone Re-test', isRequired: true },
    { id: 'r3', label: 'Confirmation Candlestick Pattern Signal', isRequired: true },
    { id: 'r4', label: 'Risk-to-Reward Ratio >= 1:2', isRequired: true },
  ]);
  const [attachments, setAttachments] = useState<StrategyAttachment[]>([]);
  const [isExtractingAi, setIsExtractingAi] = useState(false);
  const [extractStatusMsg, setExtractStatusMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, isStrategyBuilderOpen, closeStrategyBuilder);

  useEffect(() => {
    if (!isStrategyBuilderOpen || !pendingStrategyBuilderEditId) return;
    const target = strategies.find((s) => s.id === pendingStrategyBuilderEditId);
    if (target) {
      setSelectedStratId(target.id);
      setName(target.name);
      setCategory(target.category);
      setDescription(target.description);
      setMinTargetRR(target.minTargetRR);
      setPreferredTimeframesStr(target.preferredTimeframes.join(', '));
      setRules(target.rules || []);
      setAttachments(target.attachments || []);
      setExtractStatusMsg(null);
      setMode('EDIT');
    }
    clearPendingStrategyBuilderEditId?.();
  }, [isStrategyBuilderOpen, pendingStrategyBuilderEditId, strategies, clearPendingStrategyBuilderEditId]);

  if (!isStrategyBuilderOpen) return null;

  const currentStrat = strategies.find((s) => s.id === selectedStratId) || strategies[0];

  const handleStartCreate = () => {
    setName('');
    setCategory('Custom Playbook');
    setDescription('');
    setMinTargetRR(2.0);
    setPreferredTimeframesStr('15m, 5m, 1m');
    setRules([
      { id: 'r1', label: 'Higher Timeframe Structure Alignment', isRequired: true },
      { id: 'r2', label: 'Clear Entry Trigger & Confluence', isRequired: true },
      { id: 'r3', label: 'Stop Loss Placed Beyond Structural Extreme', isRequired: true },
      { id: 'r4', label: 'Minimum 1:2 Risk-to-Reward Ratio', isRequired: true },
    ]);
    setAttachments([]);
    setExtractStatusMsg(null);
    setMode('CREATE');
  };

  const handleStartEdit = (strat: CustomStrategy) => {
    setSelectedStratId(strat.id);
    setName(strat.name);
    setCategory(strat.category);
    setDescription(strat.description);
    setMinTargetRR(strat.minTargetRR);
    setPreferredTimeframesStr(strat.preferredTimeframes.join(', '));
    setRules(strat.rules || []);
    setAttachments(strat.attachments || []);
    setExtractStatusMsg(null);
    setMode('EDIT');
  };

  const handleAddRuleField = () => {
    const newId = `rule-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
    setRules([...rules, { id: newId, label: '', isRequired: true }]);
  };

  const handleRemoveRuleField = (id: string) => {
    if (rules.length <= 1) return;
    setRules(rules.filter((r) => r.id !== id));
  };

  const handleUpdateRuleLabel = (id: string, label: string) => {
    setRules(rules.map((r) => (r.id === id ? { ...r, label } : r)));
  };

  const handleToggleRuleRequired = (id: string) => {
    setRules(rules.map((r) => (r.id === id ? { ...r, isRequired: !r.isRequired } : r)));
  };

  // Upload PDF or Image (stored in IndexedDB / Supabase Storage, never localStorage)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const isPdf = file.type.includes('pdf') || file.name.endsWith('.pdf');
      const isImage = file.type.startsWith('image/');

      if (!isPdf && !isImage) {
        setExtractStatusMsg('Please upload a PDF document (.pdf) or image file (.png, .jpg, .jpeg, .webp).');
        continue;
      }

      if (file.size > 12 * 1024 * 1024) {
        setExtractStatusMsg(`File "${file.name}" exceeds 12MB limit.`);
        continue;
      }

      try {
        const mediaUrl = await storeMediaFile(file, {
          prefix: 'att',
          fileName: file.name,
          userId: user?.id ?? null,
        });
        const sizeInMb = (file.size / (1024 * 1024)).toFixed(2);
        const newAttachment: StrategyAttachment = {
          id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: file.name,
          type: isPdf ? 'pdf' : 'image',
          url: mediaUrl,
          size: `${sizeInMb} MB`,
          uploadedAt: Date.now(),
        };
        setAttachments((prev) => [...prev, newAttachment]);
      } catch (err: any) {
        setExtractStatusMsg(err?.message || `Failed to store attachment ${file.name}`);
      }
    }
  };

  const handleRemoveAttachment = (id: string) => {
    const target = attachments.find((a) => a.id === id);
    if (target) {
      void removeMediaUrl(target.url);
    }
    setAttachments(attachments.filter((a) => a.id !== id));
  };

  // AI Extraction from uploaded PDF or Image (§ P0-7)
  const handleAiExtractStrategy = async (attachment: StrategyAttachment) => {
    setIsExtractingAi(true);
    setExtractStatusMsg(`Extracting rules from ${attachment.name} using AI...`);

    try {
      const dataUrl = await resolveMediaDataUrl(attachment.url);
      const derivedMimeType = attachment.type === 'pdf'
        ? 'application/pdf'
        : (dataUrl.split(';')[0].replace('data:', '') || 'image/jpeg');

      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const result = await postAiEndpointWithFallback<{ success?: boolean; data?: any }>({
        endpoint: '/api/strategy/parse-document',
        body: {
          fileDataUrl: dataUrl,
          fileName: attachment.name,
          mimeType: derivedMimeType,
        },
        settings,
        directFallback: {
          params: {
            systemInstruction:
              'Extract a structured trading strategy as JSON with keys: strategyName, category, description, minTargetRR (number), preferredTimeframes (string[]), rules (string[]).',
            prompt: `Extract rules and strategy metadata from attached file "${attachment.name}" as strict JSON.`,
            temperature: 0.1,
            responseMimeType: 'application/json',
            inlineData: { mimeType: derivedMimeType, data: base64Data },
          },
          buildResponseData: (text) => {
            const parsed = extractJsonFromAiTextClient(text);
            return parsed ? { success: true, data: parsed } : { success: false };
          },
        },
      });

      if (!result.ok) {
        throw new Error(result.error || `Server returned HTTP ${result.status}`);
      }

      const resData = result.data || {};
      if (resData.success && resData.data) {
        const parsed = resData.data;

        if (parsed.strategyName) setName(parsed.strategyName);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.description) setDescription(parsed.description);
        if (parsed.minTargetRR) setMinTargetRR(parsed.minTargetRR);
        if (Array.isArray(parsed.preferredTimeframes)) {
          setPreferredTimeframesStr(parsed.preferredTimeframes.join(', '));
        }

        if (Array.isArray(parsed.rules) && parsed.rules.length > 0) {
          const newRules: StrategyRule[] = parsed.rules.map((r: string | any, idx: number) => ({
            id: `rule-ai-${idx}-${Date.now()}`,
            label: typeof r === 'string' ? r : r.label || String(r),
            isRequired: true,
          }));
          setRules(newRules);
        }

        setExtractStatusMsg(`✨ Successfully extracted strategy parameters from ${attachment.name}!`);
      } else {
        setExtractStatusMsg('Strategy extracted with default template fallback.');
      }
    } catch (err: any) {
      console.error('Failed to extract strategy from attachment:', err);
      setExtractStatusMsg(`Failed to parse document: ${err?.message || 'Server error'}`);
    } finally {
      setIsExtractingAi(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const timeframes = preferredTimeframesStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const validRules = rules.filter((r) => r.label.trim().length > 0);

    if (mode === 'CREATE') {
      const created = createStrategy({
        name,
        category,
        description: description || 'Custom user trading strategy playbook.',
        preferredTimeframes: timeframes.length > 0 ? timeframes : ['15m', '5m'],
        minTargetRR,
        rules: validRules,
        attachments,
      });
      setSelectedStratId(created.id);
    } else if (mode === 'EDIT' && selectedStratId) {
      updateStrategy(selectedStratId, {
        name,
        category,
        description,
        preferredTimeframes: timeframes,
        minTargetRR,
        rules: validRules,
        attachments,
      });
    }

    setMode('VIEW');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Strategy Playbook Builder"
      onClick={closeStrategyBuilder}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl glass-tile rounded-2xl sm:rounded-3xl p-4 sm:p-8 space-y-5 sm:space-y-6 border border-amber-400/30 shadow-[0_20px_60px_rgba(0,0,0,0.85)] my-auto max-h-[92dvh] sm:max-h-[90dvh] overflow-y-auto animate-in fade-in zoom-in-95"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={closeStrategyBuilder}
          aria-label="Close Strategy Builder"
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-wide uppercase flex items-center gap-2">
                <span>Strategy Playbook Engine</span>
              </h2>
              <p className="text-xs text-slate-400">
                Custom strategy playbooks with PDF & Image document attachments + AI rule extraction
              </p>
            </div>
          </div>

          {mode === 'VIEW' && (
            <button
              onClick={handleStartCreate}
              className="flex items-center gap-1.5 py-2 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.3)] transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ New Strategy</span>
            </button>
          )}
        </div>

        {/* VIEW MODE: List Strategies & Preview Rules */}
        {mode === 'VIEW' && (
          <div className="space-y-6">
            {/* Strategy Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
              {strategies.map((strat) => (
                <button
                  key={strat.id}
                  onClick={() => {
                    setSelectedStratId(strat.id);
                    setActiveStrategyId(strat.id);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                    selectedStratId === strat.id
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/60 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                      : 'bg-white/[0.03] text-slate-400 hover:text-white border-white/10'
                  }`}
                >
                  <span className="font-bold">{strat.name}</span>
                  <span className="ml-2 text-[10px] font-mono text-slate-400">({strat.category})</span>
                </button>
              ))}
            </div>

            {/* Active Strategy Details */}
            {currentStrat && (
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-white">{currentStrat.name}</h3>
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-mono">
                        {currentStrat.category}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{currentStrat.description}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleStartEdit(currentStrat)}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-slate-300 border border-white/10 transition-colors cursor-pointer"
                    >
                      Edit Strategy
                    </button>
                    {strategies.length > 1 && (
                      <button
                        onClick={() => deleteStrategy(currentStrat.id)}
                        className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-colors cursor-pointer"
                        title="Delete strategy"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono pt-2 border-t border-white/10">
                  <div>
                    <span className="text-slate-400">Min RR Target:</span>
                    <p className="text-amber-400 font-bold">1:{currentStrat.minTargetRR}</p>
                  </div>
                  <div>
                    <span className="text-slate-400">Timeframes:</span>
                    <p className="text-slate-200">{currentStrat.preferredTimeframes.join(' · ')}</p>
                  </div>
                  <div>
                    <span className="text-slate-400">Rules Count:</span>
                    <p className="text-slate-200">{currentStrat.rules?.length || 0} checklist items</p>
                  </div>
                </div>

                {/* Attachments Section if present */}
                {currentStrat.attachments && currentStrat.attachments.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-white/10">
                    <h4 className="text-xs font-bold text-amber-300 font-mono uppercase tracking-wider flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      <span>Attached PDF & Diagram Playbooks ({currentStrat.attachments.length}):</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentStrat.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs"
                        >
                          <div className="flex items-center gap-2.5 overflow-hidden">
                            {att.type === 'pdf' ? (
                              <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                            ) : (
                              <div className="w-9 h-9 rounded-lg overflow-hidden bg-black/60 border border-white/10 shrink-0">
                                <ResolvedMediaImage src={att.url} alt={att.name} className="w-full h-full object-cover" />
                              </div>
                            )}
                            <div className="truncate">
                              <span className="block text-slate-200 font-medium truncate">{att.name}</span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {att.type.toUpperCase()} · {att.size || 'Attachment'}
                              </span>
                            </div>
                          </div>

                          <ResolvedMediaLink
                            href={att.url}
                            download={att.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Download ${att.name}`}
                            className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-amber-400 hover:text-amber-300 shrink-0"
                            title="View/Download document"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </ResolvedMediaLink>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Custom Checklist Display */}
                <div className="space-y-2 pt-3 border-t border-white/10">
                  <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider font-mono">
                    Dynamic Trade Checklist Rules:
                  </h4>
                  <div className="space-y-1.5">
                    {currentStrat.rules?.map((r, idx) => (
                      <div
                        key={r.id || idx}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-black/40 border border-white/5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                          <span className="text-slate-200 font-medium">{r.label}</span>
                        </div>
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md ${
                          r.isRequired ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-800 text-slate-400'
                        }`}>
                          {r.isRequired ? 'REQUIRED' : 'OPTIONAL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CREATE / EDIT FORM */}
        {(mode === 'CREATE' || mode === 'EDIT') && (
          <form onSubmit={handleSave} className="space-y-5">
            {/* PDF / IMAGE UPLOADER CARD */}
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UploadCloud className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-xs font-bold text-white font-mono uppercase">
                    Upload Strategy PDF or Diagram Image
                  </span>
                </div>
                <label className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.3)] transition-all">
                  <span>Browse PDF / Image</span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <p className="text-[11px] text-slate-300">
                Upload your strategy PDF documentation or chart screenshots. You can also click <strong className="text-amber-300">"✨ AI Extract Rules"</strong> to automatically parse your uploaded document into concrete strategy rules!
              </p>

              {/* Status Message */}
              {extractStatusMsg && (
                <div className="p-2.5 rounded-xl bg-black/50 border border-amber-400/30 text-xs text-amber-300 flex items-center gap-2">
                  {isExtractingAi ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span>{extractStatusMsg}</span>
                </div>
              )}

              {/* Attached files list */}
              {attachments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <span className="text-[10px] font-mono text-slate-400 font-semibold uppercase">
                    Attached Files ({attachments.length}):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between p-2 rounded-xl bg-black/60 border border-white/10 text-xs"
                      >
                        <div className="flex items-center gap-2 truncate">
                          {att.type === 'pdf' ? (
                            <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                          <div className="truncate">
                            <span className="block text-slate-200 truncate">{att.name}</span>
                            <span className="text-[9px] text-slate-400 font-mono">{att.size}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAiExtractStrategy(att)}
                            disabled={isExtractingAi}
                            title="Extract rules with Gemini AI"
                            className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 text-[10px] font-bold border border-amber-500/40 cursor-pointer disabled:opacity-50"
                          >
                            ✨ AI Extract
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveAttachment(att.id)}
                            className="p-1 text-rose-400 hover:text-rose-300 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300 font-mono">Strategy Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Trend Breakout & Re-test"
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300 font-mono">Category / Methodology</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400 font-mono"
                >
                  <option value="General / Multi-Strategy">General / Multi-Strategy</option>
                  <option value="Trend Following">Trend Following</option>
                  <option value="Breakout / Momentum">Breakout / Momentum</option>
                  <option value="Mean Reversion">Mean Reversion</option>
                  <option value="Price Action">Price Action & Support/Resistance</option>
                  <option value="ICT / SMC">ICT / SMC Concepts (Preset)</option>
                  <option value="Custom Playbook">Custom Playbook</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300 font-mono">Strategy Overview / Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Explain the core edge, entry criteria, and market environment..."
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300 font-mono">Min Risk-to-Reward Target (1:X)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="10"
                  value={minTargetRR}
                  onChange={(e) => setMinTargetRR(parseFloat(e.target.value) || 2.0)}
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300 font-mono">Preferred Timeframes (comma separated)</label>
                <input
                  type="text"
                  value={preferredTimeframesStr}
                  onChange={(e) => setPreferredTimeframesStr(e.target.value)}
                  placeholder="e.g. 1h, 15m, 5m"
                  className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Dynamic Checklist Rules Editor */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-amber-300 font-mono uppercase tracking-wider">
                  Custom Confluence Checklist Items:
                </label>
                <button
                  type="button"
                  onClick={handleAddRuleField}
                  className="flex items-center gap-1 text-[11px] font-bold py-1 px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Checklist Rule</span>
                </button>
              </div>

              <div className="space-y-2">
                {rules.map((rule, idx) => (
                  <div key={rule.id} className="flex items-center gap-2 p-2 rounded-xl bg-black/40 border border-white/10">
                    <span className="text-xs font-mono text-slate-400 w-5 shrink-0">#{idx + 1}</span>
                    <input
                      type="text"
                      required
                      value={rule.label}
                      onChange={(e) => handleUpdateRuleLabel(rule.id, e.target.value)}
                      placeholder="e.g. 20 EMA crossover / Break & Close above Key Resistance"
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => handleToggleRuleRequired(rule.id)}
                      className={`text-[10px] font-mono px-2 py-1.5 rounded-lg border transition-all cursor-pointer ${
                        rule.isRequired
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {rule.isRequired ? 'Required' : 'Optional'}
                    </button>
                    {rules.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRuleField(rule.id)}
                        className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-500/20 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setMode('VIEW')}
                className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-slate-300 border border-white/10 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-[0_0_20px_rgba(245,158,11,0.35)] transition-all cursor-pointer"
              >
                Save Strategy Playbook
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
