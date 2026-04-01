# Accessibility Plan — Claude Orbiter

## Current State

- Dark theme only, no theme switching
- Small font sizes throughout (10px–11px in sidebar, status indicators)
- Canvas-based UI (React Flow) is mouse-dependent
- Status indicators rely purely on color (green/red/blue/yellow dots)
- Most interactive elements have `outline-none` (no visible focus rings)
- No ARIA labels or live regions
- No keyboard shortcuts for common actions
- No settings/preferences panel exists yet

---

## Priority 1 — Quick Wins

### Zoom Level & Font Scaling
- Expose Electron's `webFrame.setZoomFactor()` with preset levels (75%, 100%, 125%, 150%)
- Add a global font scale setting (small / medium / large) that adjusts base sizes
- Persist preference across sessions
- Keyboard shortcut: `Ctrl/Cmd +`, `Ctrl/Cmd -`, `Ctrl/Cmd 0` (reset)

### Respect OS Preferences
- `prefers-reduced-motion`: disable animated dashed connection lines, card transitions, and streaming text animations
- `prefers-color-scheme`: auto-detect light/dark preference (once themes exist)
- `prefers-contrast`: auto-enable high contrast mode when OS requests it

---

## Priority 2 — Keyboard & Focus

### Focus Indicators
- Remove `outline-none` from interactive elements or replace with visible focus ring styles
- Use a consistent focus ring (e.g. `ring-2 ring-accent/50 ring-offset-1 ring-offset-surface-card`)
- Ensure all clickable elements are focusable (`tabIndex` where needed)

### Keyboard Shortcuts
| Action | Shortcut |
|--------|----------|
| New Claude | `Ctrl/Cmd + N` |
| Open Project | `Ctrl/Cmd + O` |
| Create Project | `Ctrl/Cmd + Shift + N` |
| Send message (in card) | `Enter` (already works) |
| Switch between cards | `Ctrl/Cmd + Tab` / `Ctrl/Cmd + Shift + Tab` |
| Focus sidebar | `Ctrl/Cmd + 1` |
| Focus canvas | `Ctrl/Cmd + 2` |
| Toggle focus mode | `Ctrl/Cmd + Shift + F` |
| Zoom in | `Ctrl/Cmd + =` |
| Zoom out | `Ctrl/Cmd + -` |
| Reset zoom | `Ctrl/Cmd + 0` |
| Open settings | `Ctrl/Cmd + ,` |

### Canvas Keyboard Navigation
- Arrow keys to move between cards when canvas is focused
- Enter to select/expand a card
- Escape to deselect / exit focus mode
- Tab to cycle through interactive elements within a selected card

---

## Priority 3 — Theming

### Light Theme
- Define a full light color palette (surface, text, borders, accent)
- Switch via settings panel or auto-detect from OS preference
- Tailwind approach: CSS custom properties on `:root` / `[data-theme="light"]`

### High Contrast Theme
- Stronger borders, bolder text, higher contrast ratios
- Minimum WCAG AA contrast (4.5:1 for normal text, 3:1 for large text)
- Auto-enable when `prefers-contrast: more` is detected

### Theme Architecture
- CSS custom properties for all colors (already partially in place with `bg-surface-card`, `bg-surface-elevated`, `text-accent`)
- `[data-theme]` attribute on root element
- Persisted in settings

---

## Priority 4 — Screen Reader Support

### ARIA Labels
- All buttons need descriptive `aria-label` attributes (especially icon-only buttons like close, dock, focus mode, chevron toggles)
- Card status: `aria-label="Claude card, status: running"` or similar
- Sidebar tree: proper `role="tree"`, `role="treeitem"`, `aria-expanded` attributes
- Dropdown menus: `role="menu"`, `role="menuitem"`

### Live Regions
- Claude streaming responses: `aria-live="polite"` on the message container
- Status changes (running/idle/error): `aria-live="assertive"` announcements
- Error messages: `role="alert"`
- Rate limit / retry messages: `aria-live="polite"`

### Canvas Accessibility
- React Flow canvas is opaque to screen readers
- The sidebar tree view serves as the accessible alternative for navigation
- Add `aria-hidden="true"` to the canvas for screen readers
- Ensure all canvas actions are also available via sidebar or keyboard shortcuts

---

## Priority 5 — Color & Visual

### Color Blind Support
- Status indicators: add shape or icon alongside color
  - Running: green dot + play icon or pulse animation
  - Idle: blue dot + pause icon
  - Error: red dot + exclamation icon
  - Completed: gray dot + checkmark icon
  - Stopped: gray dot + square icon
- Provide alternative color palettes (deuteranopia, protanopia, tritanopia)
- Ensure no information is conveyed by color alone

### Click Target Sizes
- Minimum 24x24px for all interactive elements (WCAG 2.5.8 target size)
- Current offenders: chevron toggles (~12x12), close/dock/focus buttons (~12x12), status dots
- Increase padding or hit area without changing visual size where needed

### Dyslexia-Friendly Font
- Optional OpenDyslexic or similar font
- Toggle in settings, applies globally
- Ensure layout doesn't break with wider character spacing

---

## Priority 6 — Settings Panel

### Requirements
- Accessible from sidebar or menu bar
- Keyboard shortcut: `Ctrl/Cmd + ,`
- Persisted to disk (e.g. `~/.orbiter/settings.json` or Electron `app.getPath('userData')`)
- Settings categories:
  - **Appearance**: theme (dark/light/high-contrast/auto), accent color, font size, zoom level
  - **Accessibility**: reduced motion, color blind mode, dyslexia font, focus indicators
  - **Editor**: font size, word wrap, minimap
  - **Terminal**: font size, cursor style, scrollback limit
  - **Keyboard**: shortcut customization (future)

### Persistence
- Read on app start, apply before first render
- IPC handler for save/load settings
- Expose via `window.api.getSettings()` / `window.api.saveSettings()`

---

## Implementation Notes

### What We Can Do Without a Settings Panel
These respect OS-level preferences and need no UI:
- `prefers-reduced-motion` — CSS media query + JS check
- `prefers-color-scheme` — once themes exist
- `prefers-contrast` — once high contrast theme exists
- Electron zoom shortcuts (`Ctrl +/-/0`)

### Dependencies Between Items
- Themes (Priority 3) should come before color blind palettes (Priority 5)
- Settings panel (Priority 6) should come before or alongside theme switching
- ARIA labels (Priority 4) can be added incrementally to any component at any time
- Keyboard shortcuts (Priority 2) can be added independently

### Testing
- Use Electron's built-in DevTools accessibility inspector
- Test with screen readers: NVDA (Windows), VoiceOver (macOS), Orca (Linux)
- Use axe-core or similar for automated WCAG compliance checks
- Manual keyboard-only navigation testing
