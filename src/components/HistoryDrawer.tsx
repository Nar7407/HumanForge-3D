import { X, Trash2, Clock, UploadCloud } from 'lucide-react';
import type { HistoryCharacter } from '../types/studio';
import { formatPolyCount } from '../utils/studioLogic';

interface HistoryDrawerProps {
  open: boolean;
  items: HistoryCharacter[];
  onClose: () => void;
  onLoad: (item: HistoryCharacter) => void;
  onDelete: (id: string) => void;
}

export function HistoryDrawer({ open, items, onClose, onLoad, onDelete }: HistoryDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65" role="dialog" aria-modal="true" aria-labelledby="history-drawer-title">
      <div className="flex flex-col w-full max-w-sm h-full bg-[#0E1117] border-l border-[#1F2430] shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#1F2430]">
          <div>
            <h2 id="history-drawer-title" className="text-sm font-semibold text-slate-100">
              Local History
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {items.length} saved {items.length === 1 ? 'character' : 'characters'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1a1f2b] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-4">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center px-4">
              <Clock className="w-8 h-8 text-slate-600 mb-3" aria-hidden="true" />
              <p className="text-xs font-medium text-slate-300">No saved characters yet</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Save your current reconstruction and grooming setup to compare or reload it later.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => {
                const dateLabel = new Date(item.createdAt).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <li
                    key={item.id}
                    className="rounded-lg bg-[#0B0D12] border border-[#1F2430] overflow-hidden"
                  >
                    <div className="flex gap-3 p-2.5">
                      <div className="w-20 h-16 shrink-0 rounded-md overflow-hidden bg-[#141822] border border-[#1F2430]">
                        {item.thumbnail ? (
                          <img
                            src={item.thumbnail}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-600">
                            No preview
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="text-xs font-medium text-slate-200 truncate">{item.name}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                            {dateLabel} · {formatPolyCount(item.triangles)} tris
                          </p>
                        </div>
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              onLoad(item);
                              onClose();
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-[10px] font-medium text-cyan-200 cursor-pointer"
                          >
                            <UploadCloud className="w-3 h-3" aria-hidden="true" />
                            <span>Load</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(item.id)}
                            aria-label={`Delete ${item.name}`}
                            className="p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
