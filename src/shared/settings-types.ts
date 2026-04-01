// ─── App Settings Schema ───
// Persisted to settings.json, separate from session data.
// User preferences that survive across session loads.

export interface ClaudeMdTemplate {
  id: string
  name: string
  content: string
}

export interface AppSettings {
  version: 1
  appearance: {
    theme: 'Orbiter Dark' | 'Orbiter Light' | 'Orbiter High Contrast' | 'system'
    globalFontScale: number      // 0.5–2.0, default 1.0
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
    defaultPermissionMode: 'default' | 'acceptEdits' | 'bypassPermissions'
    claudeTemplates: ClaudeMdTemplate[]
    defaultTemplateId: string | null  // which template to pre-select in Create Project
  }
  accessibility: {
    reducedMotion: 'on' | 'off' | 'system'
    statusIndicatorStyle: 'color' | 'color-icon' | 'color-label'
    focusIndicators: 'always' | 'keyboard-only'
    dyslexiaFont: boolean
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  appearance: {
    theme: 'Orbiter Dark',
    globalFontScale: 1,
  },
  editor: {
    fontSize: 13,
    fontFamily: "'Fira Code', 'Cascadia Code', Menlo, Monaco, monospace",
    wordWrap: false,
    minimap: true,
    tabSize: 2,
  },
  terminal: {
    fontSize: 13,
    cursorStyle: 'block',
    scrollbackLimit: 5000,
    shell: null,
  },
  claude: {
    defaultModel: 'claude-sonnet-4-6',
    defaultPermissionMode: 'bypassPermissions',
    claudeTemplates: [
      {
        id: 'default-general',
        name: 'General',
        content: `# Project Guidelines

## Overview
Describe this project and its purpose.

## Tech Stack
- Language:
- Framework:
- Key dependencies:

## Conventions
- Follow existing code style and patterns
- Write clear commit messages
- Add tests for new functionality

## Important Notes
-
`,
      },
    ],
    defaultTemplateId: null,
  },
  accessibility: {
    reducedMotion: 'system',
    statusIndicatorStyle: 'color',
    focusIndicators: 'keyboard-only',
    dyslexiaFont: false,
  },
}

/** Deep merge settings with defaults — fills in missing keys from defaults */
export function mergeWithDefaults(partial: Partial<AppSettings>): AppSettings {
  const result = { ...DEFAULT_SETTINGS }

  if (partial.appearance) {
    result.appearance = { ...result.appearance, ...partial.appearance }
  }
  if (partial.editor) {
    result.editor = { ...result.editor, ...partial.editor }
  }
  if (partial.terminal) {
    result.terminal = { ...result.terminal, ...partial.terminal }
  }
  if (partial.claude) {
    result.claude = { ...result.claude, ...partial.claude }
  }
  if (partial.accessibility) {
    result.accessibility = { ...result.accessibility, ...partial.accessibility }
  }

  result.version = 1
  return result
}
