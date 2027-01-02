import React, { useMemo, useState } from 'react';
import { Check, Code2, Copy, Download } from 'lucide-react';
import {
  generateCppStruct,
  generateHlslStruct,
  generateStaticAsserts,
  sanitizeStructIdentifier,
  type LayoutTarget,
  type StructField,
} from '@/structLayout';

type CodeTab = 'hlsl' | 'cpp' | 'asserts';

export interface CodegenPaneProps {
  structName: string;
  fields: readonly StructField[];
  leftTarget: LayoutTarget;
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const CodegenPane: React.FC<CodegenPaneProps> = ({
  structName,
  fields,
  leftTarget,
}) => {
  const [activeTab, setActiveTab] = useState<CodeTab>('hlsl');
  const [copied, setCopied] = useState(false);

  const hlslTarget: 'hlsl_byte_address' | 'hlsl_cbuffer' =
    leftTarget === 'hlsl_cbuffer' ? 'hlsl_cbuffer' : 'hlsl_byte_address';

  const safeName = useMemo(
    () => sanitizeStructIdentifier(structName, 'shader_constant'),
    [structName],
  );

  const code = useMemo(() => {
    if (activeTab === 'hlsl') {
      return generateHlslStruct(safeName, fields, hlslTarget);
    }
    if (activeTab === 'cpp') {
      return generateCppStruct(safeName, fields, {
        includeStaticAsserts: true,
        assertReferenceTarget: hlslTarget,
      });
    }
    return generateStaticAsserts(safeName, fields, {
      referenceTarget: hlslTarget,
    });
  }, [activeTab, safeName, fields, hlslTarget]);

  const lines = useMemo(() => code.trimEnd().split('\n'), [code]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = code;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleDownload = () => {
    const ext = activeTab === 'hlsl' ? 'hlsli' : 'hpp';
    downloadTextFile(`${safeName}.${ext}`, code);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#141418]">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-zinc-800 bg-[#1a1a22] shrink-0">
        <div className="flex items-center gap-1">
          <Code2 className="w-3.5 h-3.5 text-violet-400 mr-1" />
          {(
            [
              {
                id: 'hlsl',
                label: hlslTarget === 'hlsl_cbuffer' ? 'HLSL (cbuffer)' : 'HLSL (Scalar)',
              },
              { id: 'cpp', label: 'C++20 (+ static_assert)' },
              { id: 'asserts', label: 'static_assert Only' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-violet-600/30 text-violet-200 border border-violet-500/50'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span className="text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            title={`Download ${safeName}.${activeTab === 'hlsl' ? 'hlsli' : 'hpp'}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>.{activeTab === 'hlsl' ? 'hlsli' : 'hpp'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-2.5 font-mono text-[11px] leading-[1.45] select-text">
        {lines.map((line, idx) => (
          <div key={idx} className="flex gap-3 hover:bg-zinc-800/30 px-1 rounded-xs">
            <span className="w-6 text-right text-zinc-600 select-none shrink-0">{idx + 1}</span>
            <span
              className={`whitespace-pre ${
                line.trimStart().startsWith('//')
                  ? 'text-zinc-500'
                  : line.trimStart().startsWith('static_assert')
                    ? 'text-emerald-300/90'
                    : line.trimStart().startsWith('#')
                      ? 'text-fuchsia-300/90'
                      : 'text-zinc-200'
              }`}
            >
              {line}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
