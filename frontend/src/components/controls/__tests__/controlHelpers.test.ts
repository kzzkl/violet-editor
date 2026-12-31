import { describe, expect, it } from 'vitest';
import {
  addCurvePoint,
  arePropertyValuesEqual,
  computeTexturePreviewStyle,
  evaluateCurve,
  formatBitmaskHex,
  getActiveFlagNames,
  getTextureDisplayName,
  isBitSet,
  isPropertyModified,
  normalizeCurvePoints,
  removeCurvePoint,
  setAllBits,
  toggleBit,
  updateCurvePoint,
} from '@/components/controls/controlHelpers';
import type { PropertyDesc } from '@/protocol/types';

describe('controlHelpers', () => {
  it('compares all PropertyValue kinds accurately and detects modified properties', () => {
    expect(arePropertyValuesEqual(true, true)).toBe(true);
    expect(arePropertyValuesEqual(true, false)).toBe(false);
    expect(arePropertyValuesEqual(0.1 + 0.2, 0.3)).toBe(true);
    expect(arePropertyValuesEqual([1, 2, 3], [1, 2, 3.0000001])).toBe(true);
    expect(arePropertyValuesEqual([1, 2, 3], [1, 2, 3.1])).toBe(false);
    expect(
      arePropertyValuesEqual(
        [
          [0, 0],
          [0.5, 0.5],
          [1, 1],
        ],
        [
          [0, 0],
          [0.5, 0.5],
          [1, 1],
        ],
      ),
    ).toBe(true);
    expect(
      arePropertyValuesEqual(
        [
          [0, 0],
          [1, 1],
        ],
        [
          [0, 0],
          [0.5, 0.2],
          [1, 1],
        ],
      ),
    ).toBe(false);

    const unmodified: PropertyDesc = {
      key: 'roughness',
      label: 'Roughness',
      kind: 'float',
      value: 0.65,
      defaultValue: 0.65,
    };
    const modified: PropertyDesc = { ...unmodified, value: 0.4 };
    const noDefault: PropertyDesc = {
      key: 'x',
      label: 'X',
      kind: 'float',
      value: 2,
    };

    expect(isPropertyModified(unmodified)).toBe(false);
    expect(isPropertyModified(modified)).toBe(true);
    expect(isPropertyModified(noDefault)).toBe(false);
  });

  it('handles bitmask bit queries, toggling, setAllBits, hex formatting, and active flag names', () => {
    const flags = ['MainPass', 'ShadowCaster', 'Reflection', 'GI', 'Outline'];
    let mask = 0b01011;

    expect(isBitSet(mask, 0)).toBe(true);
    expect(isBitSet(mask, 2)).toBe(false);
    expect(isBitSet(mask, -1)).toBe(false);
    expect(getActiveFlagNames(mask, flags)).toEqual(['MainPass', 'ShadowCaster', 'GI']);
    expect(formatBitmaskHex(mask, flags.length)).toBe('0x0B');

    mask = toggleBit(mask, 2);
    expect(isBitSet(mask, 2)).toBe(true);
    expect(mask).toBe(0b01111);

    expect(setAllBits(5)).toBe(0b11111);
    expect(setAllBits(0)).toBe(0);
  });

  it('normalizes, evaluates, adds, moves (with endpoint x-lock), and removes curve points safely', () => {
    expect(normalizeCurvePoints([])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(
      normalizeCurvePoints([
        [1.5, 2],
        [-0.4, -1],
        [0.5, 0.25],
      ]),
    ).toEqual([
      [0, 0],
      [0.5, 0.25],
      [1, 1],
    ]);

    const curve = [
      [0, 0],
      [0.5, 0.2],
      [1, 1],
    ] as Array<[number, number]>;
    expect(evaluateCurve(curve, 0)).toBe(0);
    expect(evaluateCurve(curve, 0.25)).toBe(0.1);
    expect(evaluateCurve(curve, 0.75)).toBe(0.6);
    expect(evaluateCurve(curve, 1)).toBe(1);

    const added = addCurvePoint(curve, 0.25, 0.8);
    expect(added).toHaveLength(4);
    expect(added[1]).toEqual([0.25, 0.8]);

    // Endpoint 0 stays pinned at x=0, endpoint last stays pinned at x=1
    const movedStart = updateCurvePoint(curve, 0, 0.4, 0.5);
    expect(movedStart[0]).toEqual([0, 0.5]);
    const movedEnd = updateCurvePoint(curve, 2, 0.6, 0.8);
    expect(movedEnd[2]).toEqual([1, 0.8]);

    // Interior point clamps x strictly between neighbors
    const movedMid = updateCurvePoint(added, 1, 0.9, 0.4);
    expect(movedMid[1][0]).toBeLessThan(added[2][0]);
    expect(movedMid[1][1]).toBe(0.4);

    // Removing interior point works; removing endpoints is ignored
    expect(removeCurvePoint(curve, 0)).toHaveLength(3);
    expect(removeCurvePoint(curve, 2)).toHaveLength(3);
    const removed = removeCurvePoint(curve, 1);
    expect(removed).toEqual([
      [0, 0],
      [1, 1],
    ]);
    // Minimum 2 points preserved
    expect(removeCurvePoint(removed, 0)).toHaveLength(2);
  });

  it('extracts texture display names and semantic preview swatch styles', () => {
    expect(getTextureDisplayName('')).toBe('None');
    expect(getTextureDisplayName('assets/textures/sponza_arch_albedo.ktx2')).toBe(
      'sponza_arch_albedo.ktx2',
    );
    expect(getTextureDisplayName('C:\\assets\\brick_normal.ktx2')).toBe('brick_normal.ktx2');

    expect(computeTexturePreviewStyle('').assigned).toBe(false);
    expect(computeTexturePreviewStyle('assets/textures/sponza_arch_normal.ktx2').badge).toBe('NRM');
    expect(computeTexturePreviewStyle('assets/textures/sky_transmittance_lut.ktx2').badge).toBe(
      'LUT',
    );
    expect(computeTexturePreviewStyle('assets/textures/custom_metal_roughness.ktx2').badge).toBe(
      'ORM',
    );
    const customA = computeTexturePreviewStyle('assets/textures/my_custom_tex.ktx2');
    const customB = computeTexturePreviewStyle('assets/textures/my_custom_tex.ktx2');
    expect(customA).toEqual(customB);
    expect(customA.assigned).toBe(true);
  });
});
