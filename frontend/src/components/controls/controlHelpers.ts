import type { CurvePoint, PropertyDesc, PropertyValue } from '@/protocol/types';

const FLOAT_EPSILON = 1e-6;

function isCurvePointArray(value: PropertyValue): value is CurvePoint[] {
  return (
    Array.isArray(value) &&
    (value.length === 0 || (Array.isArray(value[0]) && value[0].length === 2))
  );
}

function isVec3Value(value: PropertyValue): value is [number, number, number] {
  return Array.isArray(value) && value.length === 3 && typeof value[0] === 'number';
}

export function arePropertyValuesEqual(a: PropertyValue, b: PropertyValue): boolean {
  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return a === b;
  }
  if (typeof a === 'string' && typeof b === 'string') {
    return a === b;
  }
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) {
      return true;
    }
    return Math.abs(a - b) <= FLOAT_EPSILON;
  }
  if (isVec3Value(a) && isVec3Value(b)) {
    return (
      Math.abs(a[0] - b[0]) <= FLOAT_EPSILON &&
      Math.abs(a[1] - b[1]) <= FLOAT_EPSILON &&
      Math.abs(a[2] - b[2]) <= FLOAT_EPSILON
    );
  }
  if (isCurvePointArray(a) && isCurvePointArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (
        Math.abs(a[i][0] - b[i][0]) > FLOAT_EPSILON ||
        Math.abs(a[i][1] - b[i][1]) > FLOAT_EPSILON
      ) {
        return false;
      }
    }
    return true;
  }
  return false;
}

export function isPropertyModified(prop: PropertyDesc): boolean {
  if (prop.defaultValue === undefined) {
    return false;
  }
  return !arePropertyValuesEqual(prop.value, prop.defaultValue);
}

export function isBitSet(mask: number, bitIndex: number): boolean {
  if (bitIndex < 0 || bitIndex >= 31) {
    return false;
  }
  return ((mask >>> 0) & (1 << bitIndex)) !== 0;
}

export function toggleBit(mask: number, bitIndex: number): number {
  if (bitIndex < 0 || bitIndex >= 31) {
    return mask >>> 0;
  }
  return ((mask >>> 0) ^ (1 << bitIndex)) >>> 0;
}

export function setAllBits(flagCount: number): number {
  const clamped = Math.max(0, Math.min(30, Math.floor(flagCount)));
  if (clamped === 0) {
    return 0;
  }
  return ((1 << clamped) - 1) >>> 0;
}

export function formatBitmaskHex(mask: number, flagCount = 8): string {
  const hexDigits = Math.max(2, Math.ceil(Math.max(1, flagCount) / 4));
  return '0x' + (mask >>> 0).toString(16).toUpperCase().padStart(hexDigits, '0');
}

export function getActiveFlagNames(mask: number, flags: string[]): string[] {
  const active: string[] = [];
  for (let i = 0; i < flags.length; i++) {
    if (isBitSet(mask, i)) {
      active.push(flags[i]);
    }
  }
  return active;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  return Math.max(0, Math.min(1, v));
}

function round3(v: number): number {
  return Number(v.toFixed(3));
}

export const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  [0, 0],
  [1, 1],
];

export const CURVE_PRESETS: Record<string, { label: string; points: CurvePoint[] }> = {
  linear: {
    label: 'Lin',
    points: [
      [0, 0],
      [1, 1],
    ],
  },
  easeInOut: {
    label: 'S-Curve',
    points: [
      [0, 0],
      [0.25, 0.12],
      [0.75, 0.88],
      [1, 1],
    ],
  },
  bloomShoulder: {
    label: 'Bloom',
    points: [
      [0, 0],
      [0.45, 0.15],
      [0.78, 0.7],
      [1, 1],
    ],
  },
  inverseFalloff: {
    label: 'Falloff',
    points: [
      [0, 1],
      [0.35, 0.72],
      [0.75, 0.2],
      [1, 0],
    ],
  },
};

export function normalizeCurvePoints(points: CurvePoint[]): CurvePoint[] {
  if (!Array.isArray(points) || points.length === 0) {
    return DEFAULT_CURVE_POINTS.map(([x, y]) => [x, y]);
  }
  const cleaned: CurvePoint[] = points
    .filter((pt) => Array.isArray(pt) && pt.length === 2)
    .map(([x, y]) => [round3(clamp01(Number(x))), round3(clamp01(Number(y)))]);

  if (cleaned.length === 0) {
    return DEFAULT_CURVE_POINTS.map(([x, y]) => [x, y]);
  }
  if (cleaned.length === 1) {
    const [, y] = cleaned[0];
    return [
      [0, y],
      [1, y],
    ];
  }
  cleaned.sort((a, b) => a[0] - b[0]);
  return cleaned;
}

export function evaluateCurve(points: CurvePoint[], t: number): number {
  const sorted = normalizeCurvePoints(points);
  const x = clamp01(t);
  if (x <= sorted[0][0]) {
    return sorted[0][1];
  }
  const last = sorted[sorted.length - 1];
  if (x >= last[0]) {
    return last[1];
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const [x0, y0] = sorted[i];
    const [x1, y1] = sorted[i + 1];
    if (x >= x0 && x <= x1) {
      const span = x1 - x0;
      if (span <= FLOAT_EPSILON) {
        return y1;
      }
      const alpha = (x - x0) / span;
      return round3(y0 + (y1 - y0) * alpha);
    }
  }
  return last[1];
}

export function addCurvePoint(points: CurvePoint[], x: number, y: number): CurvePoint[] {
  const normalized = normalizeCurvePoints(points);
  const nextX = round3(clamp01(x));
  const nextY = round3(clamp01(y));
  return normalizeCurvePoints([...normalized, [nextX, nextY]]);
}

export function updateCurvePoint(
  points: CurvePoint[],
  index: number,
  x: number,
  y: number,
): CurvePoint[] {
  const normalized = normalizeCurvePoints(points);
  if (index < 0 || index >= normalized.length) {
    return normalized;
  }
  const next = normalized.map(([px, py]): CurvePoint => [px, py]);
  const clampedY = round3(clamp01(y));

  // WHY: Lock the first and last endpoints to x=0 and x=1 (and constrain interior points
  // strictly between their neighbors) so the curve remains a single-valued function y = f(x).
  let clampedX: number;
  if (index === 0) {
    clampedX = 0;
  } else if (index === next.length - 1) {
    clampedX = 1;
  } else {
    const minX = next[index - 1][0] + 0.01;
    const maxX = next[index + 1][0] - 0.01;
    clampedX = round3(Math.max(minX, Math.min(maxX, clamp01(x))));
  }

  next[index] = [clampedX, clampedY];
  return next;
}

export function removeCurvePoint(points: CurvePoint[], index: number): CurvePoint[] {
  const normalized = normalizeCurvePoints(points);
  if (normalized.length <= 2 || index <= 0 || index >= normalized.length - 1) {
    return normalized;
  }
  return normalized.filter((_, i) => i !== index);
}

export interface TexturePresetOption {
  label: string;
  path: string;
  category: 'Albedo' | 'Normal' | 'LUT' | 'None';
}

export const TEXTURE_ASSET_PRESETS: TexturePresetOption[] = [
  { label: 'None (Unassigned)', path: '', category: 'None' },
  { label: 'Sponza Arch Albedo', path: 'assets/textures/sponza_arch_albedo.ktx2', category: 'Albedo' },
  { label: 'Sponza Arch Normal', path: 'assets/textures/sponza_arch_normal.ktx2', category: 'Normal' },
  { label: 'Sponza Lion Albedo', path: 'assets/textures/sponza_lion_albedo.ktx2', category: 'Albedo' },
  { label: 'Sponza Lion Normal', path: 'assets/textures/sponza_lion_normal.ktx2', category: 'Normal' },
  { label: 'Sponza Fabric Albedo', path: 'assets/textures/sponza_fabric_albedo.ktx2', category: 'Albedo' },
  { label: 'Sponza Floor Albedo', path: 'assets/textures/sponza_floor_albedo.ktx2', category: 'Albedo' },
  { label: 'Sponza Floor Normal', path: 'assets/textures/sponza_floor_normal.ktx2', category: 'Normal' },
  { label: 'Sky Transmittance LUT', path: 'assets/textures/sky_transmittance_lut.ktx2', category: 'LUT' },
];

export function getTextureDisplayName(assetPath: string): string {
  const trimmed = assetPath.trim();
  if (!trimmed) {
    return 'None';
  }
  const normalized = trimmed.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export interface TexturePreviewStyle {
  assigned: boolean;
  primary: string;
  secondary: string;
  badge: string;
}

export function computeTexturePreviewStyle(assetPath: string): TexturePreviewStyle {
  const trimmed = assetPath.trim();
  if (!trimmed) {
    return {
      assigned: false,
      primary: '#1f1f27',
      secondary: '#2d2d38',
      badge: 'EMPTY',
    };
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('normal') || lower.includes('_nrm')) {
    return { assigned: true, primary: '#8080ff', secondary: '#5e60ce', badge: 'NRM' };
  }
  if (lower.includes('lut') || lower.includes('sky')) {
    return { assigned: true, primary: '#38bdf8', secondary: '#f59e0b', badge: 'LUT' };
  }
  if (lower.includes('rough') || lower.includes('metal') || lower.includes('ao')) {
    return { assigned: true, primary: '#9ca3af', secondary: '#4b5563', badge: 'ORM' };
  }
  if (lower.includes('fabric') || lower.includes('banner')) {
    return { assigned: true, primary: '#b91c1c', secondary: '#7f1d1d', badge: 'TEX' };
  }
  if (lower.includes('floor') || lower.includes('ground')) {
    return { assigned: true, primary: '#78716c', secondary: '#44403c', badge: 'TEX' };
  }
  if (lower.includes('lion') || lower.includes('bronze')) {
    return { assigned: true, primary: '#b49a6c', secondary: '#6f5c3e', badge: 'TEX' };
  }
  // Deterministic fallback hue from path hash so custom textures still get a stable swatch.
  let hash = 0;
  for (let i = 0; i < trimmed.length; i++) {
    hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return {
    assigned: true,
    primary: `hsl(${hue}, 42%, 52%)`,
    secondary: `hsl(${(hue + 28) % 360}, 36%, 32%)`,
    badge: 'TEX',
  };
}
