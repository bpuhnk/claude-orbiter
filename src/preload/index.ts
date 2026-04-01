import { contextBridge, ipcRenderer, webFrame } from 'electron'
import type { OrbiterAPI, SpawnConfig, CLIEvent, SubAgentInfo, SubAgentCompletedInfo, FileTreeEntry, FsChangeEvent, SessionData, TerminalSpawnConfig } from '../shared/types'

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

  selectDirectory: () => {
    return ipcRenderer.invoke('dialog:select-directory')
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
}

contextBridge.exposeInMainWorld('api', api)
