/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Jost', 'system-ui', 'sans-serif'],
        serif: ['Fraunces', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        // Backed by CSS variables (defined in globals.css under :root / .dark) so every
        // existing notion-* utility automatically follows the active theme - no renaming
        // and no per-component dark: overrides needed.
        notion: {
          bg: 'var(--color-bg)',
          sidebar: 'var(--color-surface)',
          hover: 'var(--color-surface-2)',
          border: 'var(--color-border)',
          text: 'var(--color-text)',
          secondary: 'var(--color-muted)',
          accent: 'var(--color-accent)',
          'accent-hover': 'var(--color-accent-hover)',
        },
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        lift: 'var(--shadow-lift)',
      },
      transitionProperty: {
        'opacity-transform': 'opacity, transform',
      },
    },
  },
  plugins: [],
};
