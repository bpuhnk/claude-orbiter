// ─── App Settings Schema ───
// Persisted to settings.json, separate from session data.
// User preferences that survive across session loads.

export interface ClaudeMdTemplate {
  id: string
  name: string
  content: string
}

// ─── Auth Settings ───

export type AuthProvider = 'cli' | 'api-key' | 'bedrock' | 'vertex' | 'foundry' | 'none'

export interface AuthSettings {
  provider: AuthProvider
  // API key (encrypted via safeStorage, stored as base64)
  encryptedApiKey?: string
  // AWS Bedrock
  bedrock?: {
    region: string
    encryptedAccessKey?: string
    encryptedSecretKey?: string
  }
  // Google Vertex AI
  vertex?: {
    projectId: string
    region: string
  }
  // Azure Foundry
  foundry?: {
    encryptedApiKey?: string
  }
  // No config needed for CLI — tokens read from ~/.claude/.credentials.json
}

export interface AppSettings {
  version: 1
  auth: AuthSettings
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
  sdk: {
    sandboxMode: 'disabled' | 'permissive' | 'strict'
    classifierEnabled: boolean
    extendedThinking: boolean
    thinkingBudget: number
    compactionModel: string  // '' = same as card model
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
  auth: {
    provider: 'none',
  },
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
  sdk: {
    sandboxMode: 'permissive',
    classifierEnabled: false,
    extendedThinking: false,
    thinkingBudget: 10000,
    compactionModel: '',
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

  if (partial.auth) {
    result.auth = { ...result.auth, ...partial.auth }
    if (partial.auth.bedrock) {
      result.auth.bedrock = { ...result.auth.bedrock, ...partial.auth.bedrock }
    }
    if (partial.auth.vertex) {
      result.auth.vertex = { ...result.auth.vertex, ...partial.auth.vertex }
    }
    if (partial.auth.foundry) {
      result.auth.foundry = { ...result.auth.foundry, ...partial.auth.foundry }
    }
  }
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
  if (partial.sdk) {
    result.sdk = { ...result.sdk, ...partial.sdk }
  }
  if (partial.accessibility) {
    result.accessibility = { ...result.accessibility, ...partial.accessibility }
  }

  result.version = 1
  return result
}
