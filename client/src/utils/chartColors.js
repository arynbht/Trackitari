// Design-system color constants for Recharts.
// Recharts renders into SVG and can't read CSS custom properties in fill/stroke attributes,
// so we mirror the token values here. Update alongside globals.css if the palette changes.

// Primary palette — light mode
export const CHART_ACCENT   = '#A34305'; // --color-accent (light)
export const CHART_CARAMEL  = '#C46A2B'; // --color-caramel (light)
export const CHART_MUTED    = '#75685A'; // --color-muted (light)
export const CHART_INK      = '#2B2118'; // --color-ink2 (light)
export const CHART_SURFACE2 = '#EFE3D2'; // --color-surface2 (light)
export const CHART_BORDER   = '#DDCEBA'; // --color-border (light)

// Semantic state — restrained, for status only, never decoration
export const CHART_SUCCESS  = '#15803d'; // green-700
export const CHART_WARNING  = '#a16207'; // amber-700
export const CHART_DANGER   = '#b91c1c'; // red-700

// Budget health thresholds (progress bars)
export const CHART_BUDGET_OK       = '#15803d';
export const CHART_BUDGET_WARN     = '#a16207';
export const CHART_BUDGET_CRITICAL = '#b91c1c';

// Multi-series palette — warm earthy progression, readable on canvas background.
// Max 7 series; use fewer when possible.
export const CHART_SERIES = [
  '#A34305', // accent — burnt orange
  '#C46A2B', // caramel
  '#75685A', // warm gray
  '#4A6741', // muted sage
  '#4A3728', // warm espresso
  '#8B6914', // warm ochre
  '#6B5B8F', // muted plum (last resort — stays restrained)
];
