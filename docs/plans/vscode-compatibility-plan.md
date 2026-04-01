# VS Code Compatibility Layer — Claude Orbiter

## Goal

Import lightweight, data-only VS Code extensions to give Orbiter users access to the thousands of existing themes, language grammars, and icon packs from the VS Code ecosystem. No code execution — just JSON/data translation layers.

---

## Scope

### In Scope (data-only extensions)
| Extension Type | VS Code Contribution Point | What It Provides |
|---|---|---|
| **Color Themes** | `contributes.themes` | Editor + UI colors as JSON |
| **Language Grammars** | `contributes.grammars` | TextMate `.tmLanguage.json` files for syntax highlighting |
| **Icon Themes** | `contributes.iconThemes` | File/folder icon mappings + SVG/PNG icon assets |

### Out of Scope
- Extensions that run JavaScript/TypeScript code (language servers, formatters, linters, debuggers)
- Keybinding extensions
- Snippet packs (could be added later)
- Extension marketplace browsing (v1 is manual import)

---

## 1. VS Code Theme Importer

### How VS Code Themes Work

A VS Code theme extension contains:
```
my-theme/
  package.json          # manifest with contributes.themes
  themes/
    dark.json           # color theme definition
```

The theme JSON has two sections:
```jsonc
{
  "name": "My Theme",
  "type": "dark",
  "colors": {
    // UI colors — ~600+ possible tokens
    "editor.background": "#1e1e1e",
    "editor.foreground": "#d4d4d4",
    "sideBar.background": "#252526",
    "sideBar.foreground": "#cccccc",
    "activityBar.background": "#333333",
    "statusBar.background": "#007acc",
    "tab.activeBackground": "#1e1e1e",
    "input.background": "#3c3c3c",
    "button.background": "#0e639c",
    // ... hundreds more
  },
  "tokenColors": [
    // TextMate syntax token colors
    {
      "scope": ["comment", "punctuation.definition.comment"],
      "settings": { "foreground": "#6A9955", "fontStyle": "italic" }
    },
    {
      "scope": ["keyword", "storage.type"],
      "settings": { "foreground": "#569CD6" }
    },
    // ... many more
  ]
}
```

### Translation Layer: VS Code → Orbiter Tokens

Map VS Code's `colors` keys to Orbiter's token schema:

```typescript
// src/renderer/lib/vscode-theme-adapter.ts

const VSCODE_TO_ORBITER: Record<string, string> = {
  // Surface
  'editor.background':          'surface.background',
  'sideBar.background':         'surface.card',
  'input.background':           'surface.elevated',
  'panel.background':           'surface.card',
  'editorWidget.background':    'surface.elevated',

  // Text
  'editor.foreground':          'text.primary',
  'sideBar.foreground':         'text.secondary',
  'input.foreground':           'text.primary',
  'descriptionForeground':      'text.muted',
  'disabledForeground':         'text.faint',
  'textLink.foreground':        'text.link',

  // Accent — derive from prominent UI elements
  'button.background':          'accent.primary',
  'focusBorder':                'border.accent',
  'textLink.foreground':        'accent.primary',  // fallback

  // Border
  'panel.border':               'border.default',
  'sideBar.border':             'border.default',
  'input.border':               'border.default',
  'editorWidget.border':        'border.subtle',

  // Status — map from VS Code's git/debug status colors
  'gitDecoration.addedResourceForeground':    'status.running',
  'gitDecoration.deletedResourceForeground':  'status.error',
  'gitDecoration.modifiedResourceForeground': 'status.modified',

  // Terminal
  'terminal.background':        'terminal.background',
  'terminal.foreground':        'terminal.foreground',
  'terminalCursor.foreground':  'terminal.cursor',
  'terminal.ansiBlack':         'terminal.black',
  'terminal.ansiRed':           'terminal.red',
  'terminal.ansiGreen':         'terminal.green',
  'terminal.ansiYellow':        'terminal.yellow',
  'terminal.ansiBlue':          'terminal.blue',
  'terminal.ansiMagenta':       'terminal.magenta',
  'terminal.ansiCyan':          'terminal.cyan',
  'terminal.ansiWhite':         'terminal.white',
  'terminal.ansiBrightBlack':   'terminal.brightBlack',
  'terminal.ansiBrightRed':     'terminal.brightRed',
  'terminal.ansiBrightGreen':   'terminal.brightGreen',
  'terminal.ansiBrightYellow':  'terminal.brightYellow',
  'terminal.ansiBrightBlue':    'terminal.brightBlue',
  'terminal.ansiBrightMagenta': 'terminal.brightMagenta',
  'terminal.ansiBrightCyan':    'terminal.brightCyan',
  'terminal.ansiBrightWhite':   'terminal.brightWhite',

  // Diff
  'diffEditor.insertedTextBackground': 'diff.added',
  'diffEditor.removedTextBackground':  'diff.deleted',

  // Canvas — no direct VS Code equivalent, derive from editor colors
  // (handled by fallback logic)

  // Editor-specific (passed directly to Monaco)
  'editor.selectionBackground':      'accent.selection',
  'editor.lineHighlightBackground':  null,  // pass directly to Monaco
  'editorCursor.foreground':         null,  // pass directly to Monaco
  'editorLineNumber.foreground':     null,  // pass directly to Monaco
}
```

### tokenColors → Orbiter Syntax Tokens

Map VS Code's TextMate scopes to Orbiter's simpler syntax tokens:

```typescript
const SCOPE_TO_SYNTAX: Record<string, string> = {
  'comment':          'syntax.comment',
  'keyword':          'syntax.keyword',
  'storage.type':     'syntax.keyword',
  'string':           'syntax.string',
  'constant.numeric': 'syntax.number',
  'entity.name.type': 'syntax.type',
  'entity.name.function': 'syntax.function',
}

function extractSyntaxTokens(tokenColors: VsCodeTokenColor[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const rule of tokenColors) {
    const scopes = Array.isArray(rule.scope) ? rule.scope : [rule.scope]
    for (const scope of scopes) {
      const orbiterToken = SCOPE_TO_SYNTAX[scope]
      if (orbiterToken && rule.settings.foreground && !result[orbiterToken]) {
        result[orbiterToken] = rule.settings.foreground
      }
    }
  }
  return result
}
```

### Monaco Pass-Through

VS Code themes map almost 1:1 to Monaco themes since Monaco is extracted from VS Code. The full `colors` object and `tokenColors` array can be passed directly to `monaco.editor.defineTheme()`:

```typescript
function buildMonacoThemeFromVsCode(vscodeTheme: VsCodeTheme): monaco.editor.IStandaloneThemeData {
  return {
    base: vscodeTheme.type === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    colors: vscodeTheme.colors,      // pass through directly
    rules: vscodeTheme.tokenColors.map(tc => ({
      token: Array.isArray(tc.scope) ? tc.scope[0] : tc.scope,
      foreground: tc.settings.foreground?.replace('#', ''),
      fontStyle: tc.settings.fontStyle,
    })),
  }
}
```

This gives full-fidelity syntax highlighting that matches the VS Code theme exactly.

### Import Flow

1. User clicks "Import VS Code Theme" in settings
2. Native file picker opens → user selects a `.vsix` file or a theme JSON directly
3. If `.vsix`: extract the zip, read `package.json` to find theme paths, extract theme JSON(s)
4. Run translation layer → produce Orbiter theme JSON with all mapped tokens
5. For unmapped tokens: fill from the matching built-in theme (dark/light based on `type`)
6. Store the original VS Code theme alongside the translated Orbiter theme (for Monaco pass-through)
7. Save to user themes directory

### File Structure After Import
```
~/.config/claude-orbiter/themes/
  imported-dracula/
    orbiter-theme.json       # translated Orbiter tokens
    vscode-original.json     # original VS Code theme (for Monaco)
    metadata.json            # { source: "vsix", originalName: "Dracula", ... }
```

---

## 2. Language Grammar Loader

### How VS Code Grammars Work

VS Code uses TextMate grammars (`.tmLanguage.json` or `.tmLanguage` plist) for syntax highlighting. Each grammar:
- Targets a language ID (e.g. `rust`, `dockerfile`, `toml`)
- Defines regex patterns that classify text into scopes (e.g. `keyword.control.rust`, `string.quoted.double`)
- Monaco consumes these directly via `monaco-textmate` and `monaco-vscode-textmate-theme-converter` or the simpler `monaco-editor` Monarch grammar system

### What Monaco Supports Out of the Box

Monaco ships with built-in syntax for ~30 languages: JavaScript, TypeScript, Python, JSON, HTML, CSS, Markdown, SQL, and others. For anything beyond that, you need to register a grammar.

### Languages Users Would Want
Common languages not built into Monaco:
- Rust, Go, Elixir, Haskell, Kotlin, Swift, Dart
- Dockerfile, Docker Compose
- TOML, YAML (basic support exists but limited)
- Terraform/HCL
- Prisma, GraphQL
- Svelte, Vue, Astro
- Zig, Nim, OCaml

### Implementation Approach

**Option A: TextMate grammar via `vscode-oniguruma` + `vscode-textmate`**
- Full VS Code-compatible grammar engine
- Uses the `oniguruma` regex library (WASM build available)
- Highest fidelity — identical highlighting to VS Code
- Dependencies: `vscode-textmate`, `vscode-oniguruma` (both MIT licensed, published by Microsoft)
- This is what Monaco Playground and many Monaco-based editors use

**Option B: Convert to Monarch grammars**
- Monaco's native grammar format (Monarch)
- No additional dependencies
- Lower fidelity — Monarch is simpler than TextMate and can't express all patterns
- Manual conversion required per language

**Recommended: Option A** — it's the standard approach for Monaco + TextMate and gives identical results to VS Code.

### Architecture

```
┌──────────────────────────────────────────────────┐
│ Grammar Registry                                 │
│                                                  │
│  Built-in grammars (Monaco's ~30 languages)      │
│  + Imported TextMate grammars from:              │
│    - User directory (~/.config/.../grammars/)     │
│    - Bundled extras (ship popular ones)           │
│                                                  │
│  On file open:                                   │
│  1. Detect language from file extension           │
│  2. Check if TextMate grammar is registered       │
│  3. If yes → use vscode-textmate tokenizer        │
│  4. If no → fall back to Monaco built-in          │
└──────────────────────────────────────────────────┘
```

### Import Flow

1. User provides a `.tmLanguage.json` file (or extracts from a `.vsix`)
2. Orbiter reads the grammar, validates it has required fields (`scopeName`, `patterns`)
3. Copies to `~/.config/claude-orbiter/grammars/{languageId}.tmLanguage.json`
4. Registers with the grammar registry
5. Any open editor tabs with matching language refresh their highlighting

### Bundled Grammar Packs

Ship a curated set of popular grammars that Monaco doesn't include. Source these from well-maintained VS Code extension repos (all MIT/Apache licensed):

| Language | Source Repo |
|----------|-------------|
| Rust | `rust-lang/rust-analyzer` |
| Go | `golang/vscode-go` |
| Dockerfile | `microsoft/vscode-docker` |
| TOML | `tamasfe/taplo` |
| Terraform/HCL | `hashicorp/terraform` |
| GraphQL | `graphql/graphiql` |
| Svelte | `sveltejs/language-tools` |
| Vue | `vuejs/language-tools` |
| Prisma | `prisma/language-tools` |

These would be included in the app bundle so they work out of the box with no user action.

### Files to Create

| File | Purpose |
|------|---------|
| `src/renderer/lib/grammar-registry.ts` | TextMate grammar loader and registry |
| `src/renderer/lib/language-map.ts` | File extension → language ID → grammar scope mapping |
| `resources/grammars/*.tmLanguage.json` | Bundled grammar files |

### Dependencies to Add

| Package | Purpose | Size |
|---------|---------|------|
| `vscode-textmate` | TextMate grammar engine | ~50KB |
| `vscode-oniguruma` | Oniguruma regex engine (WASM) | ~500KB |

---

## 3. Icon Theme Loader

### How VS Code Icon Themes Work

A VS Code icon theme extension contains:
```
my-icons/
  package.json                    # manifest
  icons/
    file_type_js.svg
    file_type_ts.svg
    folder_open.svg
    ...
  icon-theme.json                 # mapping definition
```

The `icon-theme.json` maps file names, extensions, folders, and language IDs to icon files:
```jsonc
{
  "iconDefinitions": {
    "_file_js": { "iconPath": "./icons/file_type_js.svg" },
    "_file_ts": { "iconPath": "./icons/file_type_ts.svg" },
    "_folder_open": { "iconPath": "./icons/folder_open.svg" },
    "_folder_closed": { "iconPath": "./icons/folder_closed.svg" },
    "_file_default": { "iconPath": "./icons/file_default.svg" }
  },
  "file": "_file_default",
  "folder": "_folder_closed",
  "folderExpanded": "_folder_open",
  "fileExtensions": {
    "js": "_file_js",
    "jsx": "_file_js",
    "ts": "_file_ts",
    "tsx": "_file_ts",
    "py": "_file_py",
    "rs": "_file_rs"
    // ... hundreds of mappings
  },
  "fileNames": {
    "package.json": "_file_npm",
    "Dockerfile": "_file_docker",
    ".gitignore": "_file_git",
    "tsconfig.json": "_file_tsconfig"
  },
  "folderNames": {
    "src": "_folder_src",
    "test": "_folder_test",
    "node_modules": "_folder_node_modules"
  },
  "languageIds": {
    "javascript": "_file_js",
    "typescript": "_file_ts"
  }
}
```

### Translation Layer

Orbiter currently uses emoji/text icons in the file tree and sidebar (e.g. folder emoji, `>_` for terminal). To support icon themes:

1. **Icon resolver service** — given a file name/extension/folder name, returns the correct icon
2. **Icon rendering** — SVG icons rendered as `<img>` tags or inline SVG in the file tree
3. **Fallback** — if no icon theme is active, use the current emoji/text icons

```typescript
// src/renderer/lib/icon-resolver.ts

interface IconTheme {
  name: string
  definitions: Record<string, { iconPath: string }>
  file: string                    // default file icon
  folder: string                  // default folder icon (closed)
  folderExpanded: string          // default folder icon (open)
  fileExtensions: Record<string, string>
  fileNames: Record<string, string>
  folderNames: Record<string, string>
  folderNamesExpanded?: Record<string, string>
  languageIds?: Record<string, string>
}

function resolveFileIcon(fileName: string, theme: IconTheme): string | null {
  // Priority: exact fileName match > extension match > language ID > default
  const exactMatch = theme.fileNames[fileName]
  if (exactMatch) return theme.definitions[exactMatch]?.iconPath

  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext) {
    const extMatch = theme.fileExtensions[ext]
    if (extMatch) return theme.definitions[extMatch]?.iconPath
  }

  const defaultIcon = theme.definitions[theme.file]
  return defaultIcon?.iconPath ?? null
}

function resolveFolderIcon(folderName: string, isExpanded: boolean, theme: IconTheme): string | null {
  const nameMap = isExpanded ? (theme.folderNamesExpanded ?? theme.folderNames) : theme.folderNames
  const match = nameMap[folderName]
  if (match) return theme.definitions[match]?.iconPath

  const defaultKey = isExpanded ? theme.folderExpanded : theme.folder
  return theme.definitions[defaultKey]?.iconPath ?? null
}
```

### Where Icons Appear in Orbiter

| Location | Current | With Icon Theme |
|----------|---------|----------------|
| ProjectCard file tree | Folder emoji + plain text | SVG file/folder icons |
| Sidebar project children | Text icons (`>_`, `</>`) | Could use icon theme for editors showing specific files |
| EditorCard tab bar | Language text label | File type icon + name |
| FocusMode file explorer | Folder emoji + plain text | SVG icons |
| CreateProjectDialog template list | Plain text | Could add template icons (optional) |

### Import Flow

1. User provides a `.vsix` or points to an extracted icon theme directory
2. Read `icon-theme.json` and validate structure
3. Copy icon assets (SVGs/PNGs) to `~/.config/claude-orbiter/icon-themes/{theme-name}/`
4. Store the parsed mapping in the icon theme registry
5. File tree components re-render with new icons

### Popular Icon Themes to Test With

| Theme | Extensions | Notes |
|-------|-----------|-------|
| Material Icon Theme | ~40M installs | Most popular, comprehensive SVG icons |
| vscode-icons | ~15M installs | Large icon set, PNG-based |
| Catppuccin Icons | ~2M installs | Modern, clean SVG icons |
| Seti (built-in to VS Code) | Built-in | The VS Code default |

### Files to Create

| File | Purpose |
|------|---------|
| `src/renderer/lib/icon-resolver.ts` | Icon theme loader and resolution logic |
| `src/renderer/components/FileIcon.tsx` | React component that renders the correct icon for a file/folder |

### Files to Modify

| File | Change |
|------|--------|
| `src/renderer/components/Card/ProjectCard.tsx` | File tree uses `<FileIcon>` instead of emoji |
| `src/renderer/components/Card/EditorCard.tsx` | Tab bar shows file type icon |
| `src/renderer/components/Layout/FocusModeSidebar.tsx` | File explorer uses `<FileIcon>` |
| `src/renderer/components/Settings/sections/Appearance.tsx` | Icon theme selector |

---

## 4. VSIX Extraction Utility

Since all three extension types can come packaged as `.vsix` files, build a shared extraction utility:

```typescript
// src/main/vsix-extractor.ts

import { createReadStream } from 'fs'
import { pipeline } from 'stream/promises'
import { Parse } from 'unzip-stream'  // or yauzl

interface VsixContents {
  manifest: VsCodePackageJson
  themes: { name: string; path: string; content: object }[]
  grammars: { languageId: string; scopeName: string; path: string; content: object }[]
  iconTheme: { name: string; definition: object; iconDir: string } | null
}

async function extractVsix(vsixPath: string, destDir: string): Promise<VsixContents> {
  // .vsix is a ZIP file containing:
  //   extension/package.json
  //   extension/themes/*.json
  //   extension/syntaxes/*.tmLanguage.json
  //   extension/icons/*
  //   extension/icon-theme.json
  // Extract, read package.json contributes, return structured contents
}
```

### IPC Handlers

```typescript
// In ipc-handlers.ts
ipcMain.handle('extension:import-vsix', async (_event, vsixPath: string) => { ... })
ipcMain.handle('extension:list-themes', async () => { ... })
ipcMain.handle('extension:list-grammars', async () => { ... })
ipcMain.handle('extension:list-icon-themes', async () => { ... })
ipcMain.handle('extension:remove', async (_event, type: string, name: string) => { ... })
```

---

## 5. Settings Integration

Add to the Settings panel:

### Appearance Section
- **Color Theme**: dropdown listing built-in + imported themes, with "Import from VS Code..." button
- **Icon Theme**: dropdown listing "None (default)" + imported icon themes, with "Import..." button
- **Preview**: live preview of theme/icons as settings are changed

### Editor Section
- **Additional Languages**: list of imported grammars with remove buttons
- **Import Grammar**: button to import a `.tmLanguage.json` or extract from `.vsix`

---

## Implementation Order

1. **VSIX extractor utility** — shared foundation for all imports
2. **Theme importer** — highest impact, VS Code themes → Orbiter tokens + Monaco pass-through
3. **Grammar loader** — `vscode-textmate` + `vscode-oniguruma` integration, bundled grammar packs
4. **Icon theme loader** — icon resolver + `<FileIcon>` component + file tree integration
5. **Settings UI** — import buttons, theme/icon selectors, grammar list

### Dependencies to Add

| Package | Purpose | License |
|---------|---------|---------|
| `vscode-textmate` | TextMate grammar tokenizer | MIT |
| `vscode-oniguruma` | Oniguruma regex engine (WASM) | MIT |
| `yauzl` or `unzip-stream` | ZIP extraction for `.vsix` files | MIT |

---

## Testing Checklist

### Theme Import
- [ ] Import Dracula theme from `.vsix` — verify UI colors and syntax highlighting match
- [ ] Import One Dark Pro — verify all Orbiter tokens populated
- [ ] Import a light theme (e.g. GitHub Light) — verify light mode works correctly
- [ ] Import a theme with missing tokens — verify fallback to built-in
- [ ] Monaco editor shows full-fidelity VS Code theme colors
- [ ] xterm terminal picks up terminal colors from imported theme
- [ ] Remove an imported theme — reverts to default

### Grammar Import
- [ ] Open a `.rs` file with Rust grammar imported — verify syntax highlighting
- [ ] Open a `Dockerfile` with Docker grammar — verify highlighting
- [ ] Open a file with no matching grammar — falls back to plain text
- [ ] Grammar works with imported VS Code theme colors (tokenColors)
- [ ] Remove a grammar — files revert to Monaco built-in or plain text

### Icon Theme Import
- [ ] Import Material Icon Theme — file tree shows correct icons for common extensions
- [ ] Folder icons change between collapsed/expanded states
- [ ] Special file names (package.json, Dockerfile, .gitignore) get unique icons
- [ ] Unknown file types get the default file icon
- [ ] No icon theme selected — falls back to current emoji/text icons
- [ ] Editor tab bar shows file type icons
- [ ] Icons render correctly at small sizes (12-16px)

### VSIX Handling
- [ ] Import a `.vsix` containing a theme — extracted and loaded correctly
- [ ] Import a `.vsix` containing a grammar — extracted and registered
- [ ] Import a `.vsix` containing an icon theme — extracted with icon assets
- [ ] Invalid/corrupt `.vsix` — shows clear error message
- [ ] `.vsix` with multiple contributions (theme + grammar) — all extracted
