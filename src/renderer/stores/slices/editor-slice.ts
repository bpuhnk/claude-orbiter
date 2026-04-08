// ─── Editor Slice ───

import type { StateCreator } from 'zustand'
import type { OrbiterStore, EditorSlice, EditorState } from '../orbiter-store-types'
import { registerCardType } from '../card-registry'
import { detectFileInfo } from '../lib/file-detection'
import { incrementCardCounter } from '../lib/position'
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
    const position = {
      x: (project.position?.x || 100) + 380,
      y: (project.position?.y || 100) + 200
    }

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
    const existingCount = Object.values(state.editors).filter((e) => e.parentProjectId === projectId).length
    const position = {
      x: (project.position?.x || 100) + 380,
      y: (project.position?.y || 100) + 200 + existingCount * 60
    }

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
      }
    })
  },
})
