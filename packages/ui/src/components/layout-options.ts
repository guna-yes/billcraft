import type { DocumentLayoutTemplate } from '@guna-yes/billcraft-core';

/** Names shown in the layout picker. The type makes a missing layout a build error. */
export const LAYOUT_OPTIONS: Record<DocumentLayoutTemplate, { name: string; hint: string }> = {
  classic: { name: 'Classic', hint: 'Clean and familiar' },
  modern: { name: 'Modern', hint: 'Coloured band on top' },
  compact: { name: 'Compact', hint: 'Fits more on a page' },
  elegant: { name: 'Elegant', hint: 'Serif, for premium brands' },
  bold: { name: 'Bold', hint: 'Big title and amount' },
  minimal: { name: 'Minimal', hint: 'Light, lots of space' },
  sidebar: { name: 'Sidebar', hint: 'Coloured side panel' },
  traditional: { name: 'Traditional', hint: 'Boxed, like a bill book' },
  letterhead: { name: 'Letterhead', hint: 'Contact details in a footer' },
};
