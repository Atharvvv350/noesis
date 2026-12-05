import { Mark, mergeAttributes } from '@tiptap/react';

export type HighlightColorId = 'yellow' | 'mint' | 'sky' | 'lavender' | 'rose';

export interface HighlightColorOption {
  id: HighlightColorId;
  label: string;
  swatchHex: string;
}

export const DEFAULT_HIGHLIGHT_COLOR: HighlightColorId = 'yellow';

export const HIGHLIGHT_COLORS: HighlightColorOption[] = [
  { id: 'yellow', label: 'Canary Yellow', swatchHex: '#fde047' },
  { id: 'mint', label: 'Sage Mint', swatchHex: '#86efac' },
  { id: 'sky', label: 'Soft Sky', swatchHex: '#7dd3fc' },
  { id: 'lavender', label: 'Lilac', swatchHex: '#d8b4fe' },
  { id: 'rose', label: 'Coral Blush', swatchHex: '#fda4af' },
];

const VALID_HIGHLIGHT_COLORS = new Set<string>(HIGHLIGHT_COLORS.map((c) => c.id));

export function normalizeHighlightColor(raw: unknown): HighlightColorId {
  if (typeof raw === 'string' && VALID_HIGHLIGHT_COLORS.has(raw)) {
    return raw as HighlightColorId;
  }
  return DEFAULT_HIGHLIGHT_COLOR;
}

/** Custom TipTap highlight mark rendering semantic `<mark data-highlight-color="...">` spans. */
export const HighlightMark = Mark.create({
  name: 'highlight',

  addAttributes() {
    return {
      color: {
        default: DEFAULT_HIGHLIGHT_COLOR,
        parseHTML: (element: HTMLElement) =>
          normalizeHighlightColor(
            element.getAttribute('data-highlight-color') ?? element.getAttribute('data-color'),
          ),
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-highlight-color': normalizeHighlightColor(attributes.color),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'mark' }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-h': () => {
        if (this.editor.isActive(this.name)) {
          return this.editor.commands.unsetMark(this.name);
        }
        return this.editor.commands.setMark(this.name, { color: DEFAULT_HIGHLIGHT_COLOR });
      },
    };
  },
});
