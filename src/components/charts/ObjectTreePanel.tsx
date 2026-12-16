import React, { useState } from 'react';
import {
  ActiveIndicator,
  DrawingObject,
  ObjectTreeGroup,
} from '../../types/charting';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  FolderPlus,
  Folder,
  FolderOpen,
  Trash2,
  Bell,
  X,
  Edit3,
  Check,
} from 'lucide-react';

interface ObjectTreePanelProps {
  isOpen: boolean;
  onClose: () => void;
  drawings: DrawingObject[];
  indicators: ActiveIndicator[];
  groups: ObjectTreeGroup[];
  selectedDrawingId?: string | null;
  onSelectDrawing?: (id: string | null) => void;
  onUpdateDrawings: (drawings: DrawingObject[]) => void;
  onUpdateIndicators: (indicators: ActiveIndicator[]) => void;
  onUpdateGroups: (groups: ObjectTreeGroup[]) => void;
  onCreateAlertFromDrawing?: (drawing: DrawingObject) => void;
}

export const ObjectTreePanel: React.FC<ObjectTreePanelProps> = ({
  isOpen,
  onClose,
  drawings,
  indicators,
  groups,
  selectedDrawingId,
  onSelectDrawing,
  onUpdateDrawings,
  onUpdateIndicators,
  onUpdateGroups,
  onCreateAlertFromDrawing,
}) => {
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  if (!isOpen) return null;

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const grp: ObjectTreeGroup = {
      id: `grp-${Date.now()}`,
      name: newFolderName.trim(),
      expanded: true,
      visible: true,
      locked: false,
    };
    onUpdateGroups([...groups, grp]);
    setNewFolderName('');
  };

  const toggleAllVisible = (visible: boolean) => {
    onUpdateDrawings(drawings.map((d) => ({ ...d, visible })));
    onUpdateIndicators(indicators.map((i) => ({ ...i, visible })));
    onUpdateGroups(groups.map((g) => ({ ...g, visible })));
  };

  const toggleGroupVisibility = (groupId: string) => {
    const grp = groups.find((g) => g.id === groupId);
    if (!grp) return;
    const nextVis = !grp.visible;
    onUpdateGroups(groups.map((g) => (g.id === groupId ? { ...g, visible: nextVis } : g)));
    onUpdateDrawings(drawings.map((d) => (d.folderId === groupId ? { ...d, visible: nextVis } : d)));
    onUpdateIndicators(indicators.map((i) => (i.folderId === groupId ? { ...i, visible: nextVis } : i)));
  };

  const toggleGroupLock = (groupId: string) => {
    const grp = groups.find((g) => g.id === groupId);
    if (!grp) return;
    const nextLock = !grp.locked;
    onUpdateGroups(groups.map((g) => (g.id === groupId ? { ...g, locked: nextLock } : g)));
    onUpdateDrawings(drawings.map((d) => (d.folderId === groupId ? { ...d, locked: nextLock } : d)));
    onUpdateIndicators(indicators.map((i) => (i.folderId === groupId ? { ...i, locked: nextLock } : i)));
  };

  const commitRename = (kind: 'drawing' | 'indicator', id: string) => {
    const nextName = renameText.trim();
    if (nextName) {
      if (kind === 'drawing') {
        onUpdateDrawings(drawings.map((d) => (d.id === id ? { ...d, name: nextName } : d)));
      } else {
        onUpdateIndicators(indicators.map((i) => (i.id === id ? { ...i, name: nextName } : i)));
      }
    }
    setRenamingId(null);
  };

  const renderDrawingRow = (d: DrawingObject) => (
    <div
      key={d.id}
      onClick={() => onSelectDrawing?.(d.id)}
      className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-1.5 cursor-pointer ${
        selectedDrawingId === d.id
          ? 'bg-amber-500/15 border-amber-500/50 text-white'
          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <input
          type="color"
          aria-label={`Color for ${d.name}`}
          value={d.color}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) =>
            onUpdateDrawings(
              drawings.map((x) =>
                x.id === d.id
                  ? { ...x, color: e.target.value, fillColor: `${e.target.value}22` }
                  : x
              )
            )
          }
          className="w-4 h-4 bg-transparent border-0 cursor-pointer shrink-0"
        />
        {renamingId === d.id ? (
          <div className="flex items-center gap-1 flex-1" onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename('drawing', d.id);
              }}
              className="w-full bg-slate-950 border border-amber-400/50 rounded px-1.5 py-0.5 text-[11px] text-white"
            />
            <button
              type="button"
              onClick={() => commitRename('drawing', d.id)}
              className="text-emerald-400 cursor-pointer"
            >
              <Check className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <span className="truncate font-mono">{d.name}</span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        {groups.length > 0 && (
          <select
            aria-label={`Assign ${d.name} to folder`}
            value={d.folderId || ''}
            onChange={(e) =>
              onUpdateDrawings(
                drawings.map((x) =>
                  x.id === d.id ? { ...x, folderId: e.target.value || undefined } : x
                )
              )
            }
            className="bg-slate-950 border border-white/10 rounded px-1 py-0.5 text-[10px] text-slate-300 max-w-[64px]"
          >
            <option value="">Root</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}

        {onCreateAlertFromDrawing &&
          (d.tool === 'TRENDLINE' || d.tool === 'HORIZONTAL_LINE' || d.tool === 'RAY' || d.tool === 'HORIZONTAL_RAY') && (
            <button
              type="button"
              title="Create price/trendline alert"
              onClick={() => onCreateAlertFromDrawing(d)}
              className="p-1 text-amber-400 hover:bg-amber-500/20 rounded cursor-pointer"
            >
              <Bell className="w-3 h-3" />
            </button>
          )}

        <button
          type="button"
          title="Rename"
          onClick={() => {
            setRenamingId(d.id);
            setRenameText(d.name);
          }}
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          <Edit3 className="w-3 h-3" />
        </button>

        <button
          type="button"
          title={d.locked ? 'Unlock' : 'Lock'}
          aria-label={d.locked ? `Unlock ${d.name}` : `Lock ${d.name}`}
          onClick={() =>
            onUpdateDrawings(drawings.map((x) => (x.id === d.id ? { ...x, locked: !x.locked } : x)))
          }
          className="p-1 text-slate-400 hover:text-amber-300 rounded cursor-pointer"
        >
          {d.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
        </button>

        <button
          type="button"
          title={d.visible ? 'Hide' : 'Show'}
          aria-label={d.visible ? `Hide ${d.name}` : `Show ${d.name}`}
          onClick={() =>
            onUpdateDrawings(drawings.map((x) => (x.id === d.id ? { ...x, visible: !x.visible } : x)))
          }
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-500" />}
        </button>

        <button
          type="button"
          title="Delete drawing"
          aria-label={`Delete ${d.name}`}
          onClick={() => onUpdateDrawings(drawings.filter((x) => x.id !== d.id))}
          className="p-1 text-rose-400 hover:bg-rose-500/20 rounded cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );

  const renderIndicatorRow = (ind: ActiveIndicator) => (
    <div
      key={ind.id}
      className="p-2 rounded-lg border bg-white/[0.02] border-white/10 text-[11px] flex items-center justify-between gap-1.5 text-slate-300"
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ind.color }} />
        <span className="truncate font-mono">{ind.name}</span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {groups.length > 0 && (
          <select
            aria-label={`Assign ${ind.name} to folder`}
            value={ind.folderId || ''}
            onChange={(e) =>
              onUpdateIndicators(
                indicators.map((x) =>
                  x.id === ind.id ? { ...x, folderId: e.target.value || undefined } : x
                )
              )
            }
            className="bg-slate-950 border border-white/10 rounded px-1 py-0.5 text-[10px] text-slate-300 max-w-[64px]"
          >
            <option value="">Root</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          aria-label={ind.visible ? `Hide ${ind.name}` : `Show ${ind.name}`}
          onClick={() =>
            onUpdateIndicators(
              indicators.map((x) => (x.id === ind.id ? { ...x, visible: !x.visible } : x))
            )
          }
          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
        >
          {ind.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-slate-500" />}
        </button>
        <button
          type="button"
          aria-label={`Remove ${ind.name}`}
          onClick={() => onUpdateIndicators(indicators.filter((x) => x.id !== ind.id))}
          className="p-1 text-rose-400 hover:bg-rose-500/20 rounded cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );

  const ungroupedDrawings = drawings.filter((d) => !d.folderId);
  const ungroupedIndicators = indicators.filter((i) => !i.folderId);

  return (
    <div
      aria-label="Object Tree Panel"
      className="w-72 bg-[#0b0f17] border-l border-white/10 flex flex-col h-full shrink-0 text-xs"
    >
      <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between">
        <span className="font-bold text-white font-mono uppercase tracking-wider text-[11px]">
          Object Tree ({drawings.length + indicators.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => toggleAllVisible(true)}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-slate-300 cursor-pointer"
          >
            Show All
          </button>
          <button
            type="button"
            onClick={() => toggleAllVisible(false)}
            className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-slate-300 cursor-pointer"
          >
            Hide All
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Object Tree"
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Create Folder */}
      <form onSubmit={handleCreateGroup} className="p-2 border-b border-white/10 flex gap-1.5">
        <input
          type="text"
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          placeholder="New layer folder..."
          className="flex-1 bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-[11px] text-white"
        />
        <button
          type="submit"
          aria-label="Create folder"
          className="px-2 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 cursor-pointer flex items-center gap-1 text-[11px]"
        >
          <FolderPlus className="w-3.5 h-3.5" />
        </button>
      </form>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {/* Folders */}
        {groups.map((grp) => {
          const grpDrawings = drawings.filter((d) => d.folderId === grp.id);
          const grpInds = indicators.filter((i) => i.folderId === grp.id);
          return (
            <div key={grp.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-1.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateGroups(
                      groups.map((g) => (g.id === grp.id ? { ...g, expanded: !g.expanded } : g))
                    )
                  }
                  className="flex items-center gap-1.5 text-amber-300 font-semibold cursor-pointer truncate"
                >
                  {grp.expanded ? <FolderOpen className="w-3.5 h-3.5" /> : <Folder className="w-3.5 h-3.5" />}
                  <span className="truncate">{grp.name} ({grpDrawings.length + grpInds.length})</span>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleGroupLock(grp.id)}
                    className="p-1 text-slate-400 hover:text-amber-300 cursor-pointer"
                  >
                    {grp.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleGroupVisibility(grp.id)}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {grp.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                </div>
              </div>
              {grp.expanded && (
                <div className="space-y-1 pl-2">
                  {grpDrawings.map(renderDrawingRow)}
                  {grpInds.map(renderIndicatorRow)}
                </div>
              )}
            </div>
          );
        })}

        {/* Ungrouped Drawings */}
        {ungroupedDrawings.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase text-slate-400 px-1">Drawings</div>
            {ungroupedDrawings.map(renderDrawingRow)}
          </div>
        )}

        {/* Ungrouped Indicators */}
        {ungroupedIndicators.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-mono uppercase text-slate-400 px-1">Indicators</div>
            {ungroupedIndicators.map(renderIndicatorRow)}
          </div>
        )}

        {drawings.length === 0 && indicators.length === 0 && (
          <p className="text-[11px] text-slate-500 text-center py-6">
            No active drawings or indicators on this chart.
          </p>
        )}
      </div>
    </div>
  );
};
