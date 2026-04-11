// ─── Editor Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, EditorSlice, EditorState } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { detectFileInfo } from '../lib/file-detection'
import { incrementCardCounter, getZonePosition, NODE_GAP } from '../lib/position'
import { EditorCard } from '../../components/Card/EditorCard'

registerCardType({
  typeId: 'editorCard',
  component: EditorCard,
  dragHandle: '.drag-handle__editor',
  defaultWidth: 600,
  defaultHeight: 450,
  defaultPosition: { x: 100, y: 100 },
  exists: (state, id) => !!state.editors[id],
  canHide: true,
  storeKey: 'editors',
})

/** When a docked editor is removed, shrink the host card's stored width back down. */
function shrinkHostForDockedEditor(state: OrbiterStore, editor: EditorState | undefined): Record<string, any> {
  if (!editor?.dockedTo) return {}
  const { targetId, width } = editor.dockedTo
  if (state.groups[targetId]) {
    const group = state.groups[targetId]
    const currentW = group.size?.width || 480
    return { groups: { ...state.groups, [targetId]: { ...group, size: { width: Math.max(360, currentW - width), height: group.size?.height || 500 } } } }
  }
  if (state.projects[targetId]) {
    const project = state.projects[targetId]
    const currentW = project.size?.width || 400
    return { projects: { ...state.projects, [targetId]: { ...project, size: { width: Math.max(300, currentW - width), height: project.size?.height || 380 } } } }
  }
  return {}
}

export const createEditorSlice: StateCreator<OrbiterStore, [], [], EditorSlice> = (set, get) => ({
  editors: {},
  activeEditorId: null,

  openFileInEditor: (projectId, filePath, options) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    const { fileName, language, isImage } = detectFileInfo(filePath)
    const isPreview = options?.preview && /\.md$/i.test(filePath)

    const activeEditor = state.activeEditorId ? state.editors[state.activeEditorId] : null
    const existing = (activeEditor && activeEditor.parentProjectId === projectId)
      ? activeEditor
      : Object.values(state.editors).find((e) => e.parentProjectId === projectId)

    if (existing) {
      const tabIdx = existing.tabs.findIndex((t) => t.filePath === filePath && !!t.isPreview === !!isPreview)
      if (tabIdx >= 0) {
        set((state) => ({
          activeEditorId: existing.id,
          editors: {
            ...state.editors,
            [existing.id]: { ...state.editors[existing.id], activeTabIndex: tabIdx }
          }
        }))
      } else {
        set((state) => {
          const editor = state.editors[existing.id]
          const newTabs = [...editor.tabs, { filePath, fileName, isDirty: false, language, isImage, isPreview }]
          return {
            activeEditorId: existing.id,
            editors: {
              ...state.editors,
              [existing.id]: { ...editor, tabs: newTabs, activeTabIndex: newTabs.length - 1 }
            }
          }
        })
      }
      return
    }

    const id = `editor-${incrementCardCounter()}`
    const siblings = Object.values(state.editors)
      .filter((e) => e.parentProjectId === projectId)
    const position = project.position
      ? getZonePosition({
          anchor: project.position,
          anchorSize: { w: 400, h: 380 },
          direction: 'left',
          offset: { x: -(600 + NODE_GAP), y: 0 },
          cardSize: { w: 600, h: 450 },
          siblings,
          siblingDefaultSize: { w: 600, h: 450 },
        })
      : { x: 100, y: 100 }

    const editor: EditorState = {
      id, parentProjectId: projectId,
      tabs: [{ filePath, fileName, isDirty: false, language, isImage, isPreview }],
      activeTabIndex: 0, position,
    }

    set((state) => ({
      activeEditorId: id,
      editors: { ...state.editors, [id]: editor },
      connections: [...state.connections, { source: projectId, target: id, toolUseId: `editor-${id}` }],
    }))
  },

  openFileInNewEditor: (projectId, filePath) => {
    const state = get()
    const project = state.projects[projectId]
    if (!project) return

    const { fileName, language, isImage } = detectFileInfo(filePath)
    const id = `editor-${incrementCardCounter()}`
    const siblings = Object.values(state.editors)
      .filter((e) => e.parentProjectId === projectId)
    const position = project.position
      ? getZonePosition({
          anchor: project.position,
          anchorSize: { w: 400, h: 380 },
          direction: 'left',
          offset: { x: -(600 + NODE_GAP), y: 0 },
          cardSize: { w: 600, h: 450 },
          siblings,
          siblingDefaultSize: { w: 600, h: 450 },
        })
      : { x: 100, y: 100 }

    const editor: EditorState = {
      id, parentProjectId: projectId,
      tabs: [{ filePath, fileName, isDirty: false, language, isImage }],
      activeTabIndex: 0, position,
    }

    set((state) => ({
      activeEditorId: id,
      editors: { ...state.editors, [id]: editor },
      connections: [...state.connections, { source: projectId, target: id, toolUseId: `editor-${id}` }],
    }))
  },

  closeEditorTab: (editorId, tabIndex) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state

      const newTabs = editor.tabs.filter((_, i) => i !== tabIndex)
      if (newTabs.length === 0) {
        const { [editorId]: _, ...rest } = state.editors
        return {
          activeEditorId: state.activeEditorId === editorId ? null : state.activeEditorId,
          editors: rest,
          connections: state.connections.filter((c) => c.source !== editorId && c.target !== editorId),
          ...shrinkHostForDockedEditor(state, editor),
        }
      }

      let newActiveIndex = editor.activeTabIndex
      if (tabIndex < newActiveIndex) newActiveIndex--
      else if (tabIndex === newActiveIndex) newActiveIndex = Math.min(newActiveIndex, newTabs.length - 1)

      return {
        editors: { ...state.editors, [editorId]: { ...editor, tabs: newTabs, activeTabIndex: newActiveIndex } }
      }
    })
  },

  setActiveTab: (editorId, tabIndex) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state
      return {
        activeEditorId: editorId,
        editors: { ...state.editors, [editorId]: { ...editor, activeTabIndex: tabIndex } }
      }
    })
  },

  markEditorDirty: (editorId, filePath, dirty) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state
      const newTabs = editor.tabs.map((t) => t.filePath === filePath ? { ...t, isDirty: dirty } : t)
      return { editors: { ...state.editors, [editorId]: { ...editor, tabs: newTabs } } }
    })
  },

  dismissEditor: (editorId) => {
    set((state) => {
      const { [editorId]: _, ...rest } = state.editors
      const editor = state.editors[editorId]
      const editorFilePaths = editor ? new Set(editor.tabs.map((t) => t.filePath)) : new Set<string>()
      const newFocusTabs = state.focusModeTabs.filter((t) => !t.filePath || !editorFilePaths.has(t.filePath))
      let newFocusActive = state.focusModeActiveTabId
      if (newFocusActive && !newFocusTabs.find((t) => t.id === newFocusActive)) {
        newFocusActive = newFocusTabs[0]?.id || null
      }
      return {
        activeEditorId: state.activeEditorId === editorId ? null : state.activeEditorId,
        editors: rest,
        connections: state.connections.filter((c) => c.source !== editorId && c.target !== editorId),
        focusModeTabs: newFocusTabs,
        focusModeActiveTabId: newFocusActive,
        ...shrinkHostForDockedEditor(state, editor),
      }
    })
  },

  dockEditor: (editorId, targetId, side) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor) return state

      // Undock any existing editor on the same side of this target
      const updates: Record<string, EditorState> = { ...state.editors }
      for (const e of Object.values(updates)) {
        if (e.id !== editorId && e.dockedTo?.targetId === targetId && e.dockedTo.side === side) {
          updates[e.id] = { ...e, dockedTo: undefined }
        }
      }

      // Grow the target's stored size to accommodate the editor panel
      const defaultEditorWidth = 400
      const target = state.groups[targetId] || state.projects[targetId]
      const currentWidth = target?.size?.width || 480
      const newTargetSize = { width: currentWidth + defaultEditorWidth, height: target?.size?.height || 500 }

      const sizeUpdate: Record<string, any> = {}
      if (state.groups[targetId]) {
        sizeUpdate.groups = { ...state.groups, [targetId]: { ...state.groups[targetId], size: newTargetSize } }
      } else if (state.projects[targetId]) {
        sizeUpdate.projects = { ...state.projects, [targetId]: { ...state.projects[targetId], size: newTargetSize } }
      }

      updates[editorId] = {
        ...editor,
        dockedTo: { targetId, side, collapsed: false, width: defaultEditorWidth },
      }

      return { editors: updates, ...sizeUpdate }
    })
  },

  undockEditor: (editorId) => {
    const state = get()
    const editor = state.editors[editorId]
    if (!editor?.dockedTo) return

    const { targetId, side, width } = editor.dockedTo
    const target = state.groups[targetId] || state.projects[targetId]
    const hostPos = target?.position || { x: 200, y: 200 }
    const hostWidth = target?.size?.width || 480

    // Position the editor beside the host
    const newX = side === 'right'
      ? hostPos.x + hostWidth + 20
      : hostPos.x - 620
    const newPos = { x: newX, y: hostPos.y }

    // Shrink the target back
    const currentWidth = target?.size?.width || 480
    const newTargetSize = { width: Math.max(360, currentWidth - width), height: target?.size?.height || 500 }

    const sizeUpdate: Record<string, any> = {}
    if (state.groups[targetId]) {
      sizeUpdate.groups = { ...state.groups, [targetId]: { ...state.groups[targetId], size: newTargetSize } }
    } else if (state.projects[targetId]) {
      sizeUpdate.projects = { ...state.projects, [targetId]: { ...state.projects[targetId], size: newTargetSize } }
    }

    set((s) => ({
      editors: {
        ...s.editors,
        [editorId]: { ...s.editors[editorId], dockedTo: undefined, position: newPos },
      },
      ...sizeUpdate,
    }))
  },

  toggleDockedEditorCollapse: (editorId) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor?.dockedTo) return state
      return {
        editors: {
          ...state.editors,
          [editorId]: {
            ...editor,
            dockedTo: { ...editor.dockedTo, collapsed: !editor.dockedTo.collapsed },
          },
        },
      }
    })
  },

  setDockedEditorWidth: (editorId, width) => {
    set((state) => {
      const editor = state.editors[editorId]
      if (!editor?.dockedTo) return state
      const clamped = Math.max(200, Math.min(800, width))
      return {
        editors: {
          ...state.editors,
          [editorId]: {
            ...editor,
            dockedTo: { ...editor.dockedTo, width: clamped },
          },
        },
      }
    })
  },
})
