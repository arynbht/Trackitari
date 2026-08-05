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
        // Canvas & surfaces
        canvas:   'var(--color-canvas)',
        surface:  'var(--color-surface)',
        surface2: 'var(--color-surface2)',
        // Ink
        ink:      'var(--color-ink)',
        ink2:     'var(--color-ink2)',
        muted:    'var(--color-muted)',
        // Borders
        border:   'var(--color-border)',
        divider:  'var(--color-divider)',
        // Accent
        accent:   'var(--color-accent)',
        caramel:  'var(--color-caramel)',
        // Semantic state — functional only
        success:  'var(--color-success)',
        warning:  'var(--color-warning)',
        danger:   'var(--color-danger)',
        // Legacy aliases — keep so existing pages don't break
        notion: {
          bg:              'var(--color-canvas)',
          sidebar:         'var(--color-surface)',
          hover:           'var(--color-surface2)',
          border:          'var(--color-border)',
          text:            'var(--color-ink)',
          secondary:       'var(--color-muted)',
          accent:          'var(--color-accent)',
          'accent-hover':  'var(--color-accent-hover)',
        },
      },
      borderRadius: {
        // Reduced radius scale — professional, not playful
        sm:  '3px',
        md:  '5px',
        lg:  '8px',
        xl:  '10px',
        '2xl': '12px',
      },
      boxShadow: {
        // Restrained elevation
        card:    '0 1px 2px rgba(26, 18, 8, 0.06)',
        menu:    '0 4px 16px rgba(26, 18, 8, 0.10), 0 1px 3px rgba(26, 18, 8, 0.06)',
        modal:   '0 8px 32px rgba(26, 18, 8, 0.12), 0 2px 8px rgba(26, 18, 8, 0.06)',
      },
    },
  },
  plugins: [],
};
