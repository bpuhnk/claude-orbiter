import { useCallback, useMemo, useState, useEffect, useRef, useReducer } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  type Node,
  type Edge,
  type NodeChange,
  type Connection,
  applyNodeChanges
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { ClaudeCard } from '../Card/ClaudeCard'
import { ProjectCard } from '../Card/ProjectCard'
import { TerminalCard } from '../Card/TerminalCard'
import { QuickCommandsCard } from '../Card/QuickCommandsCard'
import { EditorCard } from '../Card/EditorCard'
import { BrowserCard } from '../Card/BrowserCard'
import { DevToolsCard } from '../Card/DevToolsCard'
import { DatabaseCard } from '../Card/DatabaseCard'
import { QueryCard } from '../Card/QueryCard'
import { TableCard } from '../Card/TableCard'
import { createSafeNode } from '../Card/SafeNode'
import { TutorialCanvasController } from '../Tutorial/TutorialOverlay'
import { HandoffEdge, HandoffArrowMarker } from '../Canvas/HandoffEdge'
import { HandoffSetupDialog } from '../Canvas/HandoffSetupDialog'
import { usePipelineStore } from '../../stores/pipeline-store'

// Wrap all card types with SafeNode to prevent hooks violations on deletion
const nodeTypes = {
  claudeCard: createSafeNode(ClaudeCard, (s, id) => !!s.cards[id]),
  projectCard: createSafeNode(ProjectCard, (s, id) => !!s.projects[id]),
  terminalCard: createSafeNode(TerminalCard, (s, id) => !!s.terminals[id]),
  quickCommandsCard: createSafeNode(QuickCommandsCard, (s, id) => !!s.quickCommands[id]),
  editorCard: createSafeNode(EditorCard, (s, id) => !!s.editors[id]),
  browserCard: createSafeNode(BrowserCard, (s, id) => !!s.browsers[id]),
  devToolsCard: createSafeNode(DevToolsCard, (s, id) => !!s.devtools[id]),
  databaseCard: createSafeNode(DatabaseCard, (s, id) => !!s.databases[id]),
  queryCard: createSafeNode(QueryCard, (s, id) => !!s.queryCards[id]),
  tableCard: createSafeNode(TableCard, (s, id) => !!s.tableCards[id]),
}
const edgeTypes = { handoff: HandoffEdge }

// Approximate card dimensions for center-point calculation
const NODE_WIDTHS: Record<string, number> = { claudeCard: 380, projectCard: 400, terminalCard: 480, quickCommandsCard: 300, editorCard: 600, browserCard: 640, devToolsCard: 700, databaseCard: 320, queryCard: 600, tableCard: 700 }
const NODE_HEIGHTS: Record<string, number> = { claudeCard: 400, projectCard: 380, terminalCard: 320, quickCommandsCard: 320, editorCard: 450, browserCard: 480, devToolsCard: 500, databaseCard: 420, queryCard: 500, tableCard: 500 }

function getHandlePair(
  sourceNode: Node | undefined,
  targetNode: Node | undefined
): { sourceHandle: string; targetHandle: string } {
  if (!sourceNode || !targetNode) {
    return { sourceHandle: 'bottom', targetHandle: 'top' }
  }

  const sw = NODE_WIDTHS[sourceNode.type || ''] || 380
  const sh = NODE_HEIGHTS[sourceNode.type || ''] || 400
  const tw = NODE_WIDTHS[targetNode.type || ''] || 380
  const th = NODE_HEIGHTS[targetNode.type || ''] || 400

  // Center points
  const sx = sourceNode.position.x + sw / 2
  const sy = sourceNode.position.y + sh / 2
  const tx = targetNode.position.x + tw / 2
  const ty = targetNode.position.y + th / 2

  const dx = tx - sx
  const dy = ty - sy

  // Pick the dominant axis
  if (Math.abs(dx) > Math.abs(dy)) {
    // Horizontal: source right -> target left, or source left -> target right
    if (dx > 0) {
      return { sourceHandle: 'right-source', targetHandle: 'left' }
    } else {
      return { sourceHandle: 'left-source', targetHandle: 'right' }
    }
  } else {
    // Vertical: source bottom -> target top, or source top -> target bottom
    if (dy > 0) {
      return { sourceHandle: 'bottom', targetHandle: 'top' }
    } else {
      return { sourceHandle: 'top-source', targetHandle: 'bottom-target' }
    }
  }
}

function buildNodes(
  cards: Record<string, { id: string; position?: { x: number; y: number } }>,
  projects: Record<string, { id: string; position?: { x: number; y: number }; docked?: boolean }>,
  terminals: Record<string, { id: string; position?: { x: number; y: number } }>,
  quickCommands: Record<string, { id: string; position?: { x: number; y: number } }>,
  editors: Record<string, { id: string; position?: { x: number; y: number } }>,
  browsers: Record<string, { id: string; position?: { x: number; y: number } }>,
  devtools: Record<string, { id: string; position?: { x: number; y: number } }>,
  databases: Record<string, { id: string; position?: { x: number; y: number } }>,
  queryCardEntries: Record<string, { id: string; position?: { x: number; y: number } }>,
  tableCardEntries: Record<string, { id: string; position?: { x: number; y: number } }>,
  dockedChildIds?: Set<string>
): Node[] {
  const isHidden = (id: string) => dockedChildIds?.has(id) || false

  const cardNodes = Object.values(cards).map((card, i) => ({
    id: card.id,
    type: 'claudeCard',
    position: card.position || { x: 100 + i * 420, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__claude',
    hidden: isHidden(card.id)
  }))

  const projectNodes = Object.values(projects).map((project) => ({
    id: project.id,
    type: 'projectCard',
    position: project.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__project'
  }))

  const terminalNodes = Object.values(terminals).map((terminal) => ({
    id: terminal.id,
    type: 'terminalCard',
    position: terminal.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__terminal',
    hidden: isHidden(terminal.id)
  }))

  const quickCommandNodes = Object.values(quickCommands).map((qc) => ({
    id: qc.id,
    type: 'quickCommandsCard',
    position: qc.position || { x: 50, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__quickcmds',
    hidden: isHidden(qc.id)
  }))

  const editorNodes = Object.values(editors).map((editor) => ({
    id: editor.id,
    type: 'editorCard',
    position: editor.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__editor',
    hidden: isHidden(editor.id)
  }))

  const browserNodes = Object.values(browsers).map((browser) => ({
    id: browser.id,
    type: 'browserCard',
    position: browser.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__browser',
    hidden: isHidden(browser.id)
  }))

  const devtoolsNodes = Object.values(devtools).map((dt) => ({
    id: dt.id,
    type: 'devToolsCard',
    position: dt.position || { x: 800, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__devtools',
  }))

  const databaseNodes = Object.values(databases).map((db) => ({
    id: db.id,
    type: 'databaseCard',
    position: db.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__database',
  }))

  const queryCardNodes = Object.values(queryCardEntries).map((qc) => ({
    id: qc.id,
    type: 'queryCard',
    position: qc.position || { x: 500, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__queryCard',
  }))

  const tableCardNodes = Object.values(tableCardEntries).map((tc) => ({
    id: tc.id,
    type: 'tableCard',
    position: tc.position || { x: 500, y: 300 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__tableCard',
  }))

  return [...projectNodes, ...cardNodes, ...terminalNodes, ...quickCommandNodes, ...editorNodes, ...browserNodes, ...devtoolsNodes, ...databaseNodes, ...queryCardNodes, ...tableCardNodes]
}

// Extract only structural data the canvas needs — avoids re-render on streamingText/messages changes
type NodeLayout = { id: string; position?: { x: number; y: number } }

function useCardLayouts(): Record<string, NodeLayout> {
  const ref = useRef<Record<string, NodeLayout>>({})
  const [, forceRender] = useReducer((x: number) => x + 1, 0)

  useEffect(() => {
    return useOrbiterStore.subscribe((state) => {
      const cards = state.cards
      let changed = false

      // Check if any card was added, removed, or moved
      const ids = Object.keys(cards)
      const prevIds = Object.keys(ref.current)

      if (ids.length !== prevIds.length) {
        changed = true
      } else {
        for (const id of ids) {
          const prev = ref.current[id]
          const curr = cards[id]
          if (!prev || prev.position?.x !== curr.position?.x || prev.position?.y !== curr.position?.y) {
            changed = true
            break
          }
        }
      }

      if (changed) {
        const next: Record<string, NodeLayout> = {}
        for (const [id, card] of Object.entries(cards)) {
          next[id] = { id, position: card.position }
        }
        ref.current = next
        forceRender()
      }
    })
  }, [])

  return ref.current
}

function HandleContextMenu({ cardId, position, onConnect, onNewAgent, onClose }: {
  cardId: string
  position: { x: number; y: number }
  onConnect: (targetCardId: string) => void
  onNewAgent: () => void
  onClose: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const cards = useOrbiterStore((s) => s.cards)
  const existingConnections = usePipelineStore((s) => s.connections)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  // Available agent cards (not self, not sub-agents)
  const targets = Object.values(cards).filter(
    (c) => c.id !== cardId && !c.parentCardId
  )
  const connectedIds = new Set(
    existingConnections
      .filter((c) => c.sourceCardId === cardId)
      .map((c) => c.targetCardId)
  )

  const menuWidth = 200
  const menuHeight = 200
  const x = Math.min(position.x, window.innerWidth - menuWidth - 8)
  const y = Math.min(position.y, window.innerHeight - menuHeight - 8)

  return (
    <div
      ref={menuRef}
      className="fixed z-[90] rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden"
      style={{ left: x, top: y, minWidth: menuWidth }}
    >
      <div className="px-3 py-1.5 text-[10px] text-theme-muted border-b border-border-subtle">
        Connect to...
      </div>
      <div className="max-h-[200px] overflow-y-auto">
        {targets.map((card) => (
          <button
            key={card.id}
            onClick={() => onConnect(card.id)}
            className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border transition flex items-center gap-2"
          >
            <span className="text-[10px]">{card.icon || '\u25cf'}</span>
            <span className="truncate">{card.label}</span>
            {connectedIds.has(card.id) && (
              <span className="ml-auto text-[8px] text-accent">connected</span>
            )}
          </button>
        ))}
        {targets.length === 0 && (
          <div className="px-3 py-2 text-[10px] text-theme-muted">No other cards on canvas</div>
        )}
      </div>
      <button
        onClick={onNewAgent}
        className="w-full px-3 py-1.5 text-left text-xs text-accent hover:bg-border transition border-t border-border-subtle"
      >
        + New Agent Card...
      </button>
    </div>
  )
}

function EdgeContextMenu({ connectionId, position, onEdit, onRemove, onClose }: {
  connectionId: string
  position: { x: number; y: number }
  onEdit: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const connection = usePipelineStore((s) => s.connections.find((c) => c.id === connectionId))

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  // Clamp position so menu stays on screen
  const menuWidth = 180
  const menuHeight = 120
  const x = Math.min(position.x, window.innerWidth - menuWidth - 8)
  const y = Math.min(position.y, window.innerHeight - menuHeight - 8)

  return (
    <div
      ref={menuRef}
      className="fixed z-[90] rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden"
      style={{ left: x, top: y, minWidth: menuWidth }}
    >
      <div className="px-3 py-1.5 text-[10px] text-theme-muted border-b border-border-subtle">
        Pipeline: {connection?.mode || 'unknown'}
      </div>
      <button
        onClick={onEdit}
        className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border transition"
      >
        Edit connection...
      </button>
      <button
        onClick={onRemove}
        className="w-full px-3 py-1.5 text-left text-xs text-status-error hover:bg-border transition"
      >
        Remove connection
      </button>
    </div>
  )
}

function CanvasInner() {
  const cards = useCardLayouts()
  const projects = useOrbiterStore((s) => s.projects)
  const terminals = useOrbiterStore((s) => s.terminals)
  const quickCommands = useOrbiterStore((s) => s.quickCommands)
  const editors = useOrbiterStore((s) => s.editors)
  const browsers = useOrbiterStore((s) => s.browsers)
  const devtools = useOrbiterStore((s) => s.devtools)
  const databases = useOrbiterStore((s) => s.databases)
  const queryCardEntries = useOrbiterStore((s) => s.queryCards)
  const tableCardEntries = useOrbiterStore((s) => s.tableCards)
  const connections = useOrbiterStore((s) => s.connections)
  const focusNodeId = useOrbiterStore((s) => s.focusNodeId)
  const zoomToNodeId = useOrbiterStore((s) => s.zoomToNodeId)
  const canvasFilter = useOrbiterStore((s) => s.canvasFilter)
  const setCanvasFilter = useOrbiterStore((s) => s.setCanvasFilter)
  const pipelineConnections = usePipelineStore((s) => s.connections)
  const reactFlow = useReactFlow()

  // Compute which nodes belong to docked projects
  const { dockedChildIds, dockedChildToProject } = useMemo(() => {
    const childIds = new Set<string>()
    const childToProject = new Map<string, string>()
    for (const project of Object.values(projects)) {
      if (!project.docked) continue
      const collectChildren = (parentId: string) => {
        for (const conn of connections) {
          if (conn.source === parentId && !childIds.has(conn.target)) {
            childIds.add(conn.target)
            childToProject.set(conn.target, project.id)
            collectChildren(conn.target)
          }
        }
      }
      collectChildren(project.id)
    }
    return { dockedChildIds: childIds, dockedChildToProject: childToProject }
  }, [projects, connections])

  // Build a set of node IDs that match the canvas filter
  const filterMatchIds = useMemo(() => {
    if (!canvasFilter) return null
    const allCards = useOrbiterStore.getState().cards
    const ids = new Set<string>()
    if (canvasFilter.status) {
      for (const card of Object.values(allCards)) {
        if (card.status === canvasFilter.status) ids.add(card.id)
      }
    }
    if (canvasFilter.projectId) {
      ids.add(canvasFilter.projectId)
      for (const conn of connections) {
        if (conn.source === canvasFilter.projectId) ids.add(conn.target)
      }
    }
    if (canvasFilter.model) {
      for (const card of Object.values(allCards)) {
        if (card.model === canvasFilter.model) ids.add(card.id)
      }
    }
    // Always show projects
    for (const p of Object.values(projects)) ids.add(p.id)
    return ids
  }, [canvasFilter, cards, connections, projects])

  const [nodes, setNodes] = useState<Node[]>(() => buildNodes(cards, projects, terminals, quickCommands, editors, browsers, devtools, databases, queryCardEntries, tableCardEntries, dockedChildIds))
  const knownIds = useRef<Set<string>>(new Set())

  // Sync new/removed nodes from store, preserve drag positions for existing nodes
  useEffect(() => {
    const storeNodes = buildNodes(cards, projects, terminals, quickCommands, editors, browsers, devtools, databases, queryCardEntries, tableCardEntries, dockedChildIds)
    const newIds = new Set(storeNodes.map((n) => n.id))

    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]))
      const merged = storeNodes.map((sn) => {
        const existing = prevMap.get(sn.id)
        const node = existing && knownIds.current.has(sn.id)
          ? { ...sn, position: existing.position }
          : sn
        // Apply filter opacity
        if (filterMatchIds && !filterMatchIds.has(node.id)) {
          node.style = { ...node.style, opacity: 0.2, pointerEvents: 'none' as const }
        }
        return node
      })
      knownIds.current = newIds
      return merged
    })
  }, [cards, projects, terminals, quickCommands, editors, browsers, devtools, databases, queryCardEntries, tableCardEntries, dockedChildIds, filterMatchIds])

  // Focus on a node when focusNodeId changes
  useEffect(() => {
    if (!focusNodeId) return
    const node = nodes.find((n) => n.id === focusNodeId)
    if (!node) return

    const w = NODE_WIDTHS[node.type || ''] || 380
    const h = NODE_HEIGHTS[node.type || ''] || 400
    const x = node.position.x + w / 2
    const y = node.position.y + h / 2

    reactFlow.setCenter(x, y, { zoom: 1, duration: 400 })
    useOrbiterStore.setState({ focusNodeId: null })
  }, [focusNodeId, nodes, reactFlow])

  // Zoom to fit a single node when zoomToNodeId changes
  useEffect(() => {
    if (!zoomToNodeId) return
    const node = nodes.find((n) => n.id === zoomToNodeId)
    if (!node) {
      useOrbiterStore.setState({ zoomToNodeId: null })
      return
    }

    const w = NODE_WIDTHS[node.type || ''] || 380
    const h = NODE_HEIGHTS[node.type || ''] || 400
    reactFlow.fitBounds(
      { x: node.position.x, y: node.position.y, width: w, height: h },
      { duration: 400, padding: 0.08 }
    )
    useOrbiterStore.setState({ zoomToNodeId: null })
  }, [zoomToNodeId, nodes, reactFlow])

  // Build edges with dynamic handle selection based on current node positions
  const edges: Edge[] = useMemo(() => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]))

    const result: Edge[] = []

    for (const conn of connections) {
      const sourceProject = dockedChildToProject.get(conn.source)
      const targetProject = dockedChildToProject.get(conn.target)
      if (sourceProject && targetProject && sourceProject === targetProject) continue

      const source = sourceProject || conn.source
      const target = targetProject || conn.target
      if (source === target) continue

      // Read status directly from store — avoids subscribing to full card objects
      const targetCardStatus = useOrbiterStore.getState().cards[conn.target]?.status
      const targetTerminal = terminals[conn.target]
      const isDead = (targetCardStatus && (
        targetCardStatus === 'completed' ||
        targetCardStatus === 'error' ||
        targetCardStatus === 'stopped'
      )) || (targetTerminal && targetTerminal.status === 'stopped')

      const sourceNode = nodeMap.get(source)
      const targetNode = nodeMap.get(target)
      const { sourceHandle, targetHandle } = getHandlePair(sourceNode, targetNode)

      result.push({
        id: `edge-${conn.source}-${conn.target}`,
        source,
        target,
        sourceHandle,
        targetHandle,
        animated: !isDead,
        style: isDead
          ? { stroke: 'var(--canvas-edge-inactive)', strokeWidth: 1, strokeDasharray: '6 4' }
          : { stroke: 'var(--canvas-edge-active)', strokeWidth: 2 },
        type: 'default',
      })
    }

    // Add handoff edges from pipeline store
    for (const hc of pipelineConnections) {
      const sourceNode = nodeMap.get(hc.sourceCardId)
      const targetNode = nodeMap.get(hc.targetCardId)
      if (!sourceNode || !targetNode) continue
      const { sourceHandle, targetHandle } = getHandlePair(sourceNode, targetNode)
      result.push({
        id: `handoff-${hc.id}`,
        source: hc.sourceCardId,
        target: hc.targetCardId,
        sourceHandle,
        targetHandle,
        type: 'handoff',
        data: { connectionId: hc.id },
      })
    }

    return result
  }, [connections, terminals, nodes, dockedChildToProject, pipelineConnections])

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds))

    // Persist final drag positions and handle node removal
    const store = useOrbiterStore.getState()
    for (const change of changes) {
      if (change.type === 'position' && !change.dragging && change.position) {
        store.updateNodePosition(change.id, change.position)
      }
      if (change.type === 'remove') {
        // Clean up database-related cards on node deletion
        if (store.databases[change.id]) store.dismissDatabaseCard(change.id)
        else if (store.queryCards[change.id]) store.dismissQueryCard(change.id)
        else if (store.tableCards[change.id]) store.dismissTableCard(change.id)
      }
    }
  }, [])

  // Handle context menu (right-click on node handles)
  const [handleContextMenu, setHandleContextMenu] = useState<{
    cardId: string
    position: { x: number; y: number }
  } | null>(null)

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.cardId) {
        setHandleContextMenu({ cardId: detail.cardId, position: { x: detail.x, y: detail.y } })
      }
    }
    const handleSetup = (e: Event) => {
      const detail = (e as CustomEvent).detail
      if (detail?.sourceId && detail?.targetId) {
        setPendingHandoff({ sourceId: detail.sourceId, targetId: detail.targetId })
      }
    }
    window.addEventListener('orbiter:handle-context-menu', handler)
    window.addEventListener('orbiter:open-handoff-setup', handleSetup)
    return () => {
      window.removeEventListener('orbiter:handle-context-menu', handler)
      window.removeEventListener('orbiter:open-handoff-setup', handleSetup)
    }
  }, [])

  // Edge context menu (right-click on handoff edges)
  const [edgeContextMenu, setEdgeContextMenu] = useState<{
    edgeId: string
    connectionId: string
    position: { x: number; y: number }
  } | null>(null)

  const onEdgeContextMenu = useCallback((event: React.MouseEvent, edge: Edge) => {
    // Only show context menu for handoff edges
    if (!edge.id.startsWith('handoff-') || !edge.data?.connectionId) return
    event.preventDefault()
    setEdgeContextMenu({
      edgeId: edge.id,
      connectionId: edge.data.connectionId as string,
      position: { x: event.clientX, y: event.clientY },
    })
  }, [])

  // Suppress text selection & node multi-select during connection drags
  const onConnectStart = useCallback(() => {
    document.body.classList.add('connecting-drag')
  }, [])
  const onConnectEnd = useCallback(() => {
    document.body.classList.remove('connecting-drag')
    // Clear any accidental text selection from the drag
    window.getSelection()?.removeAllRanges()
  }, [])

  // Drag-to-connect handoff setup
  const [pendingHandoff, setPendingHandoff] = useState<{ sourceId: string; targetId: string } | null>(null)

  const onConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target) return
    if (connection.source === connection.target) return

    // Only allow handoffs between Claude/agent cards — not projects, terminals, editors, etc.
    const state = useOrbiterStore.getState()
    const sourceCard = state.cards[connection.source]
    const targetCard = state.cards[connection.target]
    if (!sourceCard || !targetCard) return

    // Don't create duplicate handoff connections
    const existing = usePipelineStore.getState().connections
    if (existing.some((c) => c.sourceCardId === connection.source && c.targetCardId === connection.target)) return

    setPendingHandoff({ sourceId: connection.source, targetId: connection.target })
  }, [])

  // Keyboard shortcuts for canvas zoom (using keys that don't conflict with Electron)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in an input/textarea
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return

      // F key: fit all nodes in view
      if (e.key === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        reactFlow.fitView({ duration: 400, padding: 0.3 })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [reactFlow])

  const filterLabel = canvasFilter
    ? canvasFilter.status ? `Status: ${canvasFilter.status}`
      : canvasFilter.projectId ? `Project: ${Object.values(projects).find((p) => p.id === canvasFilter.projectId)?.name || '?'}`
      : canvasFilter.model ? `Model: ${canvasFilter.model}`
      : null
    : null

  return (
    <>
      {filterLabel && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-border bg-surface-card/90 backdrop-blur px-4 py-1.5 shadow-lg">
          <svg viewBox="0 0 16 16" fill="none" className="w-3 h-3 text-accent" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M1 3h14M3 8h10M6 13h4" />
          </svg>
          <span className="text-xs text-theme-primary">{filterLabel}</span>
          <button
            onClick={() => setCanvasFilter(null)}
            className="text-theme-muted hover:text-theme-tertiary transition text-xs ml-1"
            title="Clear filter"
          >
            &#10005;
          </button>
        </div>
      )}
    <HandoffArrowMarker />
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onConnect={onConnect}
      onConnectStart={onConnectStart}
      onConnectEnd={onConnectEnd}
      onEdgeContextMenu={onEdgeContextMenu}
      fitView
      fitViewOptions={{ padding: 0.3 }}
      proOptions={{ hideAttribution: true }}
      defaultEdgeOptions={{ animated: true }}
      nodesDraggable={true}
      selectNodesOnDrag={false}
      minZoom={0.2}
      maxZoom={2}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--canvas-dots)" />
      <Controls
        className="!bg-surface-card !border-border !shadow-none [&>button]:!bg-surface-card [&>button]:!border-border [&>button]:!text-theme-tertiary"
      />
      <MiniMap
        nodeColor={(node) => {
          const colors: Record<string, string> = {
            projectCard: 'var(--status-warning)',
            claudeCard: 'var(--accent-primary)',
            terminalCard: 'var(--status-success)',
            editorCard: 'var(--status-info)',
            browserCard: 'var(--accent-secondary, var(--accent-primary))',
            quickCommandsCard: 'var(--theme-muted)',
          }
          return colors[node.type || ''] || 'var(--theme-muted)'
        }}
        maskColor="rgba(0,0,0,0.3)"
        className="!bg-surface-card !border-border !shadow-none !rounded-lg"
        pannable
        zoomable
      />
      <TutorialCanvasController />
    </ReactFlow>
    {handleContextMenu && (
      <HandleContextMenu
        cardId={handleContextMenu.cardId}
        position={handleContextMenu.position}
        onConnect={(targetCardId) => {
          // Check if already connected
          const existing = pipelineConnections.find(
            (c) => c.sourceCardId === handleContextMenu.cardId && c.targetCardId === targetCardId
          )
          if (existing) {
            // Already connected — close menu
            setHandleContextMenu(null)
            return
          }
          // Open the handoff setup dialog
          setPendingHandoff({ sourceId: handleContextMenu.cardId, targetId: targetCardId })
          setHandleContextMenu(null)
        }}
        onNewAgent={() => {
          const sourceCardId = handleContextMenu.cardId
          setHandleContextMenu(null)
          // Find the source card's project
          const state = useOrbiterStore.getState()
          const conn = state.connections.find((c) => c.target === sourceCardId)
          const projectId = conn?.source && state.projects[conn.source] ? conn.source : undefined
          window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker', {
            detail: { projectId, pipelineSourceCardId: sourceCardId },
          }))
        }}
        onClose={() => setHandleContextMenu(null)}
      />
    )}
    {edgeContextMenu && (
      <EdgeContextMenu
        connectionId={edgeContextMenu.connectionId}
        position={edgeContextMenu.position}
        onEdit={() => {
          // Convert to edit: find the connection and open the setup dialog
          const conn = pipelineConnections.find((c) => c.id === edgeContextMenu.connectionId)
          if (conn) {
            setPendingHandoff({ sourceId: conn.sourceCardId, targetId: conn.targetCardId })
            // Remove old connection — the setup dialog will create a new one
            usePipelineStore.getState().removeConnection(edgeContextMenu.connectionId)
          }
          setEdgeContextMenu(null)
        }}
        onRemove={() => {
          usePipelineStore.getState().removeConnection(edgeContextMenu.connectionId)
          setEdgeContextMenu(null)
        }}
        onClose={() => setEdgeContextMenu(null)}
      />
    )}
    {pendingHandoff && (() => {
      const state = useOrbiterStore.getState()
      const sourceCard = state.cards[pendingHandoff.sourceId]
      const targetCard = state.cards[pendingHandoff.targetId]
      if (!sourceCard || !targetCard) return null
      return (
        <HandoffSetupDialog
          sourceCard={sourceCard}
          targetCard={targetCard}
          onConfirm={(config) => {
            usePipelineStore.getState().addConnection({
              sourceCardId: pendingHandoff.sourceId,
              targetCardId: pendingHandoff.targetId,
              ...config,
            })
            setPendingHandoff(null)
          }}
          onClose={() => setPendingHandoff(null)}
        />
      )
    })()}
    </>
  )
}

export function Canvas() {
  return (
    <div className="absolute inset-0">
      <ReactFlowProvider>
        <CanvasInner />
      </ReactFlowProvider>
    </div>
  )
}
