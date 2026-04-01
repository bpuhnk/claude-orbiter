# Settings Panel Plan — Claude Orbiter

## Goal

Build a centralized settings system with a modal UI, persistent storage, and IPC bridge so user preferences are saved across sessions and applied before first render.

---

## Settings Categories & Options

### Appearance
- **Theme**: Dark / Light / High Contrast / System (auto-detect via `prefers-color-scheme`)
- **Accent color**: _(deferred — not v1)_
- **Global font scale**: Continuous slider 50%–200% (reuses existing `globalFontScale` implementation)
- **UI density**: _(deferred — requires CSS variable migration for all spacing/padding, similar scope to theme migration)_

### Editor
- **Font size**: separate from UI font size (default: 13px)
- **Font family**: monospace options (JetBrains Mono, Fira Code, Source Code Pro, system default)
- **Word wrap**: on / off
- **Minimap**: on / off
- **Tab size**: 2 / 4

### Terminal
- **Font size**: separate from UI and editor (default: 13px)
- **Cursor style**: block / underline / bar
- **Scrollback limit**: 1000 / 5000 / 10000 / unlimited
- **Shell override**: system default or explicit path

### Claude Defaults
- **Default model**: which model new cards/projects start with
- **Default permission mode**: default / acceptEdits / bypassPermissions
- **Auto-prompt on project creation**: on / off (sends initial context prompt for non-empty templates)

### Accessibility
- **Reduced motion**: on / off / system (respects `prefers-reduced-motion`)
- **Color blind mode**: off / deuteranopia / protanopia / tritanopia
- **Status indicator style**: color only / color + icon / color + label
- **Focus indicators**: show always / show on keyboard nav only
- **Dyslexia-friendly font**: on / off (OpenDyslexic)

### Keyboard Shortcuts
- Read-only list for v1, customizable later
- Grouped by context: global, canvas, card, sidebar

---

## Settings Schema

```typescript
interface AppSettings {
  version: 1
  appearance: {
    theme: 'dark' | 'light' | 'high-contrast' | 'system'
    globalFontScale: number      // 0.5–2.0, default 1.0
    // accentColor: string       // deferred — not v1
    // uiDensity: string         // deferred — requires spacing CSS variable migration
  }
  editor: {
    fontSize: number
    fontFamily: string
    wordWrap: boolean
    minimap: boolean
    tabSize: number
  }
  terminal: {
    fontSize: number
    cursorStyle: 'block' | 'underline' | 'bar'
    scrollbackLimit: number
    shell: string | null          // null = system default
  }
  claude: {
    defaultModel: string
    defaultPermissionMode: PermissionMode
    autoPromptOnCreate: boolean
  }
  accessibility: {
    reducedMotion: 'on' | 'off' | 'system'
    colorBlindMode: 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia'
    statusIndicatorStyle: 'color' | 'color-icon' | 'color-label'
    focusIndicators: 'always' | 'keyboard-only'
    dyslexiaFont: boolean
  }
}
```

Include a `version` field for forward-compatible migrations when new options are added.

---

## Persistence

### Storage Location
Uses Electron's `app.getPath('userData')` for the standard OS config directory:
- **Linux**: `~/.config/claude-orbiter/settings.json`
- **macOS**: `~/Library/Application Support/claude-orbiter/settings.json`
- **Windows**: `%APPDATA%/claude-orbiter/settings.json`

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│ Main Process                                            │
│                                                         │
│  SettingsManager                                        │
│  ├── reads settings.json on startup                     │
│  ├── merges with defaults for missing keys              │
│  ├── writes on change (debounced)                       │
│  └── handles schema migration (version field)           │
│                                                         │
│  IPC Handlers                                           │
│  ├── settings:get    → returns full AppSettings         │
│  ├── settings:update → partial update, merges & saves   │
│  └── settings:reset  → restores defaults, saves         │
└─────────────────────────────────────────────────────────┘
         │                          ▲
         │ ipcRenderer.invoke       │ ipcRenderer.invoke
         ▼                          │
┌─────────────────────────────────────────────────────────┐
│ Preload                                                 │
│                                                         │
│  window.api.getSettings()          → Promise<Settings>  │
│  window.api.updateSettings(partial) → Promise<Settings> │
│  window.api.resetSettings()        → Promise<Settings>  │
└─────────────────────────────────────────────────────────┘
         │                          ▲
         ▼                          │
┌─────────────────────────────────────────────────────────┐
│ Renderer                                                │
│                                                         │
│  settingsStore (Zustand)                                │
│  ├── separate from orbiter-store                        │
│  ├── initialized from main process on startup           │
│  ├── components subscribe to individual settings        │
│  └── updateSetting(key, value) → calls api + updates    │
│                                                         │
│  SettingsDialog component                               │
│  └── reads/writes via settingsStore                     │
└─────────────────────────────────────────────────────────┘
```

### Startup Flow (no flash)
1. Main process reads `settings.json` before creating BrowserWindow
2. Settings are injected into the HTML via a `<script>` tag or passed through preload
3. Renderer applies theme CSS variables and font sizes before React mounts
4. No flash of wrong theme or default settings

---

## Access Points

### Where to Open Settings
1. **Sidebar footer**: gear icon — always visible
2. **Keyboard shortcut**: `Ctrl/Cmd + ,` (standard convention)
3. **Command palette**: `> Settings: Open` (once palette exists)
4. **Electron app menu**: under Edit (Linux/Windows) or app name menu (macOS) → Preferences

---

## UI Design

### Layout — Focus-Mode-Style Overlay

Settings uses the same visual pattern as Focus Mode: the sidebar swaps its content to show settings categories, and the canvas gets a full overlay for the settings content. This is similar to VS Code's settings view.

```
┌──────────────────────────────────────────────────────────────────┐
│ Sidebar (swapped)           │ Canvas Overlay                    │
│                             │                                   │
│ ┌─────────────────────────┐ │ ┌───────────────────────────────┐ │
│ │ ⚙ Settings         [X] │ │ │ Appearance                    │ │
│ │                         │ │ │                               │ │
│ │   ▸ Appearance  ←active │ │ │ Theme                         │ │
│ │     Editor              │ │ │ [Dark] [Light] [Hi-Contrast]  │ │
│ │     Terminal            │ │ │                               │ │
│ │     Claude              │ │ │ Font Scale                    │ │
│ │     Accessibility       │ │ │ [─────●──────] 100%           │ │
│ │     Shortcuts           │ │ │                               │ │
│ │                         │ │ │ UI Density                    │ │
│ │                         │ │ │ [Compact] [Default] [Comfy]   │ │
│ │                         │ │ │                               │ │
│ │                         │ │ │               [Reset Section] │ │
│ └─────────────────────────┘ │ └───────────────────────────────┘ │
│                             │                                   │
│ [Reset All to Defaults]     │                                   │
└──────────────────────────────────────────────────────────────────┘
```

### Stacking Behavior
- Settings can be opened **on top of** focus mode — closing settings returns to focus mode, not to the canvas
- State: `settingsModeActive: boolean` in the store (independent of `focusModeProjectId`)
- The sidebar renders `SettingsSidebar` when settings mode is active (overrides both normal sidebar and focus sidebar)
- The overlay renders `SettingsContent` — positioned on top of the canvas (or on top of the focus mode overlay)
- Z-index: settings overlay > focus mode overlay > canvas

### Control Types
- **Toggle buttons** (pill groups): for small option sets (theme, font size, density, cursor style, tab size)
- **Dropdowns/selects**: for longer lists (model, permission mode, font family, shell)
- **Toggles/switches**: for boolean options (word wrap, minimap, dyslexia font, auto-prompt)
- **Sliders or steppers**: for numeric values (font sizes, scrollback, global font scale)

### Behavior
- **Changes apply live** — no save/cancel buttons. The user sees the effect immediately.
- **Close** via X button in sidebar header, Escape key, or `Ctrl/Cmd + ,` toggle
- **Reset to Defaults** button per section + one at the bottom for all
- Settings content area is scrollable per category

---

## Data Ownership — Settings vs Session

Settings and session data serve different purposes and are stored separately:

| Data | Belongs In | Rationale |
|------|-----------|-----------|
| Active theme | Settings | User preference — survives across session loads |
| Global font scale | Settings | User preference |
| Per-card font scale | Session | Workspace-specific override |
| Default model | Settings | User preference |
| Default permission mode | Settings | User preference |
| Card positions, messages | Session | Workspace state |
| Dock state | Session | Workspace state |

On implementation: migrate `activeThemeName` and `globalFontScale` out of session data into the settings store. Per-card `fontScales` stays in session.

---

## Additional Settings (not in original plan)

| Category | Setting | Type | Default |
|----------|---------|------|---------|
| Appearance | Global font scale | slider 50%-200% | 100% |
| Appearance | Default card width | number | 380 |
| Claude | Dock all on startup | boolean | false |
| Accessibility | Reduced motion | on/off/system | system |
| Accessibility | Status indicator style | color / color+icon / color+label | color |

---

## Files to Create

| File | Purpose |
|------|---------|
| `src/main/settings-manager.ts` | Read/write/migrate settings.json, provide defaults |
| `src/renderer/stores/settings-store.ts` | Zustand store for settings in renderer |
| `src/renderer/components/Settings/SettingsSidebar.tsx` | Category list for settings mode sidebar |
| `src/renderer/components/Settings/SettingsContent.tsx` | Full-width settings overlay content |
| `src/renderer/components/Settings/sections/*.tsx` | Per-category section components (Appearance, Editor, Terminal, Claude, Accessibility, Shortcuts) |
| `src/shared/settings-types.ts` | `AppSettings` interface and defaults |

## Files to Modify

| File | Change |
|------|--------|
| `src/main/ipc-handlers.ts` | Add `settings:get`, `settings:update`, `settings:reset` handlers |
| `src/main/index.ts` | Load settings before window creation for backgroundColor/nativeTheme |
| `src/preload/index.ts` | Expose `getSettings`, `updateSettings`, `resetSettings` |
| `src/shared/types.ts` | Add settings methods to `OrbiterAPI` |
| `src/renderer/components/Layout/Sidebar.tsx` | Add gear icon, render SettingsSidebar when active |
| `src/renderer/stores/orbiter-store.ts` | Add `settingsModeActive`, `enterSettings`, `exitSettings`; migrate theme/fontScale to settings store |
| `src/renderer/components/Layout/Canvas.tsx` | (no change needed — settings overlay sits on top) |
| `src/renderer/App.tsx` | Render SettingsContent overlay when settingsModeActive |
| `src/renderer/components/OpenProjectDialog.tsx` | Pre-fill model/permissionMode from settings |
| `src/renderer/components/CreateProjectDialog.tsx` | Pre-fill model/permissionMode from settings |

---

## Implementation Order

### Prerequisites (already done)
- ✅ Theme system with CSS variables and 3 built-in themes
- ✅ Global font scale + per-card overrides
- ✅ nativeTheme integration
- ✅ Command palette

### v1a — Infrastructure + Appearance + Claude Defaults
1. **Settings types & defaults** — `settings-types.ts` with `AppSettings` interface and `DEFAULT_SETTINGS`
2. **Main process manager** — `settings-manager.ts` (read/write/merge/migrate JSON)
3. **IPC bridge** — handlers + preload + types
4. **Zustand settings store** — `settings-store.ts`, initialized from main process on startup
5. **Settings mode state** — add `settingsModeActive` to orbiter-store, `enterSettings`/`exitSettings` actions
6. **Settings sidebar** — `SettingsSidebar.tsx` with category list; Sidebar.tsx renders it when active
7. **Settings content overlay** — `SettingsContent.tsx` renders on top of canvas/focus mode
8. **Appearance section** — theme selector (pill buttons), global font scale slider
9. **Claude Defaults section** — default model dropdown, default permission mode
10. **Wire consumers** — theme engine + font scale read from settings store; OpenProjectDialog/CreateProjectDialog pre-fill from `claude.*`
11. **Migration** — remove `activeThemeName` and `globalFontScale` from session data; read from settings instead
12. **Gear icon + shortcut** — sidebar footer gear icon, `Ctrl/Cmd + ,` shortcut
13. **Command palette integration** — add `Settings: Open` command

### v1b — Editor, Terminal, Accessibility, Shortcuts (future)
14. **Editor section** — font size, font family, word wrap, minimap, tab size; wire into Monaco
15. **Terminal section** — font size, cursor style, scrollback, shell override; wire into xterm
16. **Accessibility section** — reduced motion, color blind mode, status indicator style, focus indicators, dyslexia font
17. **Shortcuts section** — read-only keyboard shortcut reference grouped by context

---

## Keyboard Shortcuts Reference (v1, read-only display)

### Global
| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + N` | New Claude |
| `Ctrl/Cmd + O` | Open Project |
| `Ctrl/Cmd + Shift + N` | Create Project |
| `Ctrl/Cmd + ,` | Open Settings |
| `Ctrl/Cmd + =` | Zoom in |
| `Ctrl/Cmd + -` | Zoom out |
| `Ctrl/Cmd + 0` | Reset zoom |

### Canvas
| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + Tab` | Next card |
| `Ctrl/Cmd + Shift + Tab` | Previous card |
| `Escape` | Deselect / exit focus mode |
| `Arrow keys` | Move between cards (when canvas focused) |
| `Enter` | Select / expand card |

### Sidebar
| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + 1` | Focus sidebar |
| `Ctrl/Cmd + 2` | Focus canvas |
| `Ctrl/Cmd + Shift + F` | Toggle focus mode |

### Card
| Shortcut | Action |
|----------|--------|
| `Enter` | Send message (in input) |
| `Shift + Enter` | New line in message input |

---

## Future Enhancements (out of scope for v1)

- Customizable keyboard shortcuts (rebinding)
- Settings sync across devices
- Settings import/export as JSON
- Per-project settings overrides (e.g. different model per project)
- Plugin settings sections (for future extension system)
