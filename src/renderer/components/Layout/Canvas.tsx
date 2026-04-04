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
import { createSafeNode } from '../Card/SafeNode'
import { TutorialCanvasController } from '../Tutorial/TutorialOverlay'
import { HandoffEdge, HandoffArrowMarker } from '../Canvas/HandoffEdge'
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
}
const edgeTypes = { handoff: HandoffEdge }

// Approximate card dimensions for center-point calculation
const NODE_WIDTHS: Record<string, number> = { claudeCard: 380, projectCard: 400, terminalCard: 480, quickCommandsCard: 300, editorCard: 600, browserCard: 640, devToolsCard: 700 }
const NODE_HEIGHTS: Record<string, number> = { claudeCard: 400, projectCard: 380, terminalCard: 320, quickCommandsCard: 320, editorCard: 450, browserCard: 480, devToolsCard: 500 }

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

  return [...projectNodes, ...cardNodes, ...terminalNodes, ...quickCommandNodes, ...editorNodes, ...browserNodes, ...devtoolsNodes]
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

function CanvasInner() {
  const cards = useCardLayouts()
  const projects = useOrbiterStore((s) => s.projects)
  const terminals = useOrbiterStore((s) => s.terminals)
  const quickCommands = useOrbiterStore((s) => s.quickCommands)
  const editors = useOrbiterStore((s) => s.editors)
  const browsers = useOrbiterStore((s) => s.browsers)
  const devtools = useOrbiterStore((s) => s.devtools)
  const connections = useOrbiterStore((s) => s.connections)
  const focusNodeId = useOrbiterStore((s) => s.focusNodeId)
  const zoomToNodeId = useOrbiterStore((s) => s.zoomToNodeId)
  const canvasFilter = useOrbiterStore((s) => s.canvasFilter)
  const setCanvasFilter = useOrbiterStore((s) => s.setCanvasFilter)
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

  const [nodes, setNodes] = useState<Node[]>(() => buildNodes(cards, projects, terminals, quickCommands, editors, browsers, devtools, dockedChildIds))
  const knownIds = useRef<Set<string>>(new Set())

  // Sync new/removed nodes from store, preserve drag positions for existing nodes
  useEffect(() => {
    const storeNodes = buildNodes(cards, projects, terminals, quickCommands, editors, browsers, devtools, dockedChildIds)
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
  }, [cards, projects, terminals, quickCommands, editors, browsers, devtools, dockedChildIds, filterMatchIds])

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
    const handoffConnections = usePipelineStore.getState().connections
    for (const hc of handoffConnections) {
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
  }, [connections, terminals, nodes, dockedChildToProject])

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds))

    // Persist final drag positions back to the store
    for (const change of changes) {
      if (change.type === 'position' && !change.dragging && change.position) {
        useOrbiterStore.getState().updateNodePosition(change.id, change.position)
      }
    }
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
      fitView
      fitViewOptions={{ padding: 0.3 }}
      proOptions={{ hideAttribution: true }}
      defaultEdgeOptions={{ animated: true }}
      nodesDraggable={true}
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
