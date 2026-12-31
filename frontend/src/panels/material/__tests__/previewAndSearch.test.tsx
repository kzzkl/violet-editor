// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileMaterialGraphToGlsl } from '@/material/glslCompiler';
import { getMaterialPreset } from '@/material/presets';
import { MaterialPreviewCanvas } from '@/panels/material/MaterialPreviewCanvas';
import { isEditableEventTarget } from '@/panels/material/nodeSearch';

describe('MaterialPreviewCanvas graceful fallback & keyboard guard', () => {
  const originalActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      originalActEnv;
  });

  it('renders graceful fallback without crashing when WebGL2 context is unavailable (jsdom)', () => {
    const glsl = compileMaterialGraphToGlsl(getMaterialPreset('standard_pbr').createGraph());
    expect(glsl.ok).toBe(true);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(React.createElement(MaterialPreviewCanvas, { glslResult: glsl }));
    });

    expect(host.textContent).toContain('WebGL2 Preview Unavailable');

    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it('correctly identifies editable elements so shortcuts never hijack typing', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editableDiv = document.createElement('div');
    editableDiv.setAttribute('contenteditable', 'true');
    const plainDiv = document.createElement('div');
    const button = document.createElement('button');

    expect(isEditableEventTarget(input)).toBe(true);
    expect(isEditableEventTarget(textarea)).toBe(true);
    expect(isEditableEventTarget(select)).toBe(true);
    expect(isEditableEventTarget(editableDiv)).toBe(true);
    expect(isEditableEventTarget(plainDiv)).toBe(false);
    expect(isEditableEventTarget(button)).toBe(false);
    expect(isEditableEventTarget(null)).toBe(false);
  });
});
