import { create } from 'zustand'
import type {
  ClaudeSettings,
  ScopedClaudeSettings,
  SettingsScope,
  RuleType,
  HookEntry,
  McpServerConfig,
} from '../../shared/claude-settings-types'

interface ClaudeSettingsStore {
  // Per-scope and merged views
  merged: ClaudeSettings
  user: ClaudeSettings
  project: ClaudeSettings
  local: ClaudeSettings

  // Active project path (determines which project/local files to read)
  projectPath: string | null

  // Available tools from init event (populated per-session)
  availableTools: string[]

  // MCP server status from init events
  mcpServerStatus: Record<string, 'running' | 'error' | 'unknown'>

  // MCP restart banner tracking
  mcpRestartNeeded: Set<string>  // card IDs that need restart

  loading: boolean

  // Actions — all writes go through IPC to main process
  load: (projectPath: string) => Promise<void>
  setAvailableTools: (tools: string[]) => void
  setMcpServerStatus: (name: string, status: 'running' | 'error' | 'unknown') => void
  markMcpRestartNeeded: (cardId: string) => void
  clearMcpRestart: (cardId: string) => void

  // Permission CRUD
  addPermissionRule: (scope: SettingsScope, type: RuleType, rule: string) => Promise<void>
  removePermissionRule: (scope: SettingsScope, type: RuleType, rule: string) => Promise<void>

  // Hook CRUD
  addHook: (scope: SettingsScope, event: string, hook: HookEntry) => Promise<void>
  removeHook: (scope: SettingsScope, event: string, index: number) => Promise<void>
  updateHook: (scope: SettingsScope, event: string, index: number, hook: HookEntry) => Promise<void>
  setDisableAllHooks: (scope: SettingsScope, disabled: boolean) => Promise<void>

  // MCP CRUD
  addMcpServer: (scope: SettingsScope, name: string, config: McpServerConfig) => Promise<void>
  removeMcpServer: (scope: SettingsScope, name: string) => Promise<void>
  updateMcpServer: (scope: SettingsScope, name: string, config: McpServerConfig) => Promise<void>

  // Raw write
  writeScope: (scope: SettingsScope, partial: Partial<ClaudeSettings>) => Promise<void>
}

function applyScoped(scoped: ScopedClaudeSettings): Partial<ClaudeSettingsStore> {
  return {
    merged: scoped.merged,
    user: scoped.user,
    project: scoped.project,
    local: scoped.local,
  }
}

export const useClaudeSettingsStore = create<ClaudeSettingsStore>((set, get) => {
  // Listen for external file changes from main process
  if (typeof window !== 'undefined' && window.api?.claudeSettings) {
    window.api.claudeSettings.onChanged((_projectPath, settings) => {
      set(applyScoped(settings))
    })
  }

  return {
    merged: {},
    user: {},
    project: {},
    local: {},
    projectPath: null,
    availableTools: [],
    mcpServerStatus: {},
    mcpRestartNeeded: new Set(),
    loading: false,

    load: async (projectPath: string) => {
      set({ loading: true, projectPath })
      try {
        const result = await window.api.claudeSettings.readAll(projectPath)
        set({ ...applyScoped(result), loading: false })
        // Start watching for external changes
        window.api.claudeSettings.watchProject(projectPath)
      } catch (err) {
        console.error('[ClaudeSettingsStore] Failed to load:', err)
        set({ loading: false })
      }
    },

    setAvailableTools: (tools) => set({ availableTools: tools }),

    setMcpServerStatus: (name, status) => set((s) => ({
      mcpServerStatus: { ...s.mcpServerStatus, [name]: status },
    })),

    markMcpRestartNeeded: (cardId) => set((s) => {
      const next = new Set(s.mcpRestartNeeded)
      next.add(cardId)
      return { mcpRestartNeeded: next }
    }),

    clearMcpRestart: (cardId) => set((s) => {
      const next = new Set(s.mcpRestartNeeded)
      next.delete(cardId)
      return { mcpRestartNeeded: next }
    }),

    // ─── Permission CRUD ───

    addPermissionRule: async (scope, type, rule) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.addPermission(projectPath, scope, type, rule)
      set(applyScoped(result))
    },

    removePermissionRule: async (scope, type, rule) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.removePermission(projectPath, scope, type, rule)
      set(applyScoped(result))
    },

    // ─── Hook CRUD ───

    addHook: async (scope, event, hook) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.addHook(projectPath, scope, event, hook)
      set(applyScoped(result))
    },

    removeHook: async (scope, event, index) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.removeHook(projectPath, scope, event, index)
      set(applyScoped(result))
    },

    updateHook: async (scope, event, index, hook) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.updateHook(projectPath, scope, event, index, hook)
      set(applyScoped(result))
    },

    setDisableAllHooks: async (scope, disabled) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.setDisableHooks(projectPath, scope, disabled)
      set(applyScoped(result))
    },

    // ─── MCP CRUD ───

    addMcpServer: async (scope, name, config) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.addMcp(projectPath, scope, name, config)
      set(applyScoped(result))
    },

    removeMcpServer: async (scope, name) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.removeMcp(projectPath, scope, name)
      set(applyScoped(result))
    },

    updateMcpServer: async (scope, name, config) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.updateMcp(projectPath, scope, name, config)
      set(applyScoped(result))
    },

    // ─── Raw write ───

    writeScope: async (scope, partial) => {
      const { projectPath } = get()
      if (!projectPath) return
      const result = await window.api.claudeSettings.writeScope(projectPath, scope, partial as Record<string, unknown>)
      set(applyScoped(result))
    },
  }
})
