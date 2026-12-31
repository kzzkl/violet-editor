import { describe, expect, it } from 'vitest';
import {
  formatShortcutTokens,
  isEditableTarget,
  isEscapeShortcut,
  isPaletteToggleShortcut,
  matchesShortcut,
  parseShortcut,
  shouldHandleGlobalShortcut,
  type KeyboardEventLike,
} from '@/commands/shortcuts';

function makeKeyEvent(overrides: Partial<KeyboardEventLike>): KeyboardEventLike {
  return {
    key: '',
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: null,
    ...overrides,
  };
}

describe('shortcuts', () => {
  describe('parseShortcut and formatShortcutTokens', () => {
    it('parses single and multi-modifier shortcuts with canonical tokens', () => {
      const ctrlK = parseShortcut('Ctrl+K');
      expect(ctrlK).toEqual({
        raw: 'Ctrl+K',
        ctrl: true,
        shift: false,
        alt: false,
        meta: false,
        mod: false,
        key: 'k',
        tokens: ['Ctrl', 'K'],
      });

      const paletteShift = parseShortcut('ctrl+shift+p');
      expect(paletteShift).toMatchObject({
        ctrl: true,
        shift: true,
        alt: false,
        meta: false,
        key: 'p',
        tokens: ['Ctrl', 'Shift', 'P'],
      });

      expect(formatShortcutTokens('Escape')).toEqual(['Esc']);
      expect(formatShortcutTokens('Mod+Alt+Space')).toEqual(['Ctrl', 'Alt', 'Space']);
      expect(formatShortcutTokens('F5')).toEqual(['F5']);
    });

    it('returns null for empty or malformed shortcut strings', () => {
      expect(parseShortcut('')).toBeNull();
      expect(parseShortcut('   ')).toBeNull();
      expect(parseShortcut('Ctrl+Shift')).toBeNull();
      expect(parseShortcut('Ctrl+A+B')).toBeNull();
      expect(formatShortcutTokens('Ctrl+')).toEqual([]);
    });
  });

  describe('matchesShortcut', () => {
    it('matches exact modifiers and key case-insensitively', () => {
      const event = makeKeyEvent({ key: 'P', ctrlKey: true, shiftKey: true });
      expect(matchesShortcut(event, 'Ctrl+Shift+P')).toBe(true);
      expect(matchesShortcut(event, 'Ctrl+P')).toBe(false);
      expect(matchesShortcut(event, 'Ctrl+Alt+Shift+P')).toBe(false);
    });

    it('supports acceptMetaAsCtrl and Mod+ platform-agnostic bindings', () => {
      const macCmdK = makeKeyEvent({ key: 'k', metaKey: true });
      expect(matchesShortcut(macCmdK, 'Ctrl+K')).toBe(false);
      expect(matchesShortcut(macCmdK, 'Ctrl+K', { acceptMetaAsCtrl: true })).toBe(true);
      expect(matchesShortcut(macCmdK, 'Mod+K')).toBe(true);

      const winCtrlK = makeKeyEvent({ key: 'k', ctrlKey: true });
      expect(matchesShortcut(winCtrlK, 'Mod+K')).toBe(true);
    });

    it('falls back to event.code when modifiers alter event.key and ignores IME composition', () => {
      const altLetter = makeKeyEvent({ key: '˚', code: 'KeyK', altKey: true });
      expect(matchesShortcut(altLetter, 'Alt+K')).toBe(true);

      const composing = makeKeyEvent({ key: 'k', ctrlKey: true, isComposing: true });
      expect(matchesShortcut(composing, 'Ctrl+K')).toBe(false);
    });

    it('identifies Command Palette toggle and Escape shortcuts', () => {
      expect(isPaletteToggleShortcut(makeKeyEvent({ key: 'k', ctrlKey: true }))).toBe(true);
      expect(isPaletteToggleShortcut(makeKeyEvent({ key: 'k', metaKey: true }))).toBe(true);
      expect(
        isPaletteToggleShortcut(makeKeyEvent({ key: 'P', ctrlKey: true, shiftKey: true })),
      ).toBe(true);
      expect(isPaletteToggleShortcut(makeKeyEvent({ key: 'p', ctrlKey: true }))).toBe(false);

      expect(isEscapeShortcut(makeKeyEvent({ key: 'Escape' }))).toBe(true);
      expect(isEscapeShortcut(makeKeyEvent({ key: 'Escape', shiftKey: true }))).toBe(false);
    });
  });

  describe('isEditableTarget and shouldHandleGlobalShortcut', () => {
    it('detects input, textarea, select, contentEditable subtrees, and textbox ARIA roles', () => {
      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      const select = document.createElement('select');
      const editableDiv = document.createElement('div');
      editableDiv.setAttribute('contenteditable', 'true');
      const nestedSpan = document.createElement('span');
      editableDiv.appendChild(nestedSpan);

      const explicitNonEditable = document.createElement('div');
      explicitNonEditable.setAttribute('contenteditable', 'false');
      editableDiv.appendChild(explicitNonEditable);

      const ariaTextbox = document.createElement('div');
      ariaTextbox.setAttribute('role', 'textbox');

      const button = document.createElement('button');
      const plainDiv = document.createElement('div');

      expect(isEditableTarget(input)).toBe(true);
      expect(isEditableTarget(textarea)).toBe(true);
      expect(isEditableTarget(select)).toBe(true);
      expect(isEditableTarget(editableDiv)).toBe(true);
      expect(isEditableTarget(nestedSpan)).toBe(true);
      expect(isEditableTarget(explicitNonEditable)).toBe(false);
      expect(isEditableTarget(ariaTextbox)).toBe(true);
      expect(isEditableTarget(button)).toBe(false);
      expect(isEditableTarget(plainDiv)).toBe(false);
      expect(isEditableTarget(null)).toBe(false);
    });

    it('blocks global shortcuts inside editable targets and when defaultPrevented is set', () => {
      const input = document.createElement('input');
      const undoInInput = makeKeyEvent({ key: 'z', ctrlKey: true, target: input });
      expect(shouldHandleGlobalShortcut(undoInInput, 'Ctrl+Z')).toBe(false);

      // Palette shortcuts explicitly opt into allowInEditable.
      const paletteInInput = makeKeyEvent({ key: 'k', ctrlKey: true, target: input });
      expect(shouldHandleGlobalShortcut(paletteInInput, 'Ctrl+K', { allowInEditable: true })).toBe(
        true,
      );

      // Respect panel-local handlers that already called event.preventDefault().
      const canvasDiv = document.createElement('div');
      const alreadyHandled = makeKeyEvent({
        key: 'z',
        ctrlKey: true,
        target: canvasDiv,
        defaultPrevented: true,
      });
      expect(shouldHandleGlobalShortcut(alreadyHandled, 'Ctrl+Z')).toBe(false);

      const globalUndo = makeKeyEvent({ key: 'z', ctrlKey: true, target: canvasDiv });
      expect(shouldHandleGlobalShortcut(globalUndo, 'Ctrl+Z')).toBe(true);
    });
  });
});
