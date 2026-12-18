/** Chart palette — soft blue / cyan / neutral, matching the dashboard reference. */

export const CHART_COLORS = {
  accent: '#7FA9FF',
  yellow: '#67E8F9',
  pos: '#4ADE80',
  ink: '#F4F4F6',
  ink2: '#A6A6B2',
  ink3: '#6F6F7B',
  grid: '#24242B',
  axis: '#33333B',
  tick: '#45454E',
  warn: '#FBBF24',
  neg: '#FF6B7A',
  surface: '#1E1E23',
  raised: '#16161A',
  elevated: '#26262C',
} as const;

const CATEGORY_PALETTE = ['#7FA9FF', '#67E8F9', '#F0ABFC', '#4ADE80', '#FBBF24', '#A6A6B2'];

const CATEGORY_COLORS: Record<string, string> = {
  computers: '#7FA9FF',
  accessories: '#67E8F9',
  audio: '#F0ABFC',
  displays: '#4ADE80',
  'home office': '#FBBF24',
  software: '#A6A6B2',
};

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

/** Stable colour for a category; unknown categories hash into the palette. */
export function categoryColor(category: string, index?: number): string {
  const key = category.trim().toLowerCase();
  if (CATEGORY_COLORS[key]) return CATEGORY_COLORS[key];
  if (index !== undefined) return CATEGORY_PALETTE[index % CATEGORY_PALETTE.length];
  return CATEGORY_PALETTE[hashString(key) % CATEGORY_PALETTE.length];
}

export const CATEGORY_FALLBACK_PALETTE = CATEGORY_PALETTE;
