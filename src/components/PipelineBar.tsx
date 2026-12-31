import { Check, Loader2, AlertCircle, ChevronRight } from 'lucide-react';
import type { PipelineStageState } from '../types/studio';

interface PipelineBarProps {
  stages: PipelineStageState[];
}

export function PipelineBar({ stages }: PipelineBarProps) {
  return (
    <div
      aria-label="7-step reconstruction pipeline"
      data-testid="pipeline-bar-7step"
      className="shrink-0 w-full min-w-0 flex items-center gap-0.5 px-2.5 py-1.5 bg-[#0A0D13] border-b border-[#1F2430] overflow-x-auto studio-scroll"
    >
      {stages.map((stage, idx) => {
        const isDone = stage.status === 'done';
        const isRun = stage.status === 'running';
        const isErr = stage.status === 'error';

        return (
          <div key={stage.id} className="flex items-center gap-0.5 shrink-0">
            <div
              title={stage.detail}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap transition-colors ${
                isDone
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : isRun
                    ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200'
                    : isErr
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      : 'bg-[#12161f] border-[#1F2430] text-slate-400'
              }`}
            >
              <span
                className={`inline-flex items-center justify-center w-3 h-3 rounded-full text-[8px] font-mono ${
                  isDone
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : isRun
                      ? 'text-cyan-300'
                      : isErr
                        ? 'text-rose-300'
                        : 'text-slate-500'
                }`}
              >
                {isDone ? (
                  <Check className="w-2 h-2" aria-hidden="true" />
                ) : isRun ? (
                  <Loader2 className="w-2 h-2 animate-spin" aria-hidden="true" />
                ) : isErr ? (
                  <AlertCircle className="w-2 h-2" aria-hidden="true" />
                ) : (
                  stage.stepNumber
                )}
              </span>
              <span>
                {stage.stepNumber}. {stage.shortLabel}
              </span>
            </div>
            {idx < stages.length - 1 && (
              <ChevronRight className="w-2.5 h-2.5 text-[#2f3748] shrink-0" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}
