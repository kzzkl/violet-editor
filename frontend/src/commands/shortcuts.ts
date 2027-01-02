export interface KeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target?: EventTarget | null;
}

export interface ParsedShortcut {
  raw: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  /** Platform-agnostic primary modifier matching either Ctrl or Meta (Cmd). */
  mod: boolean;
  /** Normalized lowercase key name (e.g. 'k', 'p', 'z', 'escape', ' '). */
  key: string;
  /** Human-readable keycap tokens (e.g. ['Ctrl', 'Shift', 'P']). */
  tokens: string[];
}

export interface MatchShortcutOptions {
  /**
   * When true, a `Ctrl+...` shortcut also matches `metaKey` (Cmd on macOS).
   * Defaults to false so unit-level `Ctrl` matching stays explicit unless opted in.
   */
  acceptMetaAsCtrl?: boolean;
}

export interface GlobalShortcutGuardOptions extends MatchShortcutOptions {
  /** Permit firing even when focus is inside an editable form/text control. */
  allowInEditable?: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  escape: 'escape',
  space: ' ',
  spacebar: ' ',
  ' ': ' ',
  return: 'enter',
  enter: 'enter',
  del: 'delete',
  delete: 'delete',
  bs: 'backspace',
  backspace: 'backspace',
  tab: 'tab',
  up: 'arrowup',
  arrowup: 'arrowup',
  down: 'arrowdown',
  arrowdown: 'arrowdown',
  left: 'arrowleft',
  arrowleft: 'arrowleft',
  right: 'arrowright',
  arrowright: 'arrowright',
  plus: '+',
  minus: '-',
};

const DISPLAY_KEY_LABELS: Record<string, string> = {
  escape: 'Esc',
  ' ': 'Space',
  enter: 'Enter',
  delete: 'Del',
  backspace: 'Backspace',
  tab: 'Tab',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
};

const EDITABLE_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

interface DomElementLike {
  tagName?: unknown;
  isContentEditable?: unknown;
  getAttribute?: (name: string) => string | null;
  parentElement?: DomElementLike | null;
}

export function normalizeKeyName(rawKey: string): string {
  if (rawKey === ' ') {
    return ' ';
  }
  const lowered = rawKey.trim().toLowerCase();
  if (!lowered) {
    return '';
  }
  return KEY_ALIASES[lowered] ?? lowered;
}

function formatKeyToken(normalizedKey: string): string {
  if (DISPLAY_KEY_LABELS[normalizedKey]) {
    return DISPLAY_KEY_LABELS[normalizedKey];
  }
  if (normalizedKey.length === 1) {
    return normalizedKey.toUpperCase();
  }
  if (/^f\d{1,2}$/i.test(normalizedKey)) {
    return normalizedKey.toUpperCase();
  }
  return normalizedKey.charAt(0).toUpperCase() + normalizedKey.slice(1);
}

/**
 * Parses a shortcut descriptor like `"Ctrl+K"`, `"Ctrl+Shift+P"`, `"Mod+Z"`, or `"Escape"`.
 * Returns `null` for empty or malformed inputs lacking a primary key.
 */
export function parseShortcut(spec: string): ParsedShortcut | null {
  const trimmed = spec.trim();
  if (!trimmed) {
    return null;
  }

  // Handle explicit "+" key combinations like "Ctrl++" gracefully.
  const rawParts: string[] = [];
  let buffer = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '+' && buffer.length > 0) {
      rawParts.push(buffer);
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  if (buffer.length > 0) {
    rawParts.push(buffer);
  }

  let ctrl = false;
  let shift = false;
  let alt = false;
  let meta = false;
  let mod = false;
  let primaryKey = '';

  for (const part of rawParts) {
    const token = part.trim().toLowerCase();
    if (!token) {
      continue;
    }
    if (token === 'ctrl' || token === 'control') {
      ctrl = true;
    } else if (token === 'shift') {
      shift = true;
    } else if (token === 'alt' || token === 'option') {
      alt = true;
    } else if (token === 'meta' || token === 'cmd' || token === 'command') {
      meta = true;
    } else if (token === 'mod') {
      mod = true;
    } else {
      if (primaryKey) {
        // Multiple non-modifier keys in one chord are invalid.
        return null;
      }
      primaryKey = normalizeKeyName(part);
    }
  }

  if (!primaryKey) {
    return null;
  }

  const tokens: string[] = [];
  if (mod || ctrl) {
    tokens.push('Ctrl');
  }
  if (meta && !mod) {
    tokens.push('Meta');
  }
  if (alt) {
    tokens.push('Alt');
  }
  if (shift) {
    tokens.push('Shift');
  }
  tokens.push(formatKeyToken(primaryKey));

  return {
    raw: trimmed,
    ctrl,
    shift,
    alt,
    meta,
    mod,
    key: primaryKey,
    tokens,
  };
}

export function formatShortcutTokens(shortcut: string | ParsedShortcut): string[] {
  const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  return parsed ? [...parsed.tokens] : [];
}

function matchesEventKey(event: KeyboardEventLike, targetKey: string): boolean {
  const eventKey = normalizeKeyName(event.key);
  if (eventKey === targetKey) {
    return true;
  }

  // Fallback to physical key code for letter/digit combos where Alt/Shift alters event.key.
  if (event.code) {
    if (targetKey.length === 1 && targetKey >= 'a' && targetKey <= 'z') {
      return event.code.toLowerCase() === `key${targetKey}`;
    }
    if (targetKey.length === 1 && targetKey >= '0' && targetKey <= '9') {
      return event.code.toLowerCase() === `digit${targetKey}`;
    }
  }

  return false;
}

export function matchesShortcut(
  event: KeyboardEventLike,
  shortcut: string | ParsedShortcut,
  options?: MatchShortcutOptions,
): boolean {
  if (event.isComposing) {
    return false;
  }

  const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  if (!parsed) {
    return false;
  }

  if (Boolean(event.shiftKey) !== parsed.shift) {
    return false;
  }
  if (Boolean(event.altKey) !== parsed.alt) {
    return false;
  }

  const acceptMetaAsCtrl = options?.acceptMetaAsCtrl ?? false;
  if (parsed.mod) {
    if (!event.ctrlKey && !event.metaKey) {
      return false;
    }
  } else if (parsed.ctrl && !parsed.meta && acceptMetaAsCtrl) {
    if (!event.ctrlKey && !event.metaKey) {
      return false;
    }
  } else {
    if (Boolean(event.ctrlKey) !== parsed.ctrl) {
      return false;
    }
    if (Boolean(event.metaKey) !== parsed.meta) {
      return false;
    }
  }

  return matchesEventKey(event, parsed.key);
}

/**
 * Returns true when an event originates inside an editable control (`<input>`,
 * `<textarea>`, `<select>`, `contentEditable` subtree, or text-entry ARIA widget)
 * so global editor shortcuts do not hijack typing.
 */
export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }

  const direct = target as DomElementLike;
  if (typeof direct.tagName === 'string' && EDITABLE_TAGS.has(direct.tagName.toUpperCase())) {
    return true;
  }

  const directRole =
    typeof direct.getAttribute === 'function' ? direct.getAttribute('role')?.toLowerCase() : null;
  if (directRole && EDITABLE_ROLES.has(directRole)) {
    return true;
  }

  // WHY: jsdom does not always synthesize `element.isContentEditable` from the
  // `contenteditable` HTML attribute, so we check both the property and ancestor attributes.
  let current: DomElementLike | null | undefined = direct;
  let guard = 0;
  while (current && guard < 64) {
    guard += 1;

    if (typeof current.getAttribute === 'function') {
      const attr = current.getAttribute('contenteditable');
      if (attr !== null) {
        const normalized = attr.trim().toLowerCase();
        if (normalized === 'false') {
          return false;
        }
        if (normalized === '' || normalized === 'true' || normalized === 'plaintext-only') {
          return true;
        }
      }
    }

    if (current.isContentEditable === true) {
      return true;
    }

    current = current.parentElement ?? null;
  }

  return false;
}

const PALETTE_SHORTCUT_CTRL_K = parseShortcut('Ctrl+K')!;
const PALETTE_SHORTCUT_CTRL_SHIFT_P = parseShortcut('Ctrl+Shift+P')!;
const ESCAPE_SHORTCUT = parseShortcut('Escape')!;

/**
 * Returns true for Command Palette open/toggle shortcuts (`Ctrl+K`, `Ctrl+Shift+P`,
 * plus macOS `Cmd` equivalents). Allowed even when an input is focused.
 */
export function isPaletteToggleShortcut(event: KeyboardEventLike): boolean {
  return (
    matchesShortcut(event, PALETTE_SHORTCUT_CTRL_K, { acceptMetaAsCtrl: true }) ||
    matchesShortcut(event, PALETTE_SHORTCUT_CTRL_SHIFT_P, { acceptMetaAsCtrl: true })
  );
}

export function isEscapeShortcut(event: KeyboardEventLike): boolean {
  return matchesShortcut(event, ESCAPE_SHORTCUT);
}

/**
 * Evaluates whether a global shortcut should execute for a keyboard event,
 * respecting `defaultPrevented`, IME composition, and editable-target guards.
 */
export function shouldHandleGlobalShortcut(
  event: KeyboardEventLike,
  shortcut: string | ParsedShortcut,
  options?: GlobalShortcutGuardOptions,
): boolean {
  if (event.defaultPrevented || event.isComposing) {
    return false;
  }
  if (!options?.allowInEditable && isEditableTarget(event.target)) {
    return false;
  }
  return matchesShortcut(event, shortcut, options);
}
