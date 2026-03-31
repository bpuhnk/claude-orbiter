import { useCallback, useMemo, useState, useEffect, useRef } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  Background,
  Controls,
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
import { TutorialCanvasController } from '../Tutorial/TutorialOverlay'

const nodeTypes = { claudeCard: ClaudeCard, projectCard: ProjectCard, terminalCard: TerminalCard, quickCommandsCard: QuickCommandsCard, editorCard: EditorCard, browserCard: BrowserCard }

// Approximate card dimensions for center-point calculation
const NODE_WIDTHS: Record<string, number> = { claudeCard: 380, projectCard: 320, terminalCard: 480, quickCommandsCard: 300, editorCard: 600, browserCard: 640 }
const NODE_HEIGHTS: Record<string, number> = { claudeCard: 400, projectCard: 380, terminalCard: 320, quickCommandsCard: 320, editorCard: 450, browserCard: 480 }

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
  projects: Record<string, { id: string; position?: { x: number; y: number } }>,
  terminals: Record<string, { id: string; position?: { x: number; y: number } }>,
  quickCommands: Record<string, { id: string; position?: { x: number; y: number } }>,
  editors: Record<string, { id: string; position?: { x: number; y: number } }>,
  browsers: Record<string, { id: string; position?: { x: number; y: number } }>
): Node[] {
  const cardNodes = Object.values(cards).map((card, i) => ({
    id: card.id,
    type: 'claudeCard',
    position: card.position || { x: 100 + i * 420, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__claude'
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
    dragHandle: '.drag-handle__terminal'
  }))

  const quickCommandNodes = Object.values(quickCommands).map((qc) => ({
    id: qc.id,
    type: 'quickCommandsCard',
    position: qc.position || { x: 50, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__quickcmds'
  }))

  const editorNodes = Object.values(editors).map((editor) => ({
    id: editor.id,
    type: 'editorCard',
    position: editor.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__editor'
  }))

  const browserNodes = Object.values(browsers).map((browser) => ({
    id: browser.id,
    type: 'browserCard',
    position: browser.position || { x: 100, y: 100 },
    data: {},
    draggable: true,
    dragHandle: '.drag-handle__browser'
  }))

  return [...projectNodes, ...cardNodes, ...terminalNodes, ...quickCommandNodes, ...editorNodes, ...browserNodes]
}

function CanvasInner() {
  const cards = useOrbiterStore((s) => s.cards)
  const projects = useOrbiterStore((s) => s.projects)
  const terminals = useOrbiterStore((s) => s.terminals)
  const quickCommands = useOrbiterStore((s) => s.quickCommands)
  const editors = useOrbiterStore((s) => s.editors)
  const browsers = useOrbiterStore((s) => s.browsers)
  const connections = useOrbiterStore((s) => s.connections)
  const focusNodeId = useOrbiterStore((s) => s.focusNodeId)
  const zoomToNodeId = useOrbiterStore((s) => s.zoomToNodeId)
  const reactFlow = useReactFlow()

  const [nodes, setNodes] = useState<Node[]>(() => buildNodes(cards, projects, terminals, quickCommands, editors, browsers))
  const knownIds = useRef<Set<string>>(new Set())

  // Sync new/removed nodes from store, preserve drag positions for existing nodes
  useEffect(() => {
    const storeNodes = buildNodes(cards, projects, terminals, quickCommands, editors, browsers)
    const newIds = new Set(storeNodes.map((n) => n.id))

    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]))
      const merged = storeNodes.map((sn) => {
        const existing = prevMap.get(sn.id)
        if (existing && knownIds.current.has(sn.id)) {
          return { ...sn, position: existing.position }
        }
        return sn
      })
      knownIds.current = newIds
      return merged
    })
  }, [cards, projects, terminals, quickCommands, editors, browsers])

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

    return connections.map((conn) => {
      const targetCard = cards[conn.target]
      const targetTerminal = terminals[conn.target]
      const isDead = (targetCard && (
        targetCard.status === 'completed' ||
        targetCard.status === 'error' ||
        targetCard.status === 'stopped'
      )) || (targetTerminal && targetTerminal.status === 'stopped')

      const sourceNode = nodeMap.get(conn.source)
      const targetNode = nodeMap.get(conn.target)
      const { sourceHandle, targetHandle } = getHandlePair(sourceNode, targetNode)

      return {
        id: `edge-${conn.source}-${conn.target}`,
        source: conn.source,
        target: conn.target,
        sourceHandle,
        targetHandle,
        animated: !isDead,
        style: isDead
          ? { stroke: '#ffffff20', strokeWidth: 1, strokeDasharray: '6 4' }
          : { stroke: '#e94560', strokeWidth: 2 },
        type: 'default'
      }
    })
  }, [connections, cards, terminals, nodes])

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

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      fitView
      fitViewOptions={{ padding: 0.3 }}
      proOptions={{ hideAttribution: true }}
      defaultEdgeOptions={{ animated: true }}
      nodesDraggable={true}
      minZoom={0.2}
      maxZoom={2}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#ffffff10" />
      <Controls
        className="!bg-surface-card !border-white/10 !shadow-none [&>button]:!bg-surface-card [&>button]:!border-white/10 [&>button]:!text-white/60"
      />
      <TutorialCanvasController />
    </ReactFlow>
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
