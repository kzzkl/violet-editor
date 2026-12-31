import React from 'react';
import {
  formatBitmaskHex,
  getActiveFlagNames,
  isBitSet,
  setAllBits,
  toggleBit,
} from './controlHelpers';

export interface BitmaskInputProps {
  value: number;
  flags?: string[];
  onChange: (next: number) => void;
  disabled?: boolean;
}

const FALLBACK_FLAGS = ['Bit 0', 'Bit 1', 'Bit 2', 'Bit 3'];

export const BitmaskInput: React.FC<BitmaskInputProps> = ({
  value,
  flags,
  onChange,
  disabled = false,
}) => {
  const flagList = flags && flags.length > 0 ? flags : FALLBACK_FLAGS;
  const activeCount = getActiveFlagNames(value, flagList).length;
  const allMask = setAllBits(flagList.length);

  return (
    <div className={`w-full space-y-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-mono text-zinc-400">
          {formatBitmaskHex(value, flagList.length)}{' '}
          <span className="text-zinc-500">
            ({activeCount}/{flagList.length})
          </span>
        </span>
        {!disabled && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChange(allMask)}
              className="px-1.5 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 text-[9px] cursor-pointer"
            >
              All
            </button>
            <button
              type="button"
              onClick={() => onChange(0)}
              className="px-1.5 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 text-[9px] cursor-pointer"
            >
              None
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {flagList.map((flagName, idx) => {
          const active = isBitSet(value, idx);
          return (
            <button
              key={`${idx}-${flagName}`}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onChange(toggleBit(value, idx))}
              className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
                active
                  ? 'bg-violet-600/30 border-violet-400/80 text-violet-100'
                  : 'bg-[#141418] border-zinc-700/70 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
              } ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            >
              {flagName}
            </button>
          );
        })}
      </div>
    </div>
  );
};
