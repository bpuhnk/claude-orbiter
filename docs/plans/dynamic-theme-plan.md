# Dynamic Theme System — Claude Orbiter

## Goal

Implement a VS Code-style theme system where all UI colors are driven by a single JSON theme file. Ship 3 built-in themes (Dark, Light, High Contrast) and support user-created custom themes.

---

## Architecture Overview

```
theme JSON file
    │
    ├──► CSS custom properties on :root  ──► Tailwind classes (bg-surface-card, text-accent, etc.)
    │                                     ──► styles.css (markdown, scrollbars, diffs)
    ├──► Monaco editor theme object       ──► defineTheme('orbiter-dynamic', ...)
    ├──► xterm.js ITheme object           ──► terminal.options.theme = ...
    └──► Settings store (persisted)       ──► re-applied on startup
```

All color consumers read from a single source of truth: the active theme's token map.

---

## Token Schema

### Surface & Layout

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `surface.background` | App/canvas background | `#1a1a2e` |
| `surface.card` | Card & panel backgrounds | `#16213e` |
| `surface.elevated` | Inputs, dropdowns, elevated panels | `#0f3460` |
| `surface.terminal` | Terminal card background | `#1a1a2e` |
| `surface.overlay` | Modal/dialog backdrop | `rgba(0,0,0,0.6)` |
| `surface.spotlight` | Tutorial spotlight overlay | `rgba(0,0,0,0.65)` |

### Text

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `text.primary` | Primary text | `#ffffff` |
| `text.secondary` | Secondary text (~80%) | `rgba(255,255,255,0.8)` |
| `text.tertiary` | De-emphasized text (~60%) | `rgba(255,255,255,0.6)` |
| `text.muted` | Muted/hint text (~40%) | `rgba(255,255,255,0.4)` |
| `text.faint` | Very subtle text (~20%) | `rgba(255,255,255,0.2)` |
| `text.link` | Hyperlinks in markdown and UI | `#e94560` |

### Accent

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `accent.primary` | Primary accent color | `#e94560` |
| `accent.hover` | Accent on hover | `rgba(233,69,96,0.8)` |
| `accent.muted` | Muted accent / secondary | `#533483` |
| `accent.subtle` | Accent at low opacity (badges, highlights) | `rgba(233,69,96,0.2)` |
| `accent.selection` | Selection background in editors | `rgba(233,69,96,0.18)` |
| `accent.success` | Success/approved actions (allowed tools chips) | `#4ade80` |
| `accent.info` | Informational actions (browser, serve) | `#60a5fa` |

### Border

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `border.default` | Standard borders | `rgba(255,255,255,0.1)` |
| `border.subtle` | Subtle dividers | `rgba(255,255,255,0.05)` |
| `border.accent` | Accent-colored borders | `rgba(233,69,96,0.4)` |

### Status

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `status.running` | Running / active | `#4ade80` (green-400) |
| `status.idle` | Idle / waiting | `#60a5fa` (blue-400) |
| `status.completed` | Completed / done | `#9ca3af` (gray-400) |
| `status.error` | Error state | `#f87171` (red-400) |
| `status.spawning` | Spawning / loading | `#facc15` (yellow-400) |
| `status.stopped` | Stopped | `#6b7280` (gray-500) |
| `status.warning` | Warning messages | `#fde047` (yellow-300) |
| `status.modified` | Unsaved/modified indicator | `#fb923c` (orange-400) |

### Syntax / Code (shared by Monaco + markdown)

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `syntax.comment` | Comments | `#666680` |
| `syntax.keyword` | Keywords | `#c678dd` |
| `syntax.string` | Strings | `#4ecca3` |
| `syntax.number` | Numbers | `#f0c040` |
| `syntax.type` | Types / classes | `#4a9eff` |
| `syntax.function` | Function names | `#e0e0e0` |

### Terminal (16 ANSI colors)

| Token | Dark Default |
|-------|-------------|
| `terminal.background` | `#1a1a2e` |
| `terminal.foreground` | `rgba(255,255,255,0.8)` |
| `terminal.cursor` | `#e94560` |
| `terminal.cursorAccent` | `#1a1a2e` |
| `terminal.selection` | `rgba(233,69,96,0.3)` |
| `terminal.black` | `#1a1a2e` |
| `terminal.red` | `#e94560` |
| `terminal.green` | `#4ecca3` |
| `terminal.yellow` | `#f0c040` |
| `terminal.blue` | `#4a9eff` |
| `terminal.magenta` | `#c678dd` |
| `terminal.cyan` | `#56b6c2` |
| `terminal.white` | `#e0e0e0` |
| `terminal.brightBlack` | `#666680` |
| `terminal.brightRed` | `#ff6b81` |
| `terminal.brightGreen` | `#7ee8b0` |
| `terminal.brightYellow` | `#ffe066` |
| `terminal.brightBlue` | `#82cfff` |
| `terminal.brightMagenta` | `#d8a0ef` |
| `terminal.brightCyan` | `#8ad8e0` |
| `terminal.brightWhite` | `#ffffff` |

### Git Diff

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `diff.added` | Added line gutter | `#4ecca3` |
| `diff.modified` | Modified line gutter | `#f0c040` |
| `diff.deleted` | Deleted line gutter | `#e94560` |

### Canvas

| Token | Description | Dark Default |
|-------|-------------|-------------|
| `canvas.edgeInactive` | Connection line (inactive) | `rgba(255,255,255,0.12)` |
| `canvas.edgeActive` | Connection line (active) | `#e94560` |
| `canvas.dots` | Background dot grid | `rgba(255,255,255,0.06)` |

---

## Theme File Format

```jsonc
// themes/orbiter-dark.json
{
  "name": "Orbiter Dark",
  "type": "dark",       // "dark" | "light" — controls OS integration & fallback behaviors
  "author": "Orbiter",
  "version": "1.0.0",
  "colors": {
    "surface.background": "#1a1a2e",
    "surface.card": "#16213e",
    "surface.elevated": "#0f3460",
    "surface.overlay": "rgba(0,0,0,0.6)",
    "text.primary": "#ffffff",
    "text.secondary": "rgba(255,255,255,0.8)",
    // ... all tokens listed above
    "accent.primary": "#e94560",
    "terminal.background": "#1a1a2e",
    "terminal.red": "#e94560",
    // etc.
  }
}
```

Themes can be partial — any missing token falls back to the matching built-in theme (dark or light based on `type`).

---

## Built-in Themes

### Orbiter Dark (current, default)
- All values as shown in the token tables above
- No changes to current appearance

### Orbiter Light

| Token | Value | Notes |
|-------|-------|-------|
| **Surface** | | |
| `surface.background` | `#f5f5f7` | Warm light gray |
| `surface.card` | `#ffffff` | Pure white cards |
| `surface.elevated` | `#e8e8ed` | Slightly darker for inputs/dropdowns |
| `surface.terminal` | `#1e1e2e` | Terminals stay dark (standard convention) |
| `surface.overlay` | `rgba(0,0,0,0.4)` | Lighter overlay |
| `surface.spotlight` | `rgba(0,0,0,0.5)` | |
| **Text** | | |
| `text.primary` | `#1a1a2e` | Near-black |
| `text.secondary` | `rgba(26,26,46,0.8)` | |
| `text.tertiary` | `rgba(26,26,46,0.6)` | |
| `text.muted` | `rgba(26,26,46,0.45)` | Slightly higher than dark's 0.4 for readability |
| `text.faint` | `rgba(26,26,46,0.2)` | |
| `text.link` | `#c93550` | Darker red for light bg contrast |
| **Accent** | | |
| `accent.primary` | `#d63a52` | Slightly deeper red for light bg |
| `accent.hover` | `rgba(214,58,82,0.85)` | |
| `accent.muted` | `#7c5aa0` | Lighter purple |
| `accent.subtle` | `rgba(214,58,82,0.12)` | |
| `accent.selection` | `rgba(214,58,82,0.15)` | |
| `accent.success` | `#16a34a` | Darker green for contrast |
| `accent.info` | `#2563eb` | Darker blue for contrast |
| **Border** | | |
| `border.default` | `rgba(0,0,0,0.12)` | |
| `border.subtle` | `rgba(0,0,0,0.06)` | |
| `border.accent` | `rgba(214,58,82,0.35)` | |
| **Status** | | |
| `status.running` | `#16a34a` | green-600 |
| `status.idle` | `#2563eb` | blue-600 |
| `status.completed` | `#6b7280` | gray-500 |
| `status.error` | `#dc2626` | red-600 |
| `status.spawning` | `#ca8a04` | yellow-600 |
| `status.stopped` | `#9ca3af` | gray-400 |
| `status.warning` | `#d97706` | amber-600 |
| `status.modified` | `#ea580c` | orange-600 |
| **Syntax** | | |
| `syntax.comment` | `#6b7280` | gray-500 |
| `syntax.keyword` | `#7c3aed` | violet |
| `syntax.string` | `#059669` | emerald-600 |
| `syntax.number` | `#b45309` | amber-700 |
| `syntax.type` | `#2563eb` | blue-600 |
| `syntax.function` | `#1a1a2e` | near-black |
| **Terminal** | | Keep dark — light terminals are unusual |
| `terminal.background` | `#1e1e2e` | |
| `terminal.foreground` | `rgba(255,255,255,0.85)` | |
| `terminal.cursor` | `#d63a52` | |
| `terminal.cursorAccent` | `#1e1e2e` | |
| `terminal.selection` | `rgba(214,58,82,0.3)` | |
| `terminal.black` | `#1e1e2e` | |
| `terminal.red` | `#e94560` | |
| `terminal.green` | `#4ecca3` | |
| `terminal.yellow` | `#f0c040` | |
| `terminal.blue` | `#4a9eff` | |
| `terminal.magenta` | `#c678dd` | |
| `terminal.cyan` | `#56b6c2` | |
| `terminal.white` | `#e0e0e0` | |
| `terminal.bright*` | (same as Dark theme) | |
| **Diff** | | |
| `diff.added` | `#059669` | |
| `diff.modified` | `#b45309` | |
| `diff.deleted` | `#dc2626` | |
| **Canvas** | | |
| `canvas.edgeInactive` | `rgba(0,0,0,0.1)` | |
| `canvas.edgeActive` | `#d63a52` | |
| `canvas.dots` | `rgba(0,0,0,0.08)` | |

**Design rationale:**
- Status/syntax colors use 600-weight variants (darker) for contrast on white backgrounds
- Terminal stays dark — this is the convention in VS Code, iTerm, and most IDEs. The `surface.terminal` token allows theme authors to override this choice.
- Accent is slightly deepened from `#e94560` → `#d63a52` to maintain 4.5:1 contrast on white

### Orbiter High Contrast

| Token | Value | Notes |
|-------|-------|-------|
| **Surface** | | All solid, no transparency |
| `surface.background` | `#000000` | Pure black |
| `surface.card` | `#0a0a0a` | Near-black |
| `surface.elevated` | `#1a1a1a` | Dark gray |
| `surface.terminal` | `#000000` | Pure black |
| `surface.overlay` | `rgba(0,0,0,0.85)` | |
| `surface.spotlight` | `rgba(0,0,0,0.8)` | |
| **Text** | | All solid |
| `text.primary` | `#ffffff` | Pure white |
| `text.secondary` | `#e0e0e0` | Solid, no opacity |
| `text.tertiary` | `#b0b0b0` | |
| `text.muted` | `#808080` | |
| `text.faint` | `#606060` | |
| `text.link` | `#ff6b81` | Bright red for visibility |
| **Accent** | | |
| `accent.primary` | `#ff4d6a` | Brighter for contrast |
| `accent.hover` | `#ff6b81` | |
| `accent.muted` | `#8b5cf6` | Bright purple |
| `accent.subtle` | `#3a1a2a` | Solid dark, no transparency |
| `accent.selection` | `#3a1a2a` | |
| `accent.success` | `#4ade80` | |
| `accent.info` | `#60a5fa` | |
| **Border** | | Thicker effective appearance via higher contrast |
| `border.default` | `#555555` | Solid mid-gray |
| `border.subtle` | `#333333` | Solid dark-gray |
| `border.accent` | `#ff4d6a` | Full accent, no opacity |
| **Status** | | All max-brightness |
| `status.running` | `#4ade80` | |
| `status.idle` | `#60a5fa` | |
| `status.completed` | `#9ca3af` | |
| `status.error` | `#ff4d4d` | Bright red |
| `status.spawning` | `#fde047` | |
| `status.stopped` | `#808080` | |
| `status.warning` | `#fde047` | |
| `status.modified` | `#fb923c` | |
| **Syntax** | | High-saturation for readability |
| `syntax.comment` | `#808080` | |
| `syntax.keyword` | `#d8a0ef` | Bright magenta |
| `syntax.string` | `#7ee8b0` | Bright green |
| `syntax.number` | `#ffe066` | Bright yellow |
| `syntax.type` | `#82cfff` | Bright blue |
| `syntax.function` | `#ffffff` | Pure white |
| **Terminal** | | |
| `terminal.background` | `#000000` | |
| `terminal.foreground` | `#ffffff` | |
| `terminal.cursor` | `#ff4d6a` | |
| `terminal.cursorAccent` | `#000000` | |
| `terminal.selection` | `#555555` | Solid, no transparency |
| (ANSI colors same as Dark but with bright variants preferred) | | |
| **Diff** | | |
| `diff.added` | `#7ee8b0` | |
| `diff.modified` | `#ffe066` | |
| `diff.deleted` | `#ff4d4d` | |
| **Canvas** | | |
| `canvas.edgeInactive` | `#444444` | Solid |
| `canvas.edgeActive` | `#ff4d6a` | |
| `canvas.dots` | `#222222` | Solid |

**Design rationale:**
- Zero transparency — all colors are solid for maximum readability
- Borders at `#555555` are clearly visible against `#000000` background (WCAG AAA)
- All text meets 7:1 minimum contrast ratio against its expected background
- Status and syntax colors use bright/saturated variants to stand out on pure black

---

## Implementation Plan

### Step 1: CSS Custom Properties Foundation

**Files to modify:**
- `tailwind.config.js` — change hardcoded hex values to `var(--token)` references
- `src/renderer/styles.css` — replace all hardcoded colors with `var(--token)` references

**New file:**
- `src/renderer/lib/theme-engine.ts` — reads theme JSON, sets CSS custom properties on `:root`

```typescript
// theme-engine.ts
export interface ThemeDefinition {
  name: string
  type: 'dark' | 'light'
  author?: string
  version?: string
  colors: Record<string, string>
}

const TOKEN_TO_CSS_VAR: Record<string, string> = {
  'surface.background': '--surface-background',
  'surface.card': '--surface-card',
  'surface.elevated': '--surface-elevated',
  'accent.primary': '--accent-primary',
  'text.primary': '--text-primary',
  // ... complete mapping
}

export function applyTheme(theme: ThemeDefinition, fallback: ThemeDefinition): void {
  const root = document.documentElement
  for (const [token, cssVar] of Object.entries(TOKEN_TO_CSS_VAR)) {
    const value = theme.colors[token] ?? fallback.colors[token]
    if (value) root.style.setProperty(cssVar, value)
  }
  root.setAttribute('data-theme-type', theme.type)
}

export function buildMonacoTheme(theme: ThemeDefinition): monaco.editor.IStandaloneThemeData { ... }
export function buildXtermTheme(theme: ThemeDefinition): ITheme { ... }
```

**Tailwind config change:**
```js
// tailwind.config.js
module.exports = {
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: 'var(--surface-background)',
          card: 'var(--surface-card)',
          elevated: 'var(--surface-elevated)',
        },
        accent: {
          DEFAULT: 'var(--accent-primary)',
          muted: 'var(--accent-muted)',
        },
      },
    },
  },
}
```

### Step 2: Migrate Hardcoded Colors

Replace all inline hardcoded colors across components:

| Location | Current | Replace With |
|----------|---------|-------------|
| `TerminalCard.tsx` line 66 | `#1a1a2e` | Tailwind `bg-surface` or `var(--surface-background)` |
| `BrowserCard.tsx` line 92 | `#1a1a2e` | `var(--surface-background)` |
| `FocusModeOverlay.tsx` line 246 | `#1a1a2e` | `var(--surface-background)` |
| `Canvas.tsx` line 268 | `#ffffff20` | `var(--canvas-edge-inactive)` |
| `Canvas.tsx` line 269 | `#e94560` | `var(--canvas-edge-active)` |
| `TutorialOverlay.tsx` line 244 | `rgba(0,0,0,0.65)` | `var(--surface-spotlight)` |
| `styles.css` all markdown colors | Various hardcoded | `var(--text-*)`, `var(--accent-*)` etc. |
| `monaco-setup.ts` theme object | Hardcoded hex | Build from `buildMonacoTheme()` |
| `useTerminal.ts` theme object | Hardcoded hex | Build from `buildXtermTheme()` |

Also replace Tailwind status color classes:
- `bg-green-400` → `bg-status-running`
- `bg-red-400` → `bg-status-error`
- `bg-blue-400` → `bg-status-idle`
- `bg-yellow-400` → `bg-status-spawning`
- `bg-gray-400` → `bg-status-completed`
- `bg-gray-500` → `bg-status-stopped`

And Tailwind opacity-based white/black classes — these are the trickiest since `text-white/40` can't directly use a CSS variable.

**Decision: Hybrid approach (named tiers + `color-mix()` for one-offs)**

**Named tiers** — 5 semantic text tokens mapped to Tailwind classes:
| Token | Dark Value | Light Value | Tailwind Class | Replaces |
|-------|-----------|-------------|----------------|----------|
| `text.primary` | `#ffffff` | `#1a1a2e` | `text-theme-primary` | `text-white`, `text-white/90` |
| `text.secondary` | `rgba(255,255,255,0.8)` | `rgba(0,0,0,0.8)` | `text-theme-secondary` | `text-white/80` |
| `text.tertiary` | `rgba(255,255,255,0.6)` | `rgba(0,0,0,0.6)` | `text-theme-tertiary` | `text-white/60` |
| `text.muted` | `rgba(255,255,255,0.4)` | `rgba(0,0,0,0.45)` | `text-theme-muted` | `text-white/40`, `text-white/30` |
| `text.faint` | `rgba(255,255,255,0.2)` | `rgba(0,0,0,0.2)` | `text-theme-faint` | `text-white/20`, `text-white/10` |

Same pattern for `bg-theme-*` and `border-theme-*` variants.

**One-off opacities** — use `color-mix()` in inline styles:
```tsx
style={{ color: 'color-mix(in srgb, var(--text-primary) 15%, transparent)' }}
```
These are rare (~5-10 instances) and reference `var(--text-primary)` so they automatically invert for light themes.

**Why this works:**
- Named tiers cover ~90% of usage with clean Tailwind classes
- `color-mix()` handles edge cases without schema bloat
- Both derive from `text.primary`, so dark↔light inversion is automatic
- Fully extensible — adding tiers or base colors requires no architectural changes
- Theme authors control the 5 tier values; one-offs inherit from `text.primary` via opacity (intuitive)

### Step 3: Theme Loader & Persistence

**Main process:**
- `src/main/theme-manager.ts` — reads built-in themes from `resources/themes/`, user themes from `~/.config/claude-orbiter/themes/`
- IPC handlers: `theme:list`, `theme:get`, `theme:set-active`, `theme:import`

**Preload:**
- `window.api.listThemes()` → returns `{ name, type, author, isBuiltIn }[]`
- `window.api.getTheme(name)` → returns full `ThemeDefinition`
- `window.api.setActiveTheme(name)` → persists choice and returns theme
- `window.api.importTheme(jsonString)` → validates, saves to user themes dir

**Settings integration:**
- Active theme name stored in `settings.json` under `appearance.theme`
- On startup: main process reads setting → loads theme → sends to renderer before first paint
- To avoid flash-of-wrong-theme: inject theme CSS variables into the HTML template or preload script

### Step 4: Create Built-in Theme Files

- `resources/themes/orbiter-dark.json` — current color values (default)
- `resources/themes/orbiter-light.json` — light theme
- `resources/themes/orbiter-high-contrast.json` — WCAG AAA compliant

### Step 5: Monaco, xterm & Highlight.js Integration

**Monaco:**
- Replace static `defineTheme('orbiter-dark', ...)` in `monaco-setup.ts`
- Export `applyMonacoTheme(theme)` that calls `monaco.editor.defineTheme()` + `setTheme()`
- Called on theme change — all open editors update live
- **Live-update gotcha:** Monaco ignores `setTheme('X')` if theme `X` is already active. Workaround: use a version counter in the theme name (`orbiter-theme-${version++}`). Each call to `applyMonacoTheme` increments the counter, defines the theme under the new name, and calls `setTheme()` with it. This forces Monaco to re-render with updated colors.

**xterm.js:**
- Replace static theme object in `useTerminal.ts`
- Read terminal colors from active theme via the settings store or theme engine
- On theme change, update `terminal.options.theme` for all open terminals
- **Important:** After updating `terminal.options.theme`, call `terminal.refresh(0, terminal.rows)` to force xterm to repaint all cells. Without this, existing terminal content retains old theme colors until scrolled.

**Highlight.js (code blocks in markdown):**
- `CardBody.tsx` imports `highlight.js/styles/github-dark-dimmed.css` — a static external stylesheet whose colors are NOT controlled by CSS variables
- Replace the external CSS import with a custom highlight.js stylesheet (`src/renderer/styles/hljs-theme.css`) that uses `var(--syntax-*)` tokens for all syntax colors
- This ensures markdown code blocks in Claude card conversations follow the active theme
- Map: `hljs-comment` → `var(--syntax-comment)`, `hljs-keyword` → `var(--syntax-keyword)`, `hljs-string` → `var(--syntax-string)`, etc.

### Step 6: Electron Native Integration

**BrowserWindow background color:**
- `src/main/index.ts` hardcodes `backgroundColor: '#1a1a2e'` on the BrowserWindow
- On startup, read the active theme's `surface.background` color before creating the window
- Pass it as `backgroundColor` to prevent a flash of the wrong color before the renderer paints

**`nativeTheme` integration:**
- Set `nativeTheme.themeSource` to `'dark'` or `'light'` based on the active theme's `type` field
- This affects: native file picker dialogs, title bar appearance on some platforms, `prefers-color-scheme` CSS media query
- Update on theme change: `nativeTheme.themeSource = theme.type`

### Step 7: Settings Panel Integration

> **Note:** A Settings panel does not exist yet and will be implemented as a separate feature. The theme system should be designed to work without a UI initially (themes switchable via store action or command), and expose the API that the future Settings panel will consume.

When the Settings panel is built, add theme selector to the Appearance section:
- Grid of theme cards showing preview swatches
- "Import Theme" button to load a JSON file
- Auto-detect option that follows `prefers-color-scheme`

---

## Custom Theme Support

### User Theme Directory
- Linux: `~/.config/claude-orbiter/themes/`
- macOS: `~/Library/Application Support/claude-orbiter/themes/`
- Windows: `%APPDATA%/claude-orbiter/themes/`

### Validation
When importing a custom theme:
1. Must be valid JSON with `name`, `type`, and `colors` fields
2. `type` must be `"dark"` or `"light"`
3. Unknown tokens are ignored (forward compatible)
4. Missing tokens fall back to the built-in theme matching `type`
5. Color values validated as hex (`#rrggbb`), rgba, or named CSS colors

### Sharing
Themes are single JSON files — users can share them by copying the file. Future: community theme gallery (out of scope for v1).

---

## Migration Strategy

To avoid a big-bang refactor, migrate incrementally:

1. **Phase 1**: Add CSS custom properties alongside existing hardcoded values. Theme engine sets the properties, but components still use old classes. No visual change.
2. **Phase 2**: Migrate Tailwind config to use CSS variables. This switches all `bg-surface-card`, `text-accent`, etc. to be theme-driven. Components using these classes get theming for free.
3. **Phase 3**: Migrate components — per-file, migrate hardcoded hex values, `text-white/XX` opacity classes, AND status color classes to theme tokens. Do all in the same pass since you're touching every file. This is the largest phase. See ordered checklist below.
4. **Phase 4**: Migrate `styles.css` markdown colors and highlight.js theme to variables.
5. **Phase 5**: Migrate Monaco and xterm theme objects to dynamic builders.
6. **Phase 6**: Electron native integration — `BrowserWindow.backgroundColor`, `nativeTheme.themeSource`.

### Phase 3 Migration Checklist (ordered)

Foundation files first (set patterns), then components by complexity:

| Order | File | Hardcoded Hex | Opacity Classes | Status Colors | Notes |
|-------|------|:---:|:---:|:---:|-------|
| 1 | `src/renderer/components/Card/CardHeader.tsx` | — | ~8 | 6 | Status dot colors, sets pattern for all cards |
| 2 | `src/renderer/components/Card/CardBody.tsx` | — | ~15 | 2 | Markdown text, tool use display |
| 3 | `src/renderer/components/Card/CardInput.tsx` | — | ~20 | — | Permission toolbar, tools chips (emerald→`accent.success`) |
| 4 | `src/renderer/components/Card/ClaudeCard.tsx` | — | ~4 | — | Small file, mostly delegates to Header/Body/Input |
| 5 | `src/renderer/components/Card/FontScaleControl.tsx` | — | ~6 | — | Small, self-contained |
| 6 | `src/renderer/components/Card/TerminalCard.tsx` | `#1a1a2e` | ~10 | 2 | Terminal bg → `surface.terminal` |
| 7 | `src/renderer/components/Card/EditorCard.tsx` | `#ffffff08` | ~12 | 3 | Orange dirty indicator → `status.modified` |
| 8 | `src/renderer/components/Card/BrowserCard.tsx` | `#1a1a2e` | ~10 | — | Loading overlay, blue accents → `accent.info` |
| 9 | `src/renderer/components/Card/QuickCommandsCard.tsx` | — | ~15 | — | Command list, terminal picker |
| 10 | `src/renderer/components/Card/ProjectCard.tsx` | — | ~20 | — | Largest card, docked view, header buttons |
| 11 | `src/renderer/components/Card/CardHandles.tsx` | — | ~2 | — | Tiny file |
| 12 | `src/renderer/components/Card/ResizeGrip.tsx` | — | ~2 | — | Tiny file |
| 13 | `src/renderer/components/FileTree/index.tsx` | — | ~10 | 1 | Context menu, blue "Open with Server" → `accent.info` |
| 14 | `src/renderer/components/Layout/Canvas.tsx` | `#ffffff20`, `#e94560`, `#ffffff10` | — | 2 | Edge colors, dot grid → canvas tokens |
| 15 | `src/renderer/components/Layout/Sidebar.tsx` | — | ~15 | 6 | Status dots, dock controls |
| 16 | `src/renderer/components/Layout/FocusModeOverlay.tsx` | `#1a1a2e` | ~8 | — | Terminal bg, divider |
| 17 | `src/renderer/components/Layout/FocusModeSidebar.tsx` | — | ~8 | 3 | File tree, status indicators |
| 18 | `src/renderer/components/OpenProjectDialog.tsx` | — | ~8 | — | Modal dialog |
| 19 | `src/renderer/components/CreateProjectDialog.tsx` | — | ~12 | 2 | Form inputs, validation |
| 20 | `src/renderer/components/Tutorial/TutorialOverlay.tsx` | `rgba(0,0,0,0.65)` | ~6 | — | Spotlight → `surface.spotlight` |

**Estimated total:** ~5 hardcoded hex locations, ~100 opacity class instances, ~25 status color instances across 20 files.

Each phase is independently shippable. After phase 2, the Dark theme works identically to today. Light and High Contrast themes become possible after phase 5.

> All open decisions have been resolved. See the opacity strategy in Step 2 and the complete token schema above.

---

## Flash-of-Wrong-Theme Prevention

On app start, the renderer must have the correct theme applied before the first paint:

1. Main process reads `settings.json` → gets active theme name
2. Main process loads theme JSON
3. Before creating the BrowserWindow, inject a `<style>` block into the HTML with all CSS custom properties
4. Alternative: preload script applies theme synchronously before React renders

This ensures no flash of dark-then-light (or vice versa) on startup.

---

## Testing Checklist

- [ ] Dark theme looks identical to current app (no visual regression)
- [ ] Light theme has correct contrast on all elements
- [ ] High contrast theme meets WCAG AAA (7:1 ratio) — verify with contrast checker
- [ ] Monaco editor respects active theme
- [ ] xterm.js terminals respect active theme
- [ ] Terminal repaint after live theme switch — no stale colors on existing content
- [ ] Highlight.js code blocks in markdown follow theme colors
- [ ] Theme switching is live (no reload required)
- [ ] Partial custom themes fall back correctly for missing tokens
- [ ] Invalid theme JSON is rejected with clear error
- [ ] No flash of wrong theme on startup
- [ ] `BrowserWindow.backgroundColor` matches theme on startup
- [ ] Native file picker dialog matches theme type (dark/light)
- [ ] `prefers-color-scheme` CSS media query reflects active theme
- [ ] Canvas edges, dots, and overlays follow theme
- [ ] Markdown rendered content follows theme
- [ ] Status indicator colors follow theme
- [ ] Scrollbar colors follow theme
- [ ] Opacity-based text colors are readable on both dark and light surfaces
- [ ] All dialogs (CreateProject, OpenProject) follow theme

