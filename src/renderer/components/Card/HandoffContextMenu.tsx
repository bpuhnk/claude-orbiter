import { useState, useRef, useEffect, useMemo } from 'react'
import { useOrbiterStore } from '../../stores/orbiter-store'
import { usePipelineStore } from '../../stores/pipeline-store'
import type { HandoffMode } from '../../../shared/handoff-types'
import type { CardState } from '../../../shared/types'

/** Build a brief context summary from a card's conversation history */
function buildContextSummary(card: CardState, selectedMessage: string): string {
  const parts: string[] = []

  // Card identity
  parts.push(`Source: ${card.label} (${card.templateId || card.engineType})`)
  if (card.cwd) parts.push(`Project: ${card.cwd}`)

  // Extract key user messages and assistant text (skip the selected message itself)
  const userMsgs: string[] = []
  const assistantSummaries: string[] = []
  for (const msg of card.messages) {
    const texts = msg.content
      .filter((c) => c.type === 'text')
      .map((c) => (c as { text: string }).text)
      .join(' ')
      .trim()
    if (!texts) continue
    if (msg.role === 'user' && texts !== selectedMessage) {
      userMsgs.push(texts.length > 200 ? texts.slice(0, 200) + '...' : texts)
    }
    if (msg.role === 'assistant' && texts !== selectedMessage) {
      assistantSummaries.push(texts.length > 150 ? texts.slice(0, 150) + '...' : texts)
    }
  }

  if (userMsgs.length > 0) {
    const recent = userMsgs.slice(-3)
    parts.push('User requests:\n' + recent.map((m) => `- ${m}`).join('\n'))
  }

  if (assistantSummaries.length > 0) {
    const recent = assistantSummaries.slice(-2)
    parts.push('Recent work:\n' + recent.map((m) => `- ${m}`).join('\n'))
  }

  return parts.join('\n\n')
}

const CONNECTION_MODES: { mode: HandoffMode | null; label: string; desc: string }[] = [
  { mode: null, label: 'Just this once', desc: 'Send without creating a pipeline' },
  { mode: 'auto-on-completion', label: 'Auto on completion', desc: 'Auto-send when source finishes' },
  { mode: 'auto-on-artifact', label: 'Auto on artifact', desc: 'Auto-send when files are produced' },
  { mode: 'manual', label: 'Manual pipeline', desc: 'Create connection, trigger manually' },
]

interface HandoffContextMenuProps {
  sourceCardId: string
  message: string
  position: { x: number; y: number }
  onClose: () => void
}

export function HandoffContextMenu({ sourceCardId, message, position, onClose }: HandoffContextMenuProps) {
  const cards = useOrbiterStore((s) => s.cards)
  const allConnections = usePipelineStore((s) => s.connections)
  const connections = useMemo(
    () => allConnections.filter((c) => c.sourceCardId === sourceCardId),
    [allConnections, sourceCardId]
  )
  const menuRef = useRef<HTMLDivElement>(null)
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  const otherCards = Object.values(cards).filter(
    (c) => c.id !== sourceCardId && !c.parentCardId
  )

  const connectedIds = new Set(connections.map((c) => c.targetCardId))
  const sorted = [
    ...otherCards.filter((c) => connectedIds.has(c.id)),
    ...otherCards.filter((c) => !connectedIds.has(c.id)),
  ]

  const doSend = (targetCardId: string, pipelineMode: HandoffMode | null) => {
    const store = useOrbiterStore.getState()
    const sourceCard = store.cards[sourceCardId]
    const contextSummary = sourceCard ? buildContextSummary(sourceCard, message) : ''
    const messageWithContext = contextSummary
      ? `## Context from ${sourceCard?.label || 'source card'}\n${contextSummary}\n\n## Task\n${message}`
      : message

    // Create pipeline connection if requested and one doesn't already exist
    if (pipelineMode && !connectedIds.has(targetCardId)) {
      usePipelineStore.getState().addConnection({
        sourceCardId,
        targetCardId,
        mode: pipelineMode,
      })
    }

    const result = usePipelineStore.getState().manualHandoff(
      sourceCardId, targetCardId, messageWithContext,
      store.cards
    )
    if (result) {
      store.addUserMessage(result.targetCardId, result.message)
      store.sendCardMessage(result.targetCardId, result.message)
    }
    onClose()
  }

  const handleCardClick = (targetCardId: string) => {
    // If already connected, just send immediately
    if (connectedIds.has(targetCardId)) {
      doSend(targetCardId, null)
    } else {
      setSelectedTarget(targetCardId)
    }
  }

  // Sub-view: pick connection mode
  if (selectedTarget) {
    const targetCard = cards[selectedTarget]
    return (
      <div
        ref={menuRef}
        className="fixed z-[90] rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden"
        style={{ left: position.x, top: position.y, minWidth: 220 }}
      >
        <div className="px-3 py-1.5 text-[10px] text-theme-muted border-b border-border-subtle flex items-center gap-1">
          <button
            onClick={() => setSelectedTarget(null)}
            className="hover:text-theme-primary transition mr-1"
            title="Back"
          >
            &larr;
          </button>
          Send to {targetCard?.label || selectedTarget}
        </div>
        <div className="px-2 py-1 text-[9px] text-theme-muted border-b border-border-subtle">
          Create a pipeline connection?
        </div>
        {CONNECTION_MODES.map(({ mode, label, desc }) => (
          <button
            key={label}
            onClick={() => doSend(selectedTarget, mode)}
            className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border transition"
          >
            <div>{label}</div>
            <div className="text-[9px] text-theme-muted">{desc}</div>
          </button>
        ))}
      </div>
    )
  }

  // Main view: pick target card
  return (
    <div
      ref={menuRef}
      className="fixed z-[90] rounded-lg border border-border bg-surface-elevated shadow-xl overflow-hidden"
      style={{ left: position.x, top: position.y }}
    >
      <div className="px-3 py-1.5 text-[10px] text-theme-muted border-b border-border-subtle">
        Send to...
      </div>
      <div className="max-h-[200px] overflow-y-auto">
        {sorted.map((card) => (
          <button
            key={card.id}
            onClick={() => handleCardClick(card.id)}
            className="w-full px-3 py-1.5 text-left text-xs text-theme-secondary hover:bg-border transition flex items-center gap-2"
          >
            <span className="text-[10px]">{card.icon || '\u25cf'}</span>
            <span className="truncate">{card.label}</span>
            {connectedIds.has(card.id) && (
              <span className="ml-auto text-[8px] text-accent">connected</span>
            )}
          </button>
        ))}
        {sorted.length === 0 && (
          <div className="px-3 py-2 text-[10px] text-theme-muted">No other cards on canvas</div>
        )}
      </div>
      <button
        onClick={() => {
          const state = useOrbiterStore.getState()
          const conn = state.connections.find((c) => c.target === sourceCardId)
          const projectId = conn?.source && state.projects[conn.source] ? conn.source : undefined
          const sourceCard = state.cards[sourceCardId]
          const contextSummary = sourceCard ? buildContextSummary(sourceCard, message) : ''
          const messageWithContext = contextSummary
            ? `## Context from ${sourceCard?.label || 'source card'}\n${contextSummary}\n\n## Task\n${message}`
            : message
          window.dispatchEvent(new CustomEvent('orbiter:open-agent-picker', { detail: { projectId, handoffMessage: messageWithContext } }))
          onClose()
        }}
        className="w-full px-3 py-1.5 text-left text-xs text-accent hover:bg-border transition border-t border-border-subtle"
      >
        + New card from template...
      </button>
    </div>
  )
}
