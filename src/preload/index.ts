import { contextBridge, ipcRenderer, webFrame } from 'electron'
import type { OrbiterAPI, SpawnConfig, CLIEvent, CardEvent, SubAgentInfo, SubAgentCompletedInfo, FileTreeEntry, FsChangeEvent, SessionData, TerminalSpawnConfig } from '../shared/types'
import type { SettingsScope, RuleType, HookEntry, McpServerConfig, ScopedClaudeSettings } from '../shared/claude-settings-types'

const api: OrbiterAPI = {
  spawnClaude: (config: SpawnConfig) => {
    ipcRenderer.send('claude:spawn', config)
  },

  sendMessage: (processId: string, message: string, extraArgs?: string[]) => {
    ipcRenderer.send('claude:send-message', processId, message, extraArgs)
  },

  stopClaude: (processId: string) => {
    ipcRenderer.send('claude:stop', processId)
  },

  respondToCliPermission: (processId: string, requestId: string, allow: boolean) => {
    ipcRenderer.send('claude:permission-response', processId, requestId, allow)
  },

  selectDirectory: () => {
    return ipcRenderer.invoke('dialog:select-directory')
  },

  selectFile: (filters?: { name: string; extensions: string[] }[]) => {
    return ipcRenderer.invoke('dialog:select-file', filters)
  },

  listDirectory: (dirPath: string, depth?: number, showHidden?: boolean) => {
    return ipcRenderer.invoke('fs:list-directory', dirPath, depth, showHidden)
  },

  watchDirectory: (dirPath: string) => {
    ipcRenderer.send('fs:watch', dirPath)
  },

  unwatchDirectory: (dirPath: string) => {
    ipcRenderer.send('fs:unwatch', dirPath)
  },

  createFile: (filePath: string) => {
    return ipcRenderer.invoke('fs:create-file', filePath)
  },

  createFolder: (folderPath: string) => {
    return ipcRenderer.invoke('fs:create-folder', folderPath)
  },

  deleteEntry: (entryPath: string, trash = true) => {
    return ipcRenderer.invoke('fs:delete', entryPath, trash)
  },

  renameEntry: (oldPath: string, newPath: string) => {
    return ipcRenderer.invoke('fs:rename', oldPath, newPath)
  },

  readFile: (filePath: string) => {
    return ipcRenderer.invoke('fs:read-file', filePath)
  },

  writeFile: (filePath: string, content: string) => {
    return ipcRenderer.invoke('fs:write-file', filePath, content)
  },

  onFsChange: (callback: (event: FsChangeEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, fsEvent: FsChangeEvent) => {
      callback(fsEvent)
    }
    ipcRenderer.on('fs:change', handler)
    return () => ipcRenderer.removeListener('fs:change', handler)
  },

  onClaudeEvent: (callback: (processId: string, event: CLIEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, processId: string, event: CLIEvent) => {
      callback(processId, event)
    }
    ipcRenderer.on('claude:event', handler)
    return () => ipcRenderer.removeListener('claude:event', handler)
  },

  onTurnComplete: (callback: (processId: string, code: number | null) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, processId: string, code: number | null) => {
      callback(processId, code)
    }
    ipcRenderer.on('claude:turn-complete', handler)
    return () => ipcRenderer.removeListener('claude:turn-complete', handler)
  },

  onSubAgentSpawned: (callback: (info: SubAgentInfo) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, info: SubAgentInfo) => {
      callback(info)
    }
    ipcRenderer.on('claude:sub-agent-spawned', handler)
    return () => ipcRenderer.removeListener('claude:sub-agent-spawned', handler)
  },

  onSubAgentCompleted: (callback: (info: SubAgentCompletedInfo) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, info: SubAgentCompletedInfo) => {
      callback(info)
    }
    ipcRenderer.on('claude:sub-agent-completed', handler)
    return () => ipcRenderer.removeListener('claude:sub-agent-completed', handler)
  },

  onSpawned: (callback: (processId: string, config: SpawnConfig) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, processId: string, config: SpawnConfig) => {
      callback(processId, config)
    }
    ipcRenderer.on('claude:spawned', handler)
    return () => ipcRenderer.removeListener('claude:spawned', handler)
  },

  saveSession: (data: SessionData) => {
    return ipcRenderer.invoke('session:save', data)
  },

  loadSession: () => {
    return ipcRenderer.invoke('session:load')
  },

  listSessions: () => {
    return ipcRenderer.invoke('session:list')
  },

  loadSessionByName: (name: string) => {
    return ipcRenderer.invoke('session:load-by-name', name)
  },

  deleteSession: (name: string) => {
    return ipcRenderer.invoke('session:delete', name)
  },

  // Terminal
  spawnTerminal: (config: TerminalSpawnConfig) => {
    return ipcRenderer.invoke('terminal:spawn', config)
  },

  writeTerminal: (ptyId: string, data: string) => {
    ipcRenderer.send('terminal:write', ptyId, data)
  },

  resizeTerminal: (ptyId: string, cols: number, rows: number) => {
    ipcRenderer.send('terminal:resize', ptyId, cols, rows)
  },

  killTerminal: (ptyId: string) => {
    ipcRenderer.send('terminal:kill', ptyId)
  },

  getTerminalScrollback: (ptyId: string): Promise<string> => {
    return ipcRenderer.invoke('terminal:scrollback', ptyId)
  },

  onTerminalData: (callback: (ptyId: string, data: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, ptyId: string, data: string) => {
      callback(ptyId, data)
    }
    ipcRenderer.on('terminal:data', handler)
    return () => ipcRenderer.removeListener('terminal:data', handler)
  },

  onTerminalExit: (callback: (ptyId: string, exitCode: number) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, ptyId: string, exitCode: number) => {
      callback(ptyId, exitCode)
    }
    ipcRenderer.on('terminal:exit', handler)
    return () => ipcRenderer.removeListener('terminal:exit', handler)
  },

  // Editor
  gitDiffFile: (filePath: string) => {
    return ipcRenderer.invoke('git:diff-file', filePath)
  },

  readFileBase64: (filePath: string) => {
    return ipcRenderer.invoke('fs:read-file-base64', filePath)
  },

  // File Server
  startFileServer: (rootDir: string) => {
    return ipcRenderer.invoke('file-server:start', rootDir)
  },

  stopFileServer: (serverId: string) => {
    return ipcRenderer.invoke('file-server:stop', serverId)
  },

  // Git
  gitInit: (cwd: string) => {
    return ipcRenderer.invoke('git:init', cwd)
  },
  gitDiffNameOnly: (cwd: string, sinceRef: string): Promise<{ success: boolean; files: string[] }> => {
    return ipcRenderer.invoke('git:diff-name-only', cwd, sinceRef)
  },
  gitRevParse: (cwd: string): Promise<{ success: boolean; hash: string }> => {
    return ipcRenderer.invoke('git:rev-parse', cwd)
  },

  // Filesystem
  stat: (filePath: string) => {
    return ipcRenderer.invoke('fs:stat', filePath)
  },

  // Theme
  setNativeTheme: (themeType: 'dark' | 'light') => {
    ipcRenderer.send('theme:set-native', themeType)
  },

  // Zoom
  getZoomFactor: () => webFrame.getZoomFactor(),
  setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),

  // Settings
  getSettings: () => {
    return ipcRenderer.invoke('settings:get')
  },
  updateSettings: (partial: Record<string, unknown>) => {
    return ipcRenderer.invoke('settings:update', partial)
  },
  resetSettings: () => {
    return ipcRenderer.invoke('settings:reset')
  },

  // Auto-Save
  autoSave: {
    checkRecovery: () => ipcRenderer.invoke('autosave:check-recovery'),
    load: () => ipcRenderer.invoke('autosave:load'),
    save: (data: SessionData) => ipcRenderer.send('autosave:save', data),
    force: () => ipcRenderer.send('autosave:force'),
    onRequest: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on('autosave:request', handler)
      return () => ipcRenderer.removeListener('autosave:request', handler)
    },
  },

  // DevTools
  devtoolsAttach: (browserWebContentsId: number, devtoolsWebContentsId: number) => {
    return ipcRenderer.invoke('devtools:attach', browserWebContentsId, devtoolsWebContentsId)
  },
  devtoolsDetach: (browserWebContentsId: number) => {
    return ipcRenderer.invoke('devtools:detach', browserWebContentsId)
  },

  // Agent Templates + Prompts
  loadAgentTemplates: () => ipcRenderer.invoke('templates:load'),
  saveAgentTemplates: (templates: unknown[]) => ipcRenderer.invoke('templates:save', templates),
  loadSavedPrompts: () => ipcRenderer.invoke('prompts:load'),
  saveSavedPrompts: (prompts: unknown[]) => ipcRenderer.invoke('prompts:save', prompts),

  // Skills
  loadSkill: (name: string, projectPath?: string) => {
    return ipcRenderer.invoke('skills:load', name, projectPath)
  },
  loadSkills: (projectPath?: string) => {
    return ipcRenderer.invoke('skills:load-all', projectPath)
  },

  // SDK Engine
  sdkCreate: (config: {
    model: string; systemPrompt?: string; cwd?: string;
    allowedTools?: string[]; permissionMode?: string; maxTurns?: number
  }) => {
    return ipcRenderer.invoke('sdk:create', config)
  },

  sdkSendMessage: (engineId: string, message: string) => {
    return ipcRenderer.invoke('sdk:send-message', engineId, message)
  },

  sdkAbort: (engineId: string) => {
    return ipcRenderer.invoke('sdk:abort', engineId)
  },

  sdkDestroy: (engineId: string) => {
    return ipcRenderer.invoke('sdk:destroy', engineId)
  },

  sdkRespondQuestion: (engineId: string, toolUseId: string, response: string) => {
    return ipcRenderer.invoke('sdk:respond-question', engineId, toolUseId, response)
  },

  sdkAddPermissionRule: (engineId: string, rule: { toolName: string; pattern?: string; decision: string; description: string }) => {
    return ipcRenderer.invoke('sdk:add-permission-rule', engineId, rule)
  },

  sdkSetPlanMode: (engineId: string, enabled: boolean) => {
    return ipcRenderer.invoke('sdk:set-plan-mode', engineId, enabled)
  },

  sdkPermissionResponse: (engineId: string, toolUseId: string, decision: string, scope?: string) => {
    return ipcRenderer.invoke('sdk:permission-response', engineId, toolUseId, decision, scope)
  },

  sdkTestConnection: () => {
    return ipcRenderer.invoke('sdk:test-connection')
  },

  onSdkEvent: (engineId: string, callback: (event: CardEvent) => void) => {
    const channel = `sdk:event:${engineId}`
    const handler = (_event: Electron.IpcRendererEvent, data: CardEvent) => {
      callback(data)
    }
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
  },

  // Database
  db: {
    connect: (req: import('../shared/database-types').DbConnectRequest) =>
      ipcRenderer.invoke('db:connect', req),
    disconnect: (connectionId: string) =>
      ipcRenderer.invoke('db:disconnect', connectionId),
    testConnection: (config: import('../shared/database-types').DatabaseConfig, password?: string) =>
      ipcRenderer.invoke('db:test-connection', config, password),
    getSchemas: (connectionId: string) =>
      ipcRenderer.invoke('db:get-schemas', connectionId),
    getTables: (connectionId: string, schema?: string) =>
      ipcRenderer.invoke('db:get-tables', connectionId, schema),
    getColumns: (connectionId: string, table: string, schema?: string) =>
      ipcRenderer.invoke('db:get-columns', connectionId, table, schema),
    getIndexes: (connectionId: string, table: string, schema?: string) =>
      ipcRenderer.invoke('db:get-indexes', connectionId, table, schema),
    getConstraints: (connectionId: string, table: string, schema?: string) =>
      ipcRenderer.invoke('db:get-constraints', connectionId, table, schema),
    getPrimaryKeys: (connectionId: string, table: string, schema?: string) =>
      ipcRenderer.invoke('db:get-primary-keys', connectionId, table, schema),
    executeQuery: (connectionId: string, sql: string, params?: unknown[]) =>
      ipcRenderer.invoke('db:execute-query', connectionId, sql, params),
    cancelQuery: (connectionId: string, queryId: string) =>
      ipcRenderer.invoke('db:cancel-query', connectionId, queryId),
  },

  // Claude Settings (Claude Code's own settings files)
  claudeSettings: {
    readAll: (projectPath: string) => {
      return ipcRenderer.invoke('claude-settings:read-all', projectPath)
    },
    readScope: (projectPath: string, scope: SettingsScope) => {
      return ipcRenderer.invoke('claude-settings:read-scope', projectPath, scope)
    },
    writeScope: (projectPath: string, scope: SettingsScope, partial: Record<string, unknown>) => {
      return ipcRenderer.invoke('claude-settings:write-scope', projectPath, scope, partial)
    },
    addPermission: (projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
      return ipcRenderer.invoke('claude-settings:add-permission', projectPath, scope, type, rule)
    },
    removePermission: (projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
      return ipcRenderer.invoke('claude-settings:remove-permission', projectPath, scope, type, rule)
    },
    addHook: (projectPath: string, scope: SettingsScope, event: string, hook: HookEntry) => {
      return ipcRenderer.invoke('claude-settings:add-hook', projectPath, scope, event, hook)
    },
    removeHook: (projectPath: string, scope: SettingsScope, event: string, index: number) => {
      return ipcRenderer.invoke('claude-settings:remove-hook', projectPath, scope, event, index)
    },
    updateHook: (projectPath: string, scope: SettingsScope, event: string, index: number, hook: HookEntry) => {
      return ipcRenderer.invoke('claude-settings:update-hook', projectPath, scope, event, index, hook)
    },
    addMcp: (projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
      return ipcRenderer.invoke('claude-settings:add-mcp', projectPath, scope, name, config)
    },
    removeMcp: (projectPath: string, scope: SettingsScope, name: string) => {
      return ipcRenderer.invoke('claude-settings:remove-mcp', projectPath, scope, name)
    },
    updateMcp: (projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
      return ipcRenderer.invoke('claude-settings:update-mcp', projectPath, scope, name, config)
    },
    setDisableHooks: (projectPath: string, scope: SettingsScope, disabled: boolean) => {
      return ipcRenderer.invoke('claude-settings:set-disable-hooks', projectPath, scope, disabled)
    },
    watchProject: (projectPath: string) => {
      ipcRenderer.send('claude-settings:watch-project', projectPath)
    },
    unwatchProject: (projectPath: string) => {
      ipcRenderer.send('claude-settings:unwatch-project', projectPath)
    },
    onChanged: (callback: (projectPath: string, settings: ScopedClaudeSettings) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, projectPath: string, settings: ScopedClaudeSettings) => {
        callback(projectPath, settings)
      }
      ipcRenderer.on('claude-settings:changed', handler)
      return () => ipcRenderer.removeListener('claude-settings:changed', handler)
    },
  },

  // Workflow Persistence
  workflow: {
    save: (projectPath: string, workflowId: string, data: object) =>
      ipcRenderer.invoke('workflow:save', projectPath, workflowId, data),
    load: (projectPath: string, workflowId: string) =>
      ipcRenderer.invoke('workflow:load', projectPath, workflowId),
    list: (projectPath: string) =>
      ipcRenderer.invoke('workflow:list', projectPath),
    delete: (projectPath: string, workflowId: string) =>
      ipcRenderer.invoke('workflow:delete', projectPath, workflowId),
    writeContext: (projectPath: string, workflowId: string, filename: string, content: string) =>
      ipcRenderer.invoke('workflow:write-context', projectPath, workflowId, filename, content),
    readContext: (projectPath: string, workflowId: string, filename: string) =>
      ipcRenderer.invoke('workflow:read-context', projectPath, workflowId, filename),
    capturePhaseBaseline: (projectPath: string, workflowId: string, phaseIndex: number, phaseFiles: string[]) =>
      ipcRenderer.invoke('workflow:capture-phase-baseline', projectPath, workflowId, phaseIndex, phaseFiles),
    capturePhaseFailure: (projectPath: string, workflowId: string, phaseIndex: number) =>
      ipcRenderer.invoke('workflow:capture-phase-failure', projectPath, workflowId, phaseIndex),
    archive: (projectPath: string, workflowId: string) =>
      ipcRenderer.invoke('workflow:archive', projectPath, workflowId),
    readIndex: (projectPath: string) =>
      ipcRenderer.invoke('workflow:read-index', projectPath),
    updateIndex: (projectPath: string, entry: { id: string; label: string; status: string; date: string; costUsd: number; phaseCount: number }) =>
      ipcRenderer.invoke('workflow:update-index', projectPath, entry),
    removeFromIndex: (projectPath: string, workflowId: string) =>
      ipcRenderer.invoke('workflow:remove-from-index', projectPath, workflowId),
  },
}

contextBridge.exposeInMainWorld('api', api)
