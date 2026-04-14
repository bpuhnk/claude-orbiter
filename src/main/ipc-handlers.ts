import { ipcMain, app, dialog, shell, nativeTheme, webContents, type BrowserWindow } from 'electron'
import { readdir, readFile, writeFile, mkdir, rm, rename, stat } from 'fs/promises'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join } from 'path'

const execFileAsync = promisify(execFile)
import { watch, type FSWatcher } from 'chokidar'
import { ClaudeProcessManager } from './claude-process-manager'
import { SdkEngine } from './engines/sdk-engine'
import { resolveAuth, getCliLoginStatus, storeSecret, readSecret } from './auth-manager'
import type { CardEvent } from '../shared/types'
import { TerminalManager } from './terminal-manager'
import { FileServerManager } from './file-server'
import { ClaudeSettingsManager } from './claude-settings-manager'
import { AutoSaveManager } from './auto-save-manager'
import { saveSession, loadSession, listSessions, deleteSession } from './session-manager'
import * as settingsManager from './settings-manager'
import { registerDatabaseIpcHandlers, cleanupDatabaseConnections } from './database/ipc-handlers'
import type { SpawnConfig, FileTreeEntry, SessionData, TerminalSpawnConfig } from '../shared/types'
import type { SettingsScope, RuleType, HookEntry, McpServerConfig } from '../shared/claude-settings-types'
import type { SubAgentConfig } from './engines/tools/tool-definition'

const sdkEngines = new Map<string, SdkEngine>()
let manager: ClaudeProcessManager | null = null
let terminalManager: TerminalManager | null = null
let fileServerManager: FileServerManager | null = null
let claudeSettingsManager: ClaudeSettingsManager | null = null
let autoSaveManager: AutoSaveManager | null = null
const watchers = new Map<string, FSWatcher>()

const IGNORED = [/node_modules/, /\.git/, /__pycache__/, /(^|[/\\])\../]

async function buildFileTree(dirPath: string, depth: number, maxDepth: number, showHidden = false): Promise<FileTreeEntry[]> {
  if (depth >= maxDepth) return []

  let entries
  try {
    entries = await readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }

  // Filter noise; optionally include dotfiles
  const filtered = entries.filter((e) => {
    if (e.name === 'node_modules' || e.name === '__pycache__') return false
    if (e.name === '.git') return false
    if (!showHidden && e.name.startsWith('.')) return false
    return true
  })

  // Sort: directories first, then alphabetical
  filtered.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  const result: FileTreeEntry[] = []
  for (const entry of filtered) {
    const fullPath = join(dirPath, entry.name)
    const node: FileTreeEntry = {
      name: entry.name,
      path: fullPath,
      isDirectory: entry.isDirectory()
    }
    if (entry.isDirectory() && depth < maxDepth - 1) {
      node.children = await buildFileTree(fullPath, depth + 1, maxDepth, showHidden)
    }
    result.push(node)
  }
  return result
}

export function registerIpcHandlers(window: BrowserWindow): void {
  manager = new ClaudeProcessManager(window)
  terminalManager = new TerminalManager(window)
  fileServerManager = new FileServerManager()
  claudeSettingsManager = new ClaudeSettingsManager(window)
  autoSaveManager = new AutoSaveManager(window)
  autoSaveManager.start()

  registerDatabaseIpcHandlers()

  ipcMain.on('claude:spawn', (_event, config: SpawnConfig) => {
    const processId = manager!.createProcess(config)
    console.log(`[IPC] Created process ${processId}`)
    window.webContents.send('claude:spawned', processId, config)
  })

  ipcMain.on('claude:send-message', (_event, processId: string, message: string, extraArgs?: string[]) => {
    console.log(`[IPC] send-message to ${processId}: ${message.substring(0, 100)}`)
    manager!.sendMessage(processId, message, extraArgs)
  })

  ipcMain.on('claude:stop', (_event, processId: string) => {
    manager!.stop(processId)
  })

  ipcMain.on('claude:permission-response', (_event, processId: string, requestId: string, allow: boolean) => {
    console.log(`[IPC] permission-response: processId=${processId}, requestId=${requestId}, allow=${allow}`)
    manager!.respondToPermission(processId, requestId, allow)
  })

  ipcMain.handle('dialog:select-directory', async () => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      title: 'Select Project Directory'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('dialog:select-file', async (_event, filters?: { name: string; extensions: string[] }[]) => {
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      title: 'Select File',
      filters: filters || [{ name: 'All Files', extensions: ['*'] }],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('fs:list-directory', async (_event, dirPath: string, depth?: number, showHidden?: boolean) => {
    return buildFileTree(dirPath, 0, depth ?? 3, showHidden ?? false)
  })

  // ─── File Watching ───

  ipcMain.on('fs:watch', (_event, dirPath: string) => {
    if (watchers.has(dirPath)) return

    const watcher = watch(dirPath, {
      ignored: IGNORED,
      ignoreInitial: true,
      depth: 10,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 }
    })

    const emit = (type: string, filePath: string) => {
      if (!window.isDestroyed()) {
        window.webContents.send('fs:change', { type, path: filePath, rootPath: dirPath })
      }
    }

    watcher
      .on('add', (p) => emit('add', p))
      .on('unlink', (p) => emit('unlink', p))
      .on('addDir', (p) => emit('addDir', p))
      .on('unlinkDir', (p) => emit('unlinkDir', p))
      .on('change', (p) => emit('change', p))

    watchers.set(dirPath, watcher)
  })

  ipcMain.on('fs:unwatch', (_event, dirPath: string) => {
    const watcher = watchers.get(dirPath)
    if (watcher) {
      watcher.close()
      watchers.delete(dirPath)
    }
  })

  // ─── File CRUD ───

  ipcMain.handle('fs:create-file', async (_event, filePath: string) => {
    try {
      await writeFile(filePath, '', { flag: 'wx' })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:create-folder', async (_event, folderPath: string) => {
    try {
      await mkdir(folderPath, { recursive: false })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:delete', async (_event, entryPath: string, trash: boolean) => {
    try {
      if (trash) {
        await shell.trashItem(entryPath)
      } else {
        await rm(entryPath, { recursive: true })
      }
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:rename', async (_event, oldPath: string, newPath: string) => {
    try {
      await rename(oldPath, newPath)
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:read-file', async (_event, filePath: string) => {
    try {
      const content = await readFile(filePath, 'utf-8')
      return { success: true, content }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:read-file-base64', async (_event, filePath: string) => {
    try {
      const buffer = await readFile(filePath)
      return { success: true, data: buffer.toString('base64') }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:write-file', async (_event, filePath: string, content: string) => {
    try {
      // Ensure parent directory exists
      const dir = filePath.substring(0, filePath.lastIndexOf('/'))
      await mkdir(dir, { recursive: true })
      await writeFile(filePath, content, 'utf-8')
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ─── Terminal ───

  ipcMain.handle('terminal:spawn', async (_event, config: TerminalSpawnConfig) => {
    return terminalManager!.spawn(config)
  })

  ipcMain.on('terminal:write', (_event, ptyId: string, data: string) => {
    terminalManager!.write(ptyId, data)
  })

  ipcMain.on('terminal:resize', (_event, ptyId: string, cols: number, rows: number) => {
    terminalManager!.resize(ptyId, cols, rows)
  })

  ipcMain.on('terminal:kill', (_event, ptyId: string) => {
    terminalManager!.kill(ptyId)
  })

  ipcMain.handle('terminal:scrollback', (_event, ptyId: string) => {
    return terminalManager!.getScrollback(ptyId)
  })

  // ─── Git ───

  ipcMain.handle('git:diff-file', async (_event, filePath: string) => {
    try {
      const dir = filePath.substring(0, filePath.lastIndexOf('/'))
      const { stdout } = await execFileAsync('git', ['diff', 'HEAD', '--unified=0', '--', filePath], { cwd: dir })
      return { success: true, diff: stdout }
    } catch {
      return { success: false }
    }
  })

  ipcMain.handle('git:diff-name-only', async (_event, cwd: string, sinceRef: string) => {
    try {
      const { stdout } = await execFileAsync('git', ['diff', '--name-only', sinceRef, 'HEAD'], { cwd })
      return { success: true, files: stdout.trim().split('\n').filter(Boolean) }
    } catch {
      return { success: false, files: [] }
    }
  })

  ipcMain.handle('git:rev-parse', async (_event, cwd: string) => {
    try {
      const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd })
      return { success: true, hash: stdout.trim() }
    } catch {
      return { success: false, hash: '' }
    }
  })

  ipcMain.handle('git:init', async (_event, cwd: string) => {
    try {
      await execFileAsync('git', ['init'], { cwd })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('fs:stat', async (_event, filePath: string) => {
    try {
      const stats = await stat(filePath)
      return { exists: true, isDirectory: stats.isDirectory() }
    } catch {
      return { exists: false, isDirectory: false }
    }
  })

  // ─── Session Persistence ───

  ipcMain.handle('session:save', async (_event, data: SessionData) => {
    return saveSession(data)
  })

  ipcMain.handle('session:load', async () => {
    return loadSession()
  })

  ipcMain.handle('session:list', async () => {
    return listSessions()
  })

  ipcMain.handle('session:load-by-name', async (_event, name: string) => {
    return loadSession(name)
  })

  ipcMain.handle('session:delete', async (_event, name: string) => {
    return deleteSession(name)
  })

  // ─── Settings ───

  ipcMain.handle('settings:get', () => {
    return settingsManager.getSettings()
  })

  ipcMain.handle('settings:update', (_event, partial: Record<string, unknown>) => {
    return settingsManager.updateSettings(partial)
  })

  ipcMain.handle('settings:reset', () => {
    return settingsManager.resetSettings()
  })

  // ─── Theme ───

  ipcMain.on('theme:set-native', (_event, themeType: 'dark' | 'light') => {
    nativeTheme.themeSource = themeType
  })

  // ─── File Server ───

  ipcMain.handle('file-server:start', async (_event, rootDir: string) => {
    return fileServerManager!.startServer(rootDir)
  })

  ipcMain.handle('file-server:stop', async (_event, serverId: string) => {
    fileServerManager!.stopServer(serverId)
  })

  // ─── Auto-Save ───

  ipcMain.handle('autosave:check-recovery', async () => {
    return autoSaveManager!.checkRecovery()
  })

  ipcMain.handle('autosave:load', async () => {
    return autoSaveManager!.loadAutoSave()
  })

  ipcMain.on('autosave:save', async (_event, data: SessionData) => {
    await autoSaveManager!.save(data)
  })

  ipcMain.on('autosave:force', () => {
    autoSaveManager!.requestSave()
  })

  // ─── Claude Settings (Claude Code's own settings files) ───

  ipcMain.handle('claude-settings:read-all', (_event, projectPath: string) => {
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:read-scope', (_event, projectPath: string, scope: SettingsScope) => {
    return claudeSettingsManager!.readScope(projectPath, scope)
  })

  ipcMain.handle('claude-settings:write-scope', (_event, projectPath: string, scope: SettingsScope, partial: Record<string, unknown>) => {
    claudeSettingsManager!.writeScope(projectPath, scope, partial)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-permission', (_event, projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
    claudeSettingsManager!.addPermissionRule(projectPath, scope, type, rule)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-permission', (_event, projectPath: string, scope: SettingsScope, type: RuleType, rule: string) => {
    claudeSettingsManager!.removePermissionRule(projectPath, scope, type, rule)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-hook', (_event, projectPath: string, scope: SettingsScope, event: string, hook: HookEntry) => {
    claudeSettingsManager!.addHook(projectPath, scope, event, hook)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-hook', (_event, projectPath: string, scope: SettingsScope, event: string, index: number) => {
    claudeSettingsManager!.removeHook(projectPath, scope, event, index)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:update-hook', (_event, projectPath: string, scope: SettingsScope, event: string, index: number, hook: HookEntry) => {
    claudeSettingsManager!.updateHook(projectPath, scope, event, index, hook)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:add-mcp', (_event, projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
    claudeSettingsManager!.addMcpServer(projectPath, scope, name, config)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:remove-mcp', (_event, projectPath: string, scope: SettingsScope, name: string) => {
    claudeSettingsManager!.removeMcpServer(projectPath, scope, name)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:update-mcp', (_event, projectPath: string, scope: SettingsScope, name: string, config: McpServerConfig) => {
    claudeSettingsManager!.updateMcpServer(projectPath, scope, name, config)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.handle('claude-settings:set-disable-hooks', (_event, projectPath: string, scope: SettingsScope, disabled: boolean) => {
    claudeSettingsManager!.setDisableAllHooks(projectPath, scope, disabled)
    return claudeSettingsManager!.readAll(projectPath)
  })

  ipcMain.on('claude-settings:watch-project', (_event, projectPath: string) => {
    claudeSettingsManager!.watchProject(projectPath)
  })

  ipcMain.on('claude-settings:unwatch-project', (_event, projectPath: string) => {
    claudeSettingsManager!.unwatchProject(projectPath)
  })

  // ─── Agent Templates + Prompts ───

  const templatesPath = join(app.getPath('userData'), 'agent-templates.json')
  const promptsPath = join(app.getPath('userData'), 'saved-prompts.json')

  ipcMain.handle('templates:load', async () => {
    // Load built-in templates
    const builtInPath = join(__dirname, '../../resources/agent-templates.json')
    let builtIn: unknown[] = []
    try {
      const raw = await readFile(builtInPath, 'utf-8')
      builtIn = JSON.parse(raw)
    } catch { /* bundled file missing in dev */ }

    // Load custom templates
    let custom: unknown[] = []
    try {
      const raw = await readFile(templatesPath, 'utf-8')
      custom = JSON.parse(raw)
    } catch { /* no custom templates yet */ }

    return [...builtIn, ...custom]
  })

  ipcMain.handle('templates:save', async (_event, templates: unknown[]) => {
    // Only save custom templates (isBuiltIn === false)
    const custom = (templates as Array<{ isBuiltIn?: boolean }>).filter((t) => !t.isBuiltIn)
    await writeFile(templatesPath, JSON.stringify(custom, null, 2), 'utf-8')
  })

  ipcMain.handle('prompts:load', async () => {
    const builtInPath = join(__dirname, '../../resources/built-in-prompts.json')
    let builtIn: unknown[] = []
    try {
      const raw = await readFile(builtInPath, 'utf-8')
      builtIn = JSON.parse(raw).map((p: Record<string, unknown>) => ({
        ...p,
        createdAt: 0,
        lastUsedAt: 0,
        useCount: 0,
      }))
    } catch { /* bundled file missing in dev */ }

    let custom: unknown[] = []
    try {
      const raw = await readFile(promptsPath, 'utf-8')
      custom = JSON.parse(raw)
    } catch { /* no custom prompts yet */ }

    return [...builtIn, ...custom]
  })

  ipcMain.handle('prompts:save', async (_event, prompts: unknown[]) => {
    const custom = (prompts as Array<{ isBuiltIn?: boolean }>).filter((p) => !p.isBuiltIn)
    await writeFile(promptsPath, JSON.stringify(custom, null, 2), 'utf-8')
  })

  // ─── Workflows ───

  ipcMain.handle('workflow:save', async (_event, projectPath: string, workflowId: string, data: object) => {
    const { saveWorkflow } = await import('./workflow-manager')
    await saveWorkflow(projectPath, workflowId, data)
  })

  ipcMain.handle('workflow:load', async (_event, projectPath: string, workflowId: string) => {
    const { loadWorkflow } = await import('./workflow-manager')
    return loadWorkflow(projectPath, workflowId)
  })

  ipcMain.handle('workflow:list', async (_event, projectPath: string) => {
    const { listWorkflows } = await import('./workflow-manager')
    return listWorkflows(projectPath)
  })

  ipcMain.handle('workflow:delete', async (_event, projectPath: string, workflowId: string) => {
    const { deleteWorkflow } = await import('./workflow-manager')
    await deleteWorkflow(projectPath, workflowId)
  })

  ipcMain.handle('workflow:write-context', async (_event, projectPath: string, workflowId: string, filename: string, content: string) => {
    const { writeContextFile } = await import('./workflow-manager')
    await writeContextFile(projectPath, workflowId, filename, content)
  })

  ipcMain.handle('workflow:read-context', async (_event, projectPath: string, workflowId: string, filename: string) => {
    const { readContextFile } = await import('./workflow-manager')
    return readContextFile(projectPath, workflowId, filename)
  })

  ipcMain.handle('workflow:capture-phase-baseline', async (_event, projectPath: string, workflowId: string, phaseIndex: number, phaseFiles: string[]) => {
    const { capturePhaseBaseline } = await import('./workflow-manager')
    await capturePhaseBaseline(projectPath, workflowId, phaseIndex, phaseFiles)
  })

  ipcMain.handle('workflow:capture-phase-failure', async (_event, projectPath: string, workflowId: string, phaseIndex: number) => {
    const { capturePhaseFailure } = await import('./workflow-manager')
    await capturePhaseFailure(projectPath, workflowId, phaseIndex)
  })

  ipcMain.handle('workflow:archive', async (_event, projectPath: string, workflowId: string) => {
    const { archiveWorkflow } = await import('./workflow-manager')
    await archiveWorkflow(projectPath, workflowId)
  })

  ipcMain.handle('workflow:read-index', async (_event, projectPath: string) => {
    const { readWorkflowIndex } = await import('./workflow-manager')
    return readWorkflowIndex(projectPath)
  })

  ipcMain.handle('workflow:update-index', async (_event, projectPath: string, entry: import('./workflow-manager').WorkflowIndexEntry) => {
    const { updateWorkflowIndex } = await import('./workflow-manager')
    await updateWorkflowIndex(projectPath, entry)
  })

  ipcMain.handle('workflow:remove-from-index', async (_event, projectPath: string, workflowId: string) => {
    const { removeFromWorkflowIndex } = await import('./workflow-manager')
    await removeFromWorkflowIndex(projectPath, workflowId)
  })

  // ─── Skills ───

  ipcMain.handle('skills:load', async (_event, name: string, projectPath?: string) => {
    const { loadSkill } = await import('./skills/skill-loader')
    return loadSkill(name, projectPath)
  })

  ipcMain.handle('skills:load-all', async (_event, projectPath?: string) => {
    const { loadAllSkills } = await import('./skills/skill-loader')
    return loadAllSkills(projectPath)
  })

  // ─── Sub-Agent Spawn Handler ───

  /** Set up a listener on an engine's EventEmitter to handle sub-agent spawn requests */
  function setupSubAgentHandler(engine: SdkEngine, win: BrowserWindow): void {
    engine.events.on('sub-agent-spawn', async (payload: {
      requestId: string
      parentEngineId: string
      config: SubAgentConfig
      depth: number
    }) => {
      try {
        const auth = await resolveAuth()
        const parentEngine = sdkEngines.get(payload.parentEngineId)
        if (!parentEngine) {
          console.error(`[SDK] Sub-agent spawn: parent engine ${payload.parentEngineId} not found`)
          return
        }

        // Access parent engine's config for defaults
        const parentModel = (parentEngine as any).model as string
        const parentCwd = (parentEngine as any).cwd as string
        const parentAllowedTools = (parentEngine as any).allowedTools as string[] | undefined
        const parentPermissionMode = (parentEngine as any).permissionMode as string

        const childEngine = new SdkEngine({
          auth,
          model: payload.config.model || parentModel,
          systemPrompt: payload.config.systemPrompt,
          cwd: parentCwd,
          allowedTools: payload.config.tools || parentAllowedTools,
          maxTurns: payload.config.maxTurns || 10,
          permissionMode: (parentPermissionMode as 'default' | 'acceptEdits' | 'bypassPermissions') || 'default',
        })

        sdkEngines.set(childEngine.id, childEngine)

        // Recursively set up sub-agent handling for nested sub-agents
        setupSubAgentHandler(childEngine, win)

        console.log(`[SDK] Sub-agent spawned: ${childEngine.id} (parent: ${payload.parentEngineId}, depth: ${payload.depth})`)

        // Notify renderer to create a visible card
        if (!win.isDestroyed()) {
          win.webContents.send(`sdk:event:${payload.parentEngineId}`, {
            type: 'sub_agent_spawn',
            subAgent: {
              engineId: childEngine.id,
              parentEngineId: payload.parentEngineId,
              label: payload.config.label || 'Sub-agent',
              icon: payload.config.icon,
              templateId: payload.config.templateId,
              model: payload.config.model,
              tools: payload.config.tools,
              depth: payload.depth,
            },
          } as CardEvent)
        }

        // Run child engine to completion, forwarding all events to the child card
        let resultText = ''
        for await (const event of childEngine.sendMessage(payload.config.prompt)) {
          if (!win.isDestroyed()) {
            win.webContents.send(`sdk:event:${childEngine.id}`, event)
          }
          if (event.type === 'text_delta' && event.text) {
            resultText += event.text
          }
        }

        // Resolve the parent's pending promise with the result
        const usage = childEngine.getUsage()
        parentEngine.resolveSubAgent(payload.requestId, {
          text: resultText,
          engineId: childEngine.id,
          usage,
        })

        console.log(`[SDK] Sub-agent ${childEngine.id} completed (${resultText.length} chars)`)
        // Child engine stays alive — card persists on canvas for review
      } catch (err: unknown) {
        const error = err as Error
        console.error(`[SDK] Sub-agent spawn error:`, error.message)
        const parentEngine = sdkEngines.get(payload.parentEngineId)
        parentEngine?.resolveSubAgent(payload.requestId, {
          text: `Sub-agent error: ${error.message}`,
          engineId: '',
          usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        })
      }
    })
  }

  // ─── SDK Engine ───

  ipcMain.handle('sdk:create', async (_event, config: {
    model: string; systemPrompt?: string; cwd?: string;
    allowedTools?: string[]; permissionMode?: string; maxTurns?: number
  }) => {
    const auth = await resolveAuth()
    const engine = new SdkEngine({
      auth,
      model: config.model,
      systemPrompt: config.systemPrompt,
      cwd: config.cwd,
      allowedTools: config.allowedTools,
      permissionMode: (config.permissionMode as 'default' | 'acceptEdits' | 'bypassPermissions') || 'default',
      maxTurns: config.maxTurns,
    })
    sdkEngines.set(engine.id, engine)
    setupSubAgentHandler(engine, window)
    console.log(`[SDK] Created engine ${engine.id}`)
    return { engineId: engine.id }
  })

  ipcMain.handle('sdk:send-message', async (_event, engineId: string, message: string) => {
    console.log(`[SDK] send-message called for ${engineId}: "${message.substring(0, 100)}"`)
    console.trace('[SDK] send-message call stack')
    const engine = sdkEngines.get(engineId)
    if (!engine) throw new Error(`SDK engine ${engineId} not found`)

    for await (const cardEvent of engine.sendMessage(message)) {
      if (!window.isDestroyed()) {
        window.webContents.send(`sdk:event:${engineId}`, cardEvent)
      }
    }

    return { success: true }
  })

  ipcMain.handle('sdk:abort', async (_event, engineId: string) => {
    sdkEngines.get(engineId)?.abort()
  })

  ipcMain.handle('sdk:destroy', async (_event, engineId: string) => {
    const engine = sdkEngines.get(engineId)
    if (engine) {
      engine.destroy()
      sdkEngines.delete(engineId)
      console.log(`[SDK] Destroyed engine ${engineId}`)
    }
  })

  ipcMain.handle('sdk:test-connection', async () => {
    console.log('[SDK] test-connection called')
    try {
      const auth = await resolveAuth()
      const Anthropic = (await import('@anthropic-ai/sdk')).default
      let client: InstanceType<typeof Anthropic>

      if (auth.type === 'api-key') {
        client = new Anthropic({ apiKey: auth.apiKey })
      } else if (auth.type === 'cli') {
        client = new Anthropic({
          apiKey: auth.accessToken,
        })
      } else {
        // For cloud providers, use the SdkEngine's buildClient logic
        return { success: true, model: 'cloud-provider' }
      }

      const response = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      })
      return { success: true, model: response.model }
    } catch (err: unknown) {
      const error = err as Error
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('sdk:respond-question', async (_event, engineId: string, toolUseId: string, response: string) => {
    const engine = sdkEngines.get(engineId)
    if (!engine) throw new Error(`SDK engine ${engineId} not found`)
    engine.resolveUserQuestion(toolUseId, response)
  })

  ipcMain.handle('sdk:add-permission-rule', async (_event, engineId: string, rule: { toolName: string; pattern?: string; decision: string; description: string }) => {
    const engine = sdkEngines.get(engineId)
    if (engine) {
      (engine as any).ruleStore?.addRule(rule)
    }
  })

  ipcMain.handle('sdk:refresh-mcp', async (_event, engineId: string) => {
    const engine = sdkEngines.get(engineId)
    if (engine) {
      // Re-initialize MCP connections from settings
      await (engine as any).initMcp?.()
    }
  })

  ipcMain.handle('sdk:set-plan-mode', async (_event, engineId: string, enabled: boolean) => {
    const engine = sdkEngines.get(engineId)
    if (engine) engine.setPlanMode(enabled)
  })

  ipcMain.handle('sdk:permission-response', async (_event, engineId: string, toolUseId: string, decision: string, scope?: string) => {
    const engine = sdkEngines.get(engineId)
    if (!engine) throw new Error(`SDK engine ${engineId} not found`)
    engine.resolvePermission(toolUseId, decision, scope)
  })

  ipcMain.handle('sdk:cli-login-status', async () => {
    return getCliLoginStatus()
  })

  ipcMain.handle('sdk:store-secret', (_event, key: string, value: string) => {
    storeSecret(key, value)
    return { success: true }
  })

  // ─── DevTools ───

  ipcMain.handle('devtools:attach', async (_event, browserWebContentsId: number, devtoolsWebContentsId: number) => {
    try {
      const browserWc = webContents.fromId(browserWebContentsId)
      const devtoolsWc = webContents.fromId(devtoolsWebContentsId)
      if (!browserWc || !devtoolsWc) {
        return { success: false, error: 'WebContents not found' }
      }
      browserWc.setDevToolsWebContents(devtoolsWc)
      browserWc.openDevTools({ mode: 'detach' })
      return { success: true }
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('devtools:detach', async (_event, browserWebContentsId: number) => {
    try {
      const browserWc = webContents.fromId(browserWebContentsId)
      if (browserWc?.isDevToolsOpened()) {
        browserWc.closeDevTools()
      }
      return { success: true }
    } catch {
      return { success: false }
    }
  })

  // ─── Cleanup ───

  app.on('before-quit', () => {
    autoSaveManager?.requestSave()
    manager?.stopAll()
    terminalManager?.killAll()
    fileServerManager?.stopAll()
    claudeSettingsManager?.destroy()
    autoSaveManager?.destroy()
    for (const engine of sdkEngines.values()) engine.destroy()
    sdkEngines.clear()
    for (const w of watchers.values()) w.close()
    watchers.clear()
    cleanupDatabaseConnections().catch(() => {})
  })

  window.on('closed', () => {
    manager?.stopAll()
    manager = null
    terminalManager?.killAll()
    terminalManager = null
    fileServerManager?.stopAll()
    fileServerManager = null
    claudeSettingsManager?.destroy()
    claudeSettingsManager = null
    autoSaveManager?.destroy()
    autoSaveManager = null
    for (const engine of sdkEngines.values()) engine.destroy()
    sdkEngines.clear()
    for (const w of watchers.values()) w.close()
    watchers.clear()
    cleanupDatabaseConnections().catch(() => {})
  })
}
