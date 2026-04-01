/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        // Surface colors — driven by theme CSS variables
        surface: {
          DEFAULT: 'var(--surface-background)',
          card: 'var(--surface-card)',
          elevated: 'var(--surface-elevated)',
          terminal: 'var(--surface-terminal)',
        },
        // Accent colors
        accent: {
          DEFAULT: 'var(--accent-primary)',
          hover: 'var(--accent-hover)',
          muted: 'var(--accent-muted)',
          subtle: 'var(--accent-subtle)',
          selection: 'var(--accent-selection)',
          success: 'var(--accent-success)',
          info: 'var(--accent-info)',
        },
        // Theme-aware text tiers (replace text-white/XX)
        theme: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          tertiary: 'var(--text-tertiary)',
          muted: 'var(--text-muted)',
          faint: 'var(--text-faint)',
          link: 'var(--text-link)',
        },
        // Status colors
        status: {
          running: 'var(--status-running)',
          idle: 'var(--status-idle)',
          completed: 'var(--status-completed)',
          error: 'var(--status-error)',
          spawning: 'var(--status-spawning)',
          stopped: 'var(--status-stopped)',
          warning: 'var(--status-warning)',
          modified: 'var(--status-modified)',
        },
        // Border colors
        border: {
          DEFAULT: 'var(--border-default)',
          subtle: 'var(--border-subtle)',
          accent: 'var(--border-accent)',
        },
        // Canvas colors
        canvas: {
          edgeInactive: 'var(--canvas-edge-inactive)',
          edgeActive: 'var(--canvas-edge-active)',
          dots: 'var(--canvas-dots)',
        },
        // Syntax colors
        syntax: {
          comment: 'var(--syntax-comment)',
          keyword: 'var(--syntax-keyword)',
          string: 'var(--syntax-string)',
          number: 'var(--syntax-number)',
          type: 'var(--syntax-type)',
          function: 'var(--syntax-function)',
        },
        // Diff colors
        diff: {
          added: 'var(--diff-added)',
          modified: 'var(--diff-modified)',
          deleted: 'var(--diff-deleted)',
        },
      }
    }
  },
  plugins: []
}
