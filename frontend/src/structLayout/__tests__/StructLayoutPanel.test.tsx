import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StructLayoutPanel } from '@/panels/StructLayoutPanel';
import { publishStructLayoutInspect } from '../externalLink';

type ActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe('StructLayoutPanel UI integration', () => {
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

  it('renders pbr_material_constant by default, switches to unpacked_pbr_example, and resolves mismatches via Auto-Pack', () => {
    act(() => {
      root?.render(<StructLayoutPanel />);
    });

    expect(container?.textContent).toContain('48B');
    expect(container?.textContent).toContain('0 Mismatches');
    expect(container?.textContent).toContain('ABI Match');
    expect(container?.textContent).toContain('struct pbr_material_constant');

    // Switch preset to unpacked_pbr_example via native value setter + change event.
    const presetSelect = container?.querySelector(
      'select[aria-label="Violet Engine struct preset"]',
    ) as HTMLSelectElement | null;
    expect(presetSelect).not.toBeNull();

    act(() => {
      if (presetSelect) {
        presetSelect.value = 'unpacked_pbr_example';
        presetSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    expect(container?.textContent).toContain('64B');
    expect(container?.textContent).toContain('7 Field Mismatches');

    // Click the toolbar Auto-Pack button.
    const autoPackButton = Array.from(container?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Auto-Pack') && btn.textContent?.includes('-16B'),
    );
    expect(autoPackButton).toBeDefined();

    act(() => {
      autoPackButton?.click();
    });

    expect(container?.textContent).toContain('0 Mismatches');
    expect(container?.textContent).toContain('Auto-Packed: saved 16B in cbuffer, fixed 7 mismatches');
  });

  it('switches to C++20 codegen tab with static_assert guards and accepts external inspect payloads', () => {
    act(() => {
      root?.render(<StructLayoutPanel />);
    });

    const cppTab = Array.from(container?.querySelectorAll('button') ?? []).find(
      (btn) => btn.textContent?.trim() === 'C++20 (+ static_assert)',
    );
    expect(cppTab).toBeDefined();

    act(() => {
      cppTab?.click();
    });

    expect(container?.textContent).toContain('violet::vec3f albedo');
    expect(container?.textContent).toContain('static_assert(sizeof(pbr_material_constant) == 48');
    expect(container?.textContent).toContain('static_assert(offsetof(pbr_material_constant, emissive_texture) == 44');

    // Push a linked payload via externalLink bridge.
    act(() => {
      publishStructLayoutInspect({
        structName: 'linked_material_constant',
        fields: [
          { id: 'l0', name: 'tint', type: 'float3' },
          { id: 'l1', name: 'opacity', type: 'float' },
        ],
        leftTarget: 'hlsl_cbuffer',
        rightTarget: 'cpp_msvc',
      });
    });

    expect(container?.textContent).toContain('static_assert(sizeof(linked_material_constant) == 16');
    expect(container?.textContent).toContain('0 Mismatches');
  });
});
