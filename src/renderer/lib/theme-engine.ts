// ─── Theme Engine ───
// Single source of truth for all UI colors. Reads theme JSON, applies CSS custom
// properties, and builds Monaco/xterm theme objects.

export interface ThemeDefinition {
  name: string
  type: 'dark' | 'light'
  author?: string
  version?: string
  colors: Record<string, string>
}

// ─── Token → CSS Variable Mapping ───

const TOKEN_TO_CSS: Record<string, string> = {
  // Surface
  'surface.background': '--surface-background',
  'surface.card': '--surface-card',
  'surface.elevated': '--surface-elevated',
  'surface.terminal': '--surface-terminal',
  'surface.overlay': '--surface-overlay',
  'surface.spotlight': '--surface-spotlight',
  // Text
  'text.primary': '--text-primary',
  'text.secondary': '--text-secondary',
  'text.tertiary': '--text-tertiary',
  'text.muted': '--text-muted',
  'text.faint': '--text-faint',
  'text.link': '--text-link',
  // Accent
  'accent.primary': '--accent-primary',
  'accent.hover': '--accent-hover',
  'accent.muted': '--accent-muted',
  'accent.subtle': '--accent-subtle',
  'accent.selection': '--accent-selection',
  'accent.success': '--accent-success',
  'accent.info': '--accent-info',
  // Border
  'border.default': '--border-default',
  'border.subtle': '--border-subtle',
  'border.accent': '--border-accent',
  // Status
  'status.running': '--status-running',
  'status.idle': '--status-idle',
  'status.completed': '--status-completed',
  'status.error': '--status-error',
  'status.spawning': '--status-spawning',
  'status.stopped': '--status-stopped',
  'status.warning': '--status-warning',
  'status.modified': '--status-modified',
  // Syntax
  'syntax.comment': '--syntax-comment',
  'syntax.keyword': '--syntax-keyword',
  'syntax.string': '--syntax-string',
  'syntax.number': '--syntax-number',
  'syntax.type': '--syntax-type',
  'syntax.function': '--syntax-function',
  // Terminal
  'terminal.background': '--terminal-background',
  'terminal.foreground': '--terminal-foreground',
  'terminal.cursor': '--terminal-cursor',
  'terminal.cursorAccent': '--terminal-cursor-accent',
  'terminal.selection': '--terminal-selection',
  'terminal.black': '--terminal-black',
  'terminal.red': '--terminal-red',
  'terminal.green': '--terminal-green',
  'terminal.yellow': '--terminal-yellow',
  'terminal.blue': '--terminal-blue',
  'terminal.magenta': '--terminal-magenta',
  'terminal.cyan': '--terminal-cyan',
  'terminal.white': '--terminal-white',
  'terminal.brightBlack': '--terminal-bright-black',
  'terminal.brightRed': '--terminal-bright-red',
  'terminal.brightGreen': '--terminal-bright-green',
  'terminal.brightYellow': '--terminal-bright-yellow',
  'terminal.brightBlue': '--terminal-bright-blue',
  'terminal.brightMagenta': '--terminal-bright-magenta',
  'terminal.brightCyan': '--terminal-bright-cyan',
  'terminal.brightWhite': '--terminal-bright-white',
  // Diff
  'diff.added': '--diff-added',
  'diff.modified': '--diff-modified',
  'diff.deleted': '--diff-deleted',
  // Canvas
  'canvas.edgeInactive': '--canvas-edge-inactive',
  'canvas.edgeActive': '--canvas-edge-active',
  'canvas.dots': '--canvas-dots',
  // Terminal card chrome (text/border colors for the terminal card header/controls)
  'terminalChrome.text': '--terminal-chrome-text',
  'terminalChrome.textSecondary': '--terminal-chrome-text-secondary',
  'terminalChrome.textTertiary': '--terminal-chrome-text-tertiary',
  'terminalChrome.textMuted': '--terminal-chrome-text-muted',
  'terminalChrome.textFaint': '--terminal-chrome-text-faint',
  'terminalChrome.border': '--terminal-chrome-border',
  'terminalChrome.borderSubtle': '--terminal-chrome-border-subtle',
}

// ─── Built-in Themes ───

export const DARK_THEME: ThemeDefinition = {
  name: 'Orbiter Dark',
  type: 'dark',
  author: 'Orbiter',
  version: '1.0.0',
  colors: {
    'surface.background': '#1a1a2e',
    'surface.card': '#16213e',
    'surface.elevated': '#0f3460',
    'surface.terminal': '#1a1a2e',
    'surface.overlay': 'rgba(0,0,0,0.6)',
    'surface.spotlight': 'rgba(0,0,0,0.65)',
    'text.primary': '#ffffff',
    'text.secondary': 'rgba(255,255,255,0.8)',
    'text.tertiary': 'rgba(255,255,255,0.6)',
    'text.muted': 'rgba(255,255,255,0.4)',
    'text.faint': 'rgba(255,255,255,0.2)',
    'text.link': '#e94560',
    'accent.primary': '#e94560',
    'accent.hover': 'rgba(233,69,96,0.8)',
    'accent.muted': '#533483',
    'accent.subtle': 'rgba(233,69,96,0.2)',
    'accent.selection': 'rgba(233,69,96,0.18)',
    'accent.success': '#4ade80',
    'accent.info': '#60a5fa',
    'border.default': 'rgba(255,255,255,0.1)',
    'border.subtle': 'rgba(255,255,255,0.05)',
    'border.accent': 'rgba(233,69,96,0.4)',
    'status.running': '#4ade80',
    'status.idle': '#60a5fa',
    'status.completed': '#9ca3af',
    'status.error': '#f87171',
    'status.spawning': '#facc15',
    'status.stopped': '#6b7280',
    'status.warning': '#fde047',
    'status.modified': '#fb923c',
    'syntax.comment': '#666680',
    'syntax.keyword': '#c678dd',
    'syntax.string': '#4ecca3',
    'syntax.number': '#f0c040',
    'syntax.type': '#4a9eff',
    'syntax.function': '#e0e0e0',
    'terminal.background': '#1a1a2e',
    'terminal.foreground': 'rgba(255,255,255,0.8)',
    'terminal.cursor': '#e94560',
    'terminal.cursorAccent': '#1a1a2e',
    'terminal.selection': 'rgba(233,69,96,0.3)',
    'terminal.black': '#1a1a2e',
    'terminal.red': '#e94560',
    'terminal.green': '#4ecca3',
    'terminal.yellow': '#f0c040',
    'terminal.blue': '#4a9eff',
    'terminal.magenta': '#c678dd',
    'terminal.cyan': '#56b6c2',
    'terminal.white': '#e0e0e0',
    'terminal.brightBlack': '#666680',
    'terminal.brightRed': '#ff6b81',
    'terminal.brightGreen': '#7ee8b0',
    'terminal.brightYellow': '#ffe066',
    'terminal.brightBlue': '#82cfff',
    'terminal.brightMagenta': '#d8a0ef',
    'terminal.brightCyan': '#8ad8e0',
    'terminal.brightWhite': '#ffffff',
    'diff.added': '#4ecca3',
    'diff.modified': '#f0c040',
    'diff.deleted': '#e94560',
    'canvas.edgeInactive': 'rgba(255,255,255,0.12)',
    'canvas.edgeActive': '#e94560',
    'canvas.dots': 'rgba(255,255,255,0.06)',
    'terminalChrome.text': '#ffffff',
    'terminalChrome.textSecondary': 'rgba(255,255,255,0.8)',
    'terminalChrome.textTertiary': 'rgba(255,255,255,0.6)',
    'terminalChrome.textMuted': 'rgba(255,255,255,0.4)',
    'terminalChrome.textFaint': 'rgba(255,255,255,0.2)',
    'terminalChrome.border': 'rgba(255,255,255,0.1)',
    'terminalChrome.borderSubtle': 'rgba(255,255,255,0.05)',
  }
}

export const LIGHT_THEME: ThemeDefinition = {
  name: 'Orbiter Light',
  type: 'light',
  author: 'Orbiter',
  version: '1.0.0',
  colors: {
    'surface.background': '#f5f5f7',
    'surface.card': '#ffffff',
    'surface.elevated': '#e8e8ed',
    'surface.terminal': '#1e1e2e',
    'surface.overlay': 'rgba(0,0,0,0.4)',
    'surface.spotlight': 'rgba(0,0,0,0.5)',
    'text.primary': '#1a1a2e',
    'text.secondary': 'rgba(26,26,46,0.8)',
    'text.tertiary': 'rgba(26,26,46,0.6)',
    'text.muted': 'rgba(26,26,46,0.45)',
    'text.faint': 'rgba(26,26,46,0.2)',
    'text.link': '#c93550',
    'accent.primary': '#d63a52',
    'accent.hover': 'rgba(214,58,82,0.85)',
    'accent.muted': '#7c5aa0',
    'accent.subtle': 'rgba(214,58,82,0.12)',
    'accent.selection': 'rgba(214,58,82,0.15)',
    'accent.success': '#16a34a',
    'accent.info': '#2563eb',
    'border.default': 'rgba(0,0,0,0.12)',
    'border.subtle': 'rgba(0,0,0,0.06)',
    'border.accent': 'rgba(214,58,82,0.35)',
    'status.running': '#16a34a',
    'status.idle': '#2563eb',
    'status.completed': '#6b7280',
    'status.error': '#dc2626',
    'status.spawning': '#ca8a04',
    'status.stopped': '#9ca3af',
    'status.warning': '#d97706',
    'status.modified': '#ea580c',
    'syntax.comment': '#6b7280',
    'syntax.keyword': '#7c3aed',
    'syntax.string': '#059669',
    'syntax.number': '#b45309',
    'syntax.type': '#2563eb',
    'syntax.function': '#1a1a2e',
    'terminal.background': '#1e1e2e',
    'terminal.foreground': 'rgba(255,255,255,0.85)',
    'terminal.cursor': '#d63a52',
    'terminal.cursorAccent': '#1e1e2e',
    'terminal.selection': 'rgba(214,58,82,0.3)',
    'terminal.black': '#1e1e2e',
    'terminal.red': '#e94560',
    'terminal.green': '#4ecca3',
    'terminal.yellow': '#f0c040',
    'terminal.blue': '#4a9eff',
    'terminal.magenta': '#c678dd',
    'terminal.cyan': '#56b6c2',
    'terminal.white': '#e0e0e0',
    'terminal.brightBlack': '#666680',
    'terminal.brightRed': '#ff6b81',
    'terminal.brightGreen': '#7ee8b0',
    'terminal.brightYellow': '#ffe066',
    'terminal.brightBlue': '#82cfff',
    'terminal.brightMagenta': '#d8a0ef',
    'terminal.brightCyan': '#8ad8e0',
    'terminal.brightWhite': '#ffffff',
    'diff.added': '#059669',
    'diff.modified': '#b45309',
    'diff.deleted': '#dc2626',
    'canvas.edgeInactive': 'rgba(0,0,0,0.1)',
    'canvas.edgeActive': '#d63a52',
    'canvas.dots': 'rgba(0,0,0,0.08)',
    'terminalChrome.text': '#ffffff',
    'terminalChrome.textSecondary': 'rgba(255,255,255,0.8)',
    'terminalChrome.textTertiary': 'rgba(255,255,255,0.6)',
    'terminalChrome.textMuted': 'rgba(255,255,255,0.4)',
    'terminalChrome.textFaint': 'rgba(255,255,255,0.2)',
    'terminalChrome.border': 'rgba(255,255,255,0.1)',
    'terminalChrome.borderSubtle': 'rgba(255,255,255,0.05)',
  }
}

export const HIGH_CONTRAST_THEME: ThemeDefinition = {
  name: 'Orbiter High Contrast',
  type: 'dark',
  author: 'Orbiter',
  version: '1.0.0',
  colors: {
    'surface.background': '#000000',
    'surface.card': '#0a0a0a',
    'surface.elevated': '#1a1a1a',
    'surface.terminal': '#000000',
    'surface.overlay': 'rgba(0,0,0,0.85)',
    'surface.spotlight': 'rgba(0,0,0,0.8)',
    'text.primary': '#ffffff',
    'text.secondary': '#e0e0e0',
    'text.tertiary': '#b0b0b0',
    'text.muted': '#808080',
    'text.faint': '#606060',
    'text.link': '#ff6b81',
    'accent.primary': '#ff4d6a',
    'accent.hover': '#ff6b81',
    'accent.muted': '#8b5cf6',
    'accent.subtle': '#3a1a2a',
    'accent.selection': '#3a1a2a',
    'accent.success': '#4ade80',
    'accent.info': '#60a5fa',
    'border.default': '#555555',
    'border.subtle': '#333333',
    'border.accent': '#ff4d6a',
    'status.running': '#4ade80',
    'status.idle': '#60a5fa',
    'status.completed': '#9ca3af',
    'status.error': '#ff4d4d',
    'status.spawning': '#fde047',
    'status.stopped': '#808080',
    'status.warning': '#fde047',
    'status.modified': '#fb923c',
    'syntax.comment': '#808080',
    'syntax.keyword': '#d8a0ef',
    'syntax.string': '#7ee8b0',
    'syntax.number': '#ffe066',
    'syntax.type': '#82cfff',
    'syntax.function': '#ffffff',
    'terminal.background': '#000000',
    'terminal.foreground': '#ffffff',
    'terminal.cursor': '#ff4d6a',
    'terminal.cursorAccent': '#000000',
    'terminal.selection': '#555555',
    'terminal.black': '#000000',
    'terminal.red': '#ff4d4d',
    'terminal.green': '#7ee8b0',
    'terminal.yellow': '#ffe066',
    'terminal.blue': '#82cfff',
    'terminal.magenta': '#d8a0ef',
    'terminal.cyan': '#8ad8e0',
    'terminal.white': '#e0e0e0',
    'terminal.brightBlack': '#808080',
    'terminal.brightRed': '#ff6b81',
    'terminal.brightGreen': '#7ee8b0',
    'terminal.brightYellow': '#ffe066',
    'terminal.brightBlue': '#82cfff',
    'terminal.brightMagenta': '#d8a0ef',
    'terminal.brightCyan': '#8ad8e0',
    'terminal.brightWhite': '#ffffff',
    'diff.added': '#7ee8b0',
    'diff.modified': '#ffe066',
    'diff.deleted': '#ff4d4d',
    'canvas.edgeInactive': '#444444',
    'canvas.edgeActive': '#ff4d6a',
    'canvas.dots': '#222222',
    'terminalChrome.text': '#ffffff',
    'terminalChrome.textSecondary': '#e0e0e0',
    'terminalChrome.textTertiary': '#b0b0b0',
    'terminalChrome.textMuted': '#808080',
    'terminalChrome.textFaint': '#606060',
    'terminalChrome.border': '#555555',
    'terminalChrome.borderSubtle': '#333333',
  }
}

// Okabe-Ito colorblind-safe palette overrides for status/diff colors
// Reference: https://jfly.uni-koeln.de/color/
const OKABE_ITO_OVERRIDES = {
  'status.running': '#009E73',    // bluish green
  'status.idle': '#0072B2',       // blue
  'status.completed': '#999999',  // gray
  'status.error': '#D55E00',      // vermillion
  'status.spawning': '#F0E442',   // yellow
  'status.stopped': '#666666',    // dark gray
  'status.warning': '#E69F00',    // orange
  'status.modified': '#E69F00',   // orange
  'diff.added': '#009E73',        // bluish green
  'diff.modified': '#E69F00',     // orange
  'diff.deleted': '#D55E00',      // vermillion
  'terminal.red': '#D55E00',
  'terminal.green': '#009E73',
  'terminal.yellow': '#E69F00',
  'terminal.blue': '#0072B2',
  'terminal.magenta': '#CC79A7',  // reddish purple
  'terminal.cyan': '#56B4E9',     // sky blue
}

export const DARK_COLORBLIND_THEME: ThemeDefinition = {
  name: 'Orbiter Dark (Colorblind)',
  type: 'dark',
  author: 'Orbiter',
  version: '1.0.0',
  colors: { ...DARK_THEME.colors, ...OKABE_ITO_OVERRIDES },
}

export const LIGHT_COLORBLIND_THEME: ThemeDefinition = {
  name: 'Orbiter Light (Colorblind)',
  type: 'light',
  author: 'Orbiter',
  version: '1.0.0',
  colors: { ...LIGHT_THEME.colors, ...OKABE_ITO_OVERRIDES },
}

export const BUILT_IN_THEMES: ThemeDefinition[] = [
  DARK_THEME, LIGHT_THEME, HIGH_CONTRAST_THEME,
  DARK_COLORBLIND_THEME, LIGHT_COLORBLIND_THEME,
]

// ─── Theme Application ───

function getFallback(type: 'dark' | 'light'): ThemeDefinition {
  return type === 'light' ? LIGHT_THEME : DARK_THEME
}

export function applyTheme(theme: ThemeDefinition): void {
  const fallback = getFallback(theme.type)
  const root = document.documentElement

  for (const [token, cssVar] of Object.entries(TOKEN_TO_CSS)) {
    const value = theme.colors[token] ?? fallback.colors[token]
    if (value) root.style.setProperty(cssVar, value)
  }

  root.setAttribute('data-theme-type', theme.type)
}

export function resolveToken(theme: ThemeDefinition, token: string): string {
  return theme.colors[token] ?? getFallback(theme.type).colors[token] ?? ''
}

// ─── Monaco Theme Builder ───

let monacoThemeVersion = 0

export function buildMonacoTheme(theme: ThemeDefinition): { name: string; data: object } {
  const r = (token: string) => resolveToken(theme, token)
  const name = `orbiter-theme-${++monacoThemeVersion}`

  const data = {
    base: theme.type === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: stripHash(r('syntax.comment')) },
      { token: 'keyword', foreground: stripHash(r('syntax.keyword')) },
      { token: 'string', foreground: stripHash(r('syntax.string')) },
      { token: 'number', foreground: stripHash(r('syntax.number')) },
      { token: 'type', foreground: stripHash(r('syntax.type')) },
      { token: 'identifier', foreground: stripHash(r('syntax.function')) },
    ],
    colors: {
      'editor.background': r('surface.card'),
      'editor.foreground': r('syntax.function'),
      'editor.lineHighlightBackground': r('surface.card'),
      'editor.selectionBackground': r('accent.selection'),
      'editorCursor.foreground': r('accent.primary'),
      'editorLineNumber.foreground': r('syntax.comment'),
      'editorLineNumber.activeForeground': r('syntax.function'),
      'editorGutter.background': r('surface.background'),
      'editorWidget.background': r('surface.card'),
      'editorWidget.border': r('border.default'),
      'input.background': r('surface.elevated'),
      'input.border': r('border.default'),
      'input.foreground': r('text.primary'),
      'list.activeSelectionBackground': r('accent.selection'),
      'list.hoverBackground': r('border.subtle'),
    }
  }

  return { name, data }
}

// ─── xterm Theme Builder ───

export function buildXtermTheme(theme: ThemeDefinition): Record<string, string> {
  const r = (token: string) => resolveToken(theme, token)
  return {
    background: r('terminal.background'),
    foreground: r('terminal.foreground'),
    cursor: r('terminal.cursor'),
    cursorAccent: r('terminal.cursorAccent'),
    selectionBackground: r('terminal.selection'),
    selectionForeground: r('text.primary'),
    black: r('terminal.black'),
    red: r('terminal.red'),
    green: r('terminal.green'),
    yellow: r('terminal.yellow'),
    blue: r('terminal.blue'),
    magenta: r('terminal.magenta'),
    cyan: r('terminal.cyan'),
    white: r('terminal.white'),
    brightBlack: r('terminal.brightBlack'),
    brightRed: r('terminal.brightRed'),
    brightGreen: r('terminal.brightGreen'),
    brightYellow: r('terminal.brightYellow'),
    brightBlue: r('terminal.brightBlue'),
    brightMagenta: r('terminal.brightMagenta'),
    brightCyan: r('terminal.brightCyan'),
    brightWhite: r('terminal.brightWhite'),
  }
}

// ─── Helpers ───

function stripHash(color: string): string {
  return color.startsWith('#') ? color.slice(1) : color
}

export function getThemeByName(name: string): ThemeDefinition | undefined {
  return BUILT_IN_THEMES.find((t) => t.name === name)
}
