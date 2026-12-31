import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SchemaPropertyRow } from '@/components/controls/PropertyControls';
import type { PropertyDesc, PropertyValue } from '@/protocol/types';

type ActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('SchemaPropertyRow extended FE-6 controls', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    container?.remove();
    container = null;
    root = null;
    (globalThis as ActGlobal).IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  it('renders TextureSlotInput with preset selection and clear button', () => {
    const onChange = vi.fn<(val: PropertyValue) => void>();
    const prop: PropertyDesc = {
      key: 'albedo_map',
      label: 'Albedo Map',
      kind: 'texture',
      value: 'assets/textures/sponza_arch_albedo.ktx2',
      defaultValue: 'assets/textures/sponza_arch_albedo.ktx2',
    };

    act(() => {
      root?.render(<SchemaPropertyRow prop={prop} onChange={onChange} />);
    });

    const clearBtn = container?.querySelector('button[aria-label="Clear texture slot"]');
    expect(clearBtn).not.toBeNull();
    act(() => {
      clearBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith('');

    const pickerBtn = container?.querySelector('button[aria-label="Pick preset texture asset"]');
    act(() => {
      pickerBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const lionPreset = Array.from(container?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('Sponza Lion Albedo'),
    );
    expect(lionPreset).toBeDefined();
    act(() => {
      lionPreset?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith('assets/textures/sponza_lion_albedo.ktx2');
  });

  it('renders BitmaskInput flag chips and toggles bits cleanly', () => {
    const onChange = vi.fn<(val: PropertyValue) => void>();
    const prop: PropertyDesc = {
      key: 'render_layers',
      label: 'Render Layers',
      kind: 'bitmask',
      flags: ['MainPass', 'ShadowCaster', 'Reflection'],
      value: 0b011,
      defaultValue: 0b011,
    };

    act(() => {
      root?.render(<SchemaPropertyRow prop={prop} onChange={onChange} />);
    });

    const reflectionBtn = Array.from(container?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent === 'Reflection',
    );
    expect(reflectionBtn).toBeDefined();
    act(() => {
      reflectionBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(0b111);

    const noneBtn = Array.from(container?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent === 'None',
    );
    act(() => {
      noneBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(0);
  });

  it('renders CurveEditor with SVG control points and preset application', () => {
    const onChange = vi.fn<(val: PropertyValue) => void>();
    const prop: PropertyDesc = {
      key: 'falloff_curve',
      label: 'Falloff Curve',
      kind: 'curve',
      value: [
        [0, 1],
        [0.5, 0.5],
        [1, 0],
      ],
      defaultValue: [
        [0, 1],
        [0.5, 0.5],
        [1, 0],
      ],
    };

    act(() => {
      root?.render(<SchemaPropertyRow prop={prop} onChange={onChange} />);
    });

    expect(container?.querySelectorAll('circle').length).toBe(3);

    const linearBtn = Array.from(container?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent === 'Lin',
    );
    expect(linearBtn).toBeDefined();
    act(() => {
      linearBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith([
      [0, 0],
      [1, 1],
    ]);
  });

  it('shows Modified dot + Reset-to-Default button when value diverges, and Mixed badge in multi-select mode', () => {
    const onChange = vi.fn<(val: PropertyValue) => void>();
    const prop: PropertyDesc = {
      key: 'roughness',
      label: 'Roughness',
      kind: 'float',
      value: 0.25,
      defaultValue: 0.65,
      min: 0,
      max: 1,
      step: 0.01,
    };

    act(() => {
      root?.render(<SchemaPropertyRow prop={prop} onChange={onChange} />);
    });

    const resetBtn = container?.querySelector('button[aria-label="Reset Roughness to default"]');
    expect(resetBtn).not.toBeNull();
    act(() => {
      resetBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(0.65);

    act(() => {
      root?.render(<SchemaPropertyRow prop={prop} onChange={onChange} mixed />);
    });
    expect(container?.textContent).toContain('Mixed');
    expect(container?.querySelector('button[aria-label="Reset Roughness to default"]')).toBeNull();
  });
});
