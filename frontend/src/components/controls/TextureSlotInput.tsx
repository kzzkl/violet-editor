import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Image as ImageIcon, X } from 'lucide-react';
import {
  TEXTURE_ASSET_PRESETS,
  computeTexturePreviewStyle,
  getTextureDisplayName,
} from './controlHelpers';

export interface TextureSlotInputProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}

export const TextureSlotInput: React.FC<TextureSlotInputProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const preview = computeTexturePreviewStyle(value);
  const displayName = getTextureDisplayName(value);

  useEffect(() => {
    if (!pickerOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [pickerOpen]);

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={`flex items-center gap-1.5 h-7 px-1 rounded bg-[#141418] border border-zinc-700/70 ${
          disabled ? 'opacity-50' : 'hover:border-zinc-500 focus-within:border-violet-500'
        }`}
      >
        <div
          className="relative w-5 h-5 rounded-sm border border-zinc-700 shrink-0 overflow-hidden flex items-center justify-center"
          title={value || 'No texture assigned'}
          style={
            preview.assigned
              ? {
                  background: `linear-gradient(135deg, ${preview.primary} 0%, ${preview.secondary} 100%)`,
                }
              : {
                  backgroundImage:
                    'linear-gradient(45deg, #272731 25%, transparent 25%), linear-gradient(-45deg, #272731 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #272731 75%), linear-gradient(-45deg, transparent 75%, #272731 75%)',
                  backgroundSize: '6px 6px',
                  backgroundPosition: '0 0, 0 3px, 3px -3px, -3px 0px',
                }
          }
        >
          {preview.assigned ? (
            <span className="text-[7px] font-bold tracking-tight text-white/90 drop-shadow">
              {preview.badge}
            </span>
          ) : (
            <ImageIcon className="w-2.5 h-2.5 text-zinc-500" />
          )}
        </div>

        <input
          type="text"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="None (assets/textures/...)"
          title={value || displayName}
          className="min-w-0 flex-1 bg-transparent text-[11px] font-mono text-zinc-200 placeholder-zinc-600 outline-none truncate"
        />

        {value.length > 0 && !disabled && (
          <button
            type="button"
            title="Clear texture slot"
            aria-label="Clear texture slot"
            onClick={() => onChange('')}
            className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          title="Pick preset texture asset"
          aria-label="Pick preset texture asset"
          onClick={() => setPickerOpen((open) => !open)}
          className={`p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 shrink-0 ${
            disabled ? 'cursor-not-allowed' : 'cursor-pointer'
          }`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      {pickerOpen && !disabled && (
        <div className="absolute right-0 top-full mt-1 z-30 w-64 max-h-52 overflow-y-auto rounded bg-[#18181f] border border-zinc-700 shadow-xl py-1">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800">
            Texture Presets
          </div>
          {TEXTURE_ASSET_PRESETS.map((preset) => {
            const swatch = computeTexturePreviewStyle(preset.path);
            const active = preset.path === value;
            return (
              <button
                key={preset.path || '__none__'}
                type="button"
                onClick={() => {
                  onChange(preset.path);
                  setPickerOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 text-left text-[11px] cursor-pointer ${
                  active
                    ? 'bg-violet-600/25 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800/80'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded-sm border border-zinc-700 shrink-0"
                  style={
                    swatch.assigned
                      ? {
                          background: `linear-gradient(135deg, ${swatch.primary}, ${swatch.secondary})`,
                        }
                      : { backgroundColor: '#1f1f27' }
                  }
                />
                <span className="flex-1 truncate">{preset.label}</span>
                <span className="text-[9px] font-mono text-zinc-500">{preset.category}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
