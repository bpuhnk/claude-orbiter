// ─── Project Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, ProjectSlice, ProjectState, CreateProjectConfig } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { getRightmostEdge, NODE_GAP, incrementCardCounter } from '../lib/position'
import { collectChildren } from '../lib/graph-utils'
import { pendingSubAgentEvents } from '../lib/event-processor'
import { ProjectCard } from '../../components/Card/ProjectCard'

registerCardType({
  typeId: 'projectCard',
  component: ProjectCard,
  dragHandle: '.drag-handle__project',
  defaultWidth: 400, defaultHeight: 380,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.projects[id],
  storeKey: 'projects',
  groupCategory: 'workspace',
})

export const createProjectSlice: StateCreator<OrbiterStore, [], [], ProjectSlice> = (set, get) => ({
  projects: {},

  openProject: (dirPath, model, permissionMode, prompt) => {
    const projectId = `project-${incrementCardCounter()}`
    const dirName = dirPath.split('/').filter(Boolean).pop() || dirPath

    const currentState = get()
    const edge = getRightmostEdge(currentState)
    const position = edge
      ? { x: edge.x + NODE_GAP, y: edge.y }
      : { x: 100, y: 100 }

    const project: ProjectState = { id: projectId, name: dirName, path: dirPath, model, position }

    set((state) => ({
      projects: { ...state.projects, [projectId]: project }
    }))

    // Auto-create quick commands and group them with the project
    get().openQuickCommands(projectId)
    const qcId = Object.values(get().quickCommands).find((qc) => qc.parentProjectId === projectId)?.id
    if (qcId) {
      get().createGroup(projectId, qcId)
    }

    window.api.spawnClaude({
      cwd: dirPath, model, permissionMode, parentCardId: projectId, prompt,
    })
  },

  createProject: async (config) => {
    const projectPath = `${config.destination}/${config.name}`

    const mkdirResult = await window.api.createFolder(projectPath)
    if (!mkdirResult.success) {
      throw new Error(mkdirResult.error || 'Failed to create project directory')
    }

    const { PROJECT_TEMPLATES } = await import('../../lib/project-templates')
    const template = PROJECT_TEMPLATES.find((t) => t.id === config.templateId)
    if (template) {
      const pm = config.packageManager as any
      const files = template.files(pm)
      for (const file of files) {
        const content = file.path === 'package.json'
          ? file.content.replace(/"name": "my-app"/, `"name": "${config.name}"`)
          : file.content
        await window.api.writeFile(`${projectPath}/${file.path}`, content)
      }
      for (const cmd of template.commands) {
        await window.api.writeFile(`${projectPath}/.orbiter/commands/${cmd.name}.sh`, cmd.command(pm))
      }
    }

    if (config.gitInit) {
      await window.api.gitInit(projectPath)
    }

    let prompt = config.initialPrompt
    if (!prompt && template && config.templateId !== 'empty') {
      prompt = `I just created this ${template.label} project called "${config.name}". Read the project files and create a CLAUDE.md with project context. Then briefly introduce yourself and what you can help with.`
    }

    get().openProject(projectPath, config.model, config.permissionMode, prompt)

    await new Promise((r) => setTimeout(r, 100))
    const state = get()
    const projectId = Object.values(state.projects).find((p) => p.path === projectPath)?.id
    if (!projectId) return

    if (template && template.commands.length > 0) {
      get().openQuickCommands(projectId)
    }

    if (config.spawnTerminal) {
      get().openTerminal(projectPath, projectId)
    }
  },

  dismissProject: (projectId) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    if (state.focusModeProjectId === projectId) {
      get().exitFocusMode()
    }

    const removedIds = collectChildren(state.connections, projectId, state.cards)

    // If the project is in a group, cascade all group members
    const newGroups = { ...state.groups }
    for (const [gid, group] of Object.entries(newGroups)) {
      if (group.tabs.some((t) => t.cardId === projectId)) {
        // Add all group member card IDs to the removal set
        for (const tab of group.tabs) removedIds.add(tab.cardId)
        delete newGroups[gid]
      }
    }

    // Kill running Claude processes
    for (const id of removedIds) {
      const card = state.cards[id]
      if (card && card.processId && (card.status === 'running' || card.status === 'spawning')) {
        window.api.stopClaude(card.processId)
      }
    }

    // Kill running terminal PTYs
    for (const id of removedIds) {
      const terminal = state.terminals[id]
      if (terminal && terminal.status === 'running' && terminal.ptyId) {
        window.api.killTerminal(terminal.ptyId)
      }
    }

    // Stop file servers for associated browsers
    for (const id of removedIds) {
      const browser = state.browsers[id]
      if (browser?.fileServerId) {
        window.api.stopFileServer(browser.fileServerId).catch(() => {})
      }
    }

    // Dismiss orchestrators linked to this project (handles brain, watchers, child orchestrators, processes)
    for (const orch of Object.values(state.orchestrators)) {
      if (orch.projectId === projectId || removedIds.has(orch.id)) {
        get().dismissOrchestrator(orch.id)
      }
    }

    window.api.unwatchDirectory(project.path)

    // Clean up pending sub-agent event buffer
    for (const card of Object.values(state.cards)) {
      if (removedIds.has(card.id) && card.parentToolUseId) {
        pendingSubAgentEvents.delete(card.parentToolUseId)
      }
    }

    set((state) => {
      const newCards = { ...state.cards }
      const newTerminals = { ...state.terminals }
      const newEditors = { ...state.editors }
      const newQuickCommands = { ...state.quickCommands }
      const newBrowsers = { ...state.browsers }
      const newDatabases = { ...state.databases }
      const newQueryCards = { ...state.queryCards }
      const newTableCards = { ...state.tableCards }
      const { [projectId]: _, ...newProjects } = state.projects

      for (const id of removedIds) {
        delete newCards[id]
        delete newTerminals[id]
        delete newEditors[id]
        delete newQuickCommands[id]
        delete newBrowsers[id]
        delete newDatabases[id]
        delete newQueryCards[id]
        delete newTableCards[id]
      }

      const newConnections = state.connections.filter(
        (c) => !removedIds.has(c.source) && !removedIds.has(c.target)
      )

      const removedEditorPaths = new Set<string>()
      for (const id of removedIds) {
        const editor = state.editors[id]
        if (editor) {
          for (const tab of editor.tabs) removedEditorPaths.add(tab.filePath)
        }
      }
      const newFocusTabs = state.focusModeTabs.filter((t) => !t.filePath || !removedEditorPaths.has(t.filePath))
      let newFocusActive = state.focusModeActiveTabId
      if (newFocusActive && !newFocusTabs.find((t) => t.id === newFocusActive)) {
        newFocusActive = newFocusTabs[0]?.id || null
      }

      const newBottomTabs = state.focusModeBottomTabs.filter((t) => !removedIds.has(t.cardId))
      let newBottomActive = state.focusModeActiveBottomTabId
      if (newBottomActive && !newBottomTabs.find((t) => t.id === newBottomActive)) {
        newBottomActive = newBottomTabs[0]?.id || null
      }

      // Clean up groups that lost members
      const finalGroups = { ...newGroups }
      for (const [gid, group] of Object.entries(finalGroups)) {
        const remaining = group.tabs.filter((t) => !removedIds.has(t.cardId))
        if (remaining.length < 2) {
          delete finalGroups[gid]
        } else if (remaining.length !== group.tabs.length) {
          finalGroups[gid] = { ...group, tabs: remaining, activeTabIndex: Math.min(group.activeTabIndex, remaining.length - 1) }
        }
      }

      // Clean up plan queue state for this project
      const { [projectId]: _pq, ...remainingQueues } = state.planQueues
      const queueCardId = `plan-queue-${projectId}`
      const { [queueCardId]: _qc, ...remainingQueueCards } = state.planQueueCards

      return {
        projects: newProjects, cards: newCards, terminals: newTerminals,
        editors: newEditors, quickCommands: newQuickCommands, browsers: newBrowsers,
        databases: newDatabases, queryCards: newQueryCards, tableCards: newTableCards,
        connections: newConnections, groups: finalGroups,
        planQueues: remainingQueues, planQueueCards: remainingQueueCards,
        selectedCardId: removedIds.has(state.selectedCardId || '') ? null : state.selectedCardId,
        activeEditorId: removedIds.has(state.activeEditorId || '') ? null : state.activeEditorId,
        focusModeTabs: newFocusTabs, focusModeActiveTabId: newFocusActive,
        focusModeBottomTabs: newBottomTabs, focusModeActiveBottomTabId: newBottomActive,
      }
    })
  },

  dockProject: (projectId) => {
    const state = get()
    if (state.focusModeProjectId) return
    const project = state.projects[projectId]
    if (!project || project.docked) return

    const childIds = new Set<string>()
    const walk = (parentId: string) => {
      for (const conn of state.connections) {
        if (conn.source === parentId && !childIds.has(conn.target)) {
          childIds.add(conn.target)
          walk(conn.target)
        }
      }
    }
    walk(projectId)

    const px = (project.position?.x || 100) + 160
    const py = (project.position?.y || 100) + 190

    const offsets: Record<string, { x: number; y: number }> = {}
    for (const childId of childIds) {
      const child = state.cards[childId] || state.terminals[childId] || state.editors[childId]
        || state.quickCommands[childId] || state.browsers[childId]
      if (child?.position) {
        offsets[childId] = { x: child.position.x - px, y: child.position.y - py }
      }
    }

    set((state) => ({
      projects: {
        ...state.projects,
        [projectId]: { ...state.projects[projectId], docked: true, dockedChildOffsets: offsets }
      }
    }))
  },

  undockProject: (projectId) => {
    const state = get()
    if (state.focusModeProjectId) return
    const project = state.projects[projectId]
    if (!project || !project.docked) return

    const offsets = project.dockedChildOffsets || {}
    const px = (project.position?.x || 100) + 160
    const py = (project.position?.y || 100) + 190

    set((state) => {
      const newCards = { ...state.cards }
      const newTerminals = { ...state.terminals }
      const newEditors = { ...state.editors }
      const newQuickCommands = { ...state.quickCommands }
      const newBrowsers = { ...state.browsers }

      for (const [childId, offset] of Object.entries(offsets)) {
        const pos = { x: px + offset.x, y: py + offset.y }
        if (newCards[childId]) newCards[childId] = { ...newCards[childId], position: pos }
        if (newTerminals[childId]) newTerminals[childId] = { ...newTerminals[childId], position: pos }
        if (newEditors[childId]) newEditors[childId] = { ...newEditors[childId], position: pos }
        if (newQuickCommands[childId]) newQuickCommands[childId] = { ...newQuickCommands[childId], position: pos }
        if (newBrowsers[childId]) newBrowsers[childId] = { ...newBrowsers[childId], position: pos }
      }

      return {
        projects: {
          ...state.projects,
          [projectId]: { ...state.projects[projectId], docked: false, dockedChildOffsets: undefined }
        },
        cards: newCards, terminals: newTerminals, editors: newEditors,
        quickCommands: newQuickCommands, browsers: newBrowsers,
      }
    })
  },

  dockAll: () => {
    const state = get()
    if (state.focusModeProjectId) return
    for (const project of Object.values(state.projects)) {
      if (!project.docked && !project.isTutorial) get().dockProject(project.id)
    }
  },

  undockAll: () => {
    const state = get()
    if (state.focusModeProjectId) return
    for (const project of Object.values(state.projects)) {
      if (project.docked) get().undockProject(project.id)
    }
  },

  setProjectExportPath: (projectId, exportPath) => {
    set((state) => {
      const project = state.projects[projectId]
      if (!project) return state
      return {
        projects: {
          ...state.projects,
          [projectId]: { ...project, exportPath },
        },
      }
    })
  },
})
