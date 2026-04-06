import { useEffect, useRef, useState, useCallback } from 'react'
import { monaco, getLanguageFromPath, getCurrentMonacoThemeName } from '../lib/monaco-setup'
import { useSettingsStore } from '../stores/settings-store'
import type { EditorTab } from '../../shared/types'

interface UseMonacoEditorOptions {
  editorId: string
  tabs: EditorTab[]
  activeTabIndex: number
  onDirtyChange: (filePath: string, dirty: boolean) => void
  scale?: number
}

interface CursorPosition {
  line: number
  column: number
}

// Module-level model reference counting
const modelRefCounts = new Map<string, number>()

function getModelUri(filePath: string): monaco.Uri {
  return monaco.Uri.file(filePath)
}

export function incRef(filePath: string): void {
  modelRefCounts.set(filePath, (modelRefCounts.get(filePath) || 0) + 1)
}

export function decRef(filePath: string): void {
  const count = (modelRefCounts.get(filePath) || 1) - 1
  if (count <= 0) {
    modelRefCounts.delete(filePath)
    const uri = getModelUri(filePath)
    const model = monaco.editor.getModel(uri)
    if (model) model.dispose()
  } else {
    modelRefCounts.set(filePath, count)
  }
}

// Tracks file paths we just saved — suppress external change events for these
const recentlySaved = new Set<string>()

// Parse unified diff output into hunk info for gutter decorations
interface DiffHunk {
  startLine: number
  endLine: number
  type: 'add' | 'modify' | 'delete'
}

function parseDiffHunks(diff: string): DiffHunk[] {
  const hunks: DiffHunk[] = []
  const hunkRegex = /@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/g
  let match: RegExpExecArray | null

  while ((match = hunkRegex.exec(diff)) !== null) {
    const oldCount = parseInt(match[2] ?? '1')
    const newStart = parseInt(match[3])
    const newCount = parseInt(match[4] ?? '1')

    if (oldCount === 0 && newCount > 0) {
      hunks.push({ startLine: newStart, endLine: newStart + newCount - 1, type: 'add' })
    } else if (newCount === 0 && oldCount > 0) {
      hunks.push({ startLine: newStart > 0 ? newStart : 1, endLine: newStart > 0 ? newStart : 1, type: 'delete' })
    } else {
      hunks.push({ startLine: newStart, endLine: newStart + newCount - 1, type: 'modify' })
    }
  }

  return hunks
}

// Saved content snapshots and view states persist across editor instances
const savedContentStore = new Map<string, string>()
const viewStateStore = new Map<string, monaco.editor.ICodeEditorViewState | null>()

export function useMonacoEditor(options: UseMonacoEditorOptions) {
  const { editorId, tabs, activeTabIndex, onDirtyChange, scale = 1 } = options
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const contentChangeDisposableRef = useRef<monaco.IDisposable | null>(null)
  const trackedFilesRef = useRef<Set<string>>(new Set())
  const activeFileRef = useRef<string | null>(null)
  const [cursorPosition, setCursorPosition] = useState<CursorPosition>({ line: 1, column: 1 })
  const [conflictFile, setConflictFile] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const scaleRef = useRef(scale)
  useEffect(() => { scaleRef.current = scale }, [scale])

  const activeTab = tabs[activeTabIndex] || null
  const activeFilePath = activeTab?.filePath || null

  // Single effect: create editor on mount, load/switch models when activeFilePath changes
  useEffect(() => {
    if (!containerRef.current) return

    let editor = editorRef.current
    let resizeObserver: ResizeObserver | null = null

    // Create editor if it doesn't exist yet
    if (!editor) {
      const editorSettings = useSettingsStore.getState().editor
      editor = monaco.editor.create(containerRef.current, {
        theme: getCurrentMonacoThemeName(),
        minimap: { enabled: editorSettings.minimap, scale: 1 },
        fontSize: Math.round(editorSettings.fontSize * scale),
        fontFamily: editorSettings.fontFamily,
        fontLigatures: true,
        scrollBeyondLastLine: false,
        automaticLayout: false,
        tabSize: editorSettings.tabSize,
        wordWrap: editorSettings.wordWrap ? 'on' : 'off',
        lineNumbers: 'on',
        renderWhitespace: 'selection',
        bracketPairColorization: { enabled: true },
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        padding: { top: 8 },
        overviewRulerBorder: false,
        scrollbar: {
          verticalScrollbarSize: 8,
          horizontalScrollbarSize: 8,
        },
      })

      editorRef.current = editor

      // Cursor position tracking
      editor.onDidChangeCursorPosition((e) => {
        setCursorPosition({ line: e.position.lineNumber, column: e.position.column })
      })

      // Ctrl+S save keybinding
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        const model = editorRef.current?.getModel()
        if (!model) return
        const filePath = model.uri.path
        const content = model.getValue()

        recentlySaved.add(filePath)
        setTimeout(() => recentlySaved.delete(filePath), 1500)

        window.api.writeFile(filePath, content).then((result) => {
          if (result.success) {
            savedContentStore.set(filePath, content)
            onDirtyChange(filePath, false)
            if (editorRef.current) updateGitDiff(filePath, editorRef.current)
            setSavedFlash(true)
            setTimeout(() => setSavedFlash(false), 1500)
          }
        })
      })

      // ResizeObserver for auto-layout
      resizeObserver = new ResizeObserver(() => {
        editorRef.current?.layout()
      })
      resizeObserver.observe(containerRef.current)

      // Subscribe to settings changes and update editor options live
      const unsubSettings = useSettingsStore.subscribe((state) => {
        const ed = editorRef.current
        if (!ed) return
        ed.updateOptions({
          fontSize: Math.round(state.editor.fontSize * scaleRef.current),
          fontFamily: state.editor.fontFamily,
          tabSize: state.editor.tabSize,
          wordWrap: state.editor.wordWrap ? 'on' : 'off',
          minimap: { enabled: state.editor.minimap },
        })
      })
      // Store unsub for cleanup
      ;(editor as unknown as Record<string, unknown>)._settingsUnsub = unsubSettings
    }

    // Load the active file's model (skip image tabs — they don't use Monaco)
    if (!activeFilePath || activeTab?.isImage) return

    // Save view state from the previous file
    const prevFile = activeFileRef.current
    if (prevFile && prevFile !== activeFilePath) {
      const currentModel = editor.getModel()
      if (currentModel) {
        viewStateStore.set(prevFile, editor.saveViewState())
      }
    }
    activeFileRef.current = activeFilePath

    // Dispose previous content change listener
    contentChangeDisposableRef.current?.dispose()
    contentChangeDisposableRef.current = null

    let cancelled = false

    const loadModel = async () => {
      const uri = getModelUri(activeFilePath)
      let model = monaco.editor.getModel(uri)

      if (!model) {
        // Load file content from disk
        const result = await window.api.readFile(activeFilePath)
        if (cancelled) return

        if (!result.success || result.content == null) {
          model = monaco.editor.createModel(
            `// Error: Could not read file\n// ${result.error || 'Unknown error'}`,
            'plaintext',
            uri
          )
        } else {
          const language = getLanguageFromPath(activeFilePath)
          model = monaco.editor.createModel(result.content, language, uri)
          savedContentStore.set(activeFilePath, result.content)
        }

        if (!trackedFilesRef.current.has(activeFilePath)) {
          trackedFilesRef.current.add(activeFilePath)
          incRef(activeFilePath)
        }
      } else if (!trackedFilesRef.current.has(activeFilePath)) {
        trackedFilesRef.current.add(activeFilePath)
        incRef(activeFilePath)
      }

      if (cancelled || !editorRef.current) return

      editorRef.current.setModel(model)

      // Restore view state if we had one
      const viewState = viewStateStore.get(activeFilePath)
      if (viewState) {
        editorRef.current.restoreViewState(viewState)
      }

      // Force layout after setting model
      editorRef.current.layout()

      // Wire up dirty tracking for this model
      const currentOnDirtyChange = onDirtyChange
      const currentFilePath = activeFilePath
      contentChangeDisposableRef.current = model.onDidChangeContent(() => {
        const currentContent = model!.getValue()
        const saved = savedContentStore.get(currentFilePath) ?? ''
        const isDirty = currentContent !== saved
        currentOnDirtyChange(currentFilePath, isDirty)
      })

      // Load git diff decorations
      updateGitDiff(activeFilePath, editorRef.current)
    }

    loadModel()

    return () => {
      cancelled = true
      // Only clean up the editor itself when the component unmounts (not on tab switch)
      // We detect unmount by checking if activeFilePath became null due to no tabs
    }
  }, [activeFilePath]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup editor on unmount
  useEffect(() => {
    return () => {
      // Save view state for current file before disposing
      if (editorRef.current && activeFileRef.current) {
        viewStateStore.set(activeFileRef.current, editorRef.current.saveViewState())
      }

      contentChangeDisposableRef.current?.dispose()
      editorRef.current?.dispose()
      editorRef.current = null

      for (const fp of trackedFilesRef.current) {
        decRef(fp)
      }
      trackedFilesRef.current.clear()
    }
  }, [])

  // Update Monaco font size when card scale changes (A+/A-)
  useEffect(() => {
    const ed = editorRef.current
    if (!ed) return
    const baseFontSize = useSettingsStore.getState().editor.fontSize
    ed.updateOptions({ fontSize: Math.round(baseFontSize * scale) })
  }, [scale])

  // File watching for external changes
  useEffect(() => {
    const unsub = window.api.onFsChange((event) => {
      if (event.type !== 'change') return

      const changedPath = event.path
      const tab = tabs.find((t) => t.filePath === changedPath)
      if (!tab) return
      if (recentlySaved.has(changedPath)) return

      window.api.readFile(changedPath).then((result) => {
        if (!result.success || result.content == null) return

        const uri = getModelUri(changedPath)
        const model = monaco.editor.getModel(uri)
        if (!model) return

        if (tab.isDirty) {
          setConflictFile(changedPath)
        } else {
          model.setValue(result.content)
          savedContentStore.set(changedPath, result.content)
          if (editorRef.current && changedPath === activeFileRef.current) {
            updateGitDiff(changedPath, editorRef.current)
          }
        }
      })
    })

    return unsub
  }, [tabs])

  const resolveConflict = useCallback((action: 'reload' | 'keep') => {
    if (!conflictFile) return

    if (action === 'reload') {
      window.api.readFile(conflictFile).then((result) => {
        if (!result.success || result.content == null) return
        const uri = getModelUri(conflictFile)
        const model = monaco.editor.getModel(uri)
        if (model) {
          model.setValue(result.content)
          savedContentStore.set(conflictFile, result.content)
          onDirtyChange(conflictFile, false)
        }
      })
    }

    setConflictFile(null)
  }, [conflictFile, onDirtyChange])

  return { containerRef, cursorPosition, conflictFile, resolveConflict, savedFlash }
}

function updateGitDiff(filePath: string, editor: monaco.editor.IStandaloneCodeEditor): void {
  window.api.gitDiffFile(filePath).then((result) => {
    const model = editor.getModel()
    if (!model) return

    // Get existing git decorations to replace
    const existingIds = model.getAllDecorations().filter(d =>
      d.options.linesDecorationsClassName?.startsWith('git-gutter-')
    ).map(d => d.id)

    if (!result.success || !result.diff) {
      if (existingIds.length > 0) editor.deltaDecorations(existingIds, [])
      return
    }

    const hunks = parseDiffHunks(result.diff)

    const newDecorations: monaco.editor.IModelDeltaDecoration[] = hunks.map((hunk) => ({
      range: new monaco.Range(hunk.startLine, 1, hunk.endLine, 1),
      options: {
        isWholeLine: true,
        linesDecorationsClassName: `git-gutter-${hunk.type}`,
        overviewRuler: {
          color: hunk.type === 'add' ? '#4ecca3' : hunk.type === 'modify' ? '#f0c040' : '#e94560',
          position: monaco.editor.OverviewRulerLane.Left,
        },
      },
    }))

    editor.deltaDecorations(existingIds, newDecorations)
  })
}
