import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Sparkles } from 'lucide-react';
import type { AutoPackResult, LayoutDiagnostic } from '@/structLayout';

export interface DiagnosticsPanelProps {
  diagnostics: readonly LayoutDiagnostic[];
  packPreview: AutoPackResult;
  onFocusField: (fieldId: string) => void;
  onAutoPack: () => void;
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  diagnostics,
  packPreview,
  onFocusField,
  onAutoPack,
}) => {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#15151a]">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800 bg-[#1a1a22] shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-zinc-200 uppercase tracking-wider">
            Diagnostics
          </span>
          {errorCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-[10px]">
              {errorCount} err
            </span>
          )}
          {warningCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]">
              {warningCount} warn
            </span>
          )}
          {diagnostics.length === 0 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono text-[10px]">
              Clean
            </span>
          )}
        </div>

        {packPreview.changed && (
          <button
            type="button"
            onClick={onAutoPack}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-medium cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            Auto-Pack
            {packPreview.bytesSavedCbuffer > 0 ? ` (-${packPreview.bytesSavedCbuffer}B)` : ''}
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-zinc-800/60">
        {diagnostics.length === 0 ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[11px] text-emerald-300/90">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Zero mismatches, zero padding holes, and zero 16-byte register straddle hazards.
            </span>
          </div>
        ) : (
          diagnostics.map((diag) => {
            const Icon =
              diag.severity === 'error'
                ? AlertCircle
                : diag.severity === 'warning'
                  ? AlertTriangle
                  : Info;
            const iconClass =
              diag.severity === 'error'
                ? 'text-rose-400'
                : diag.severity === 'warning'
                  ? 'text-amber-400'
                  : 'text-sky-400';

            return (
              <div
                key={diag.id}
                onClick={() => {
                  if (diag.fieldId) onFocusField(diag.fieldId);
                }}
                className={`flex items-start gap-2 px-3 py-2 text-[11px] ${
                  diag.fieldId ? 'cursor-pointer hover:bg-zinc-800/40' : ''
                }`}
              >
                <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${iconClass}`} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-zinc-200 leading-snug">{diag.message}</div>
                  {diag.suggestion && (
                    <div className="text-[10px] text-zinc-400 leading-snug">{diag.suggestion}</div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
